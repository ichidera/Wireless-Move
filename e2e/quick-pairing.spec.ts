import { expect, test } from '@playwright/test';
import {
  closeModal,
  expectNoPageErrors,
  launchApp,
  waitForPeer,
} from './helpers/app.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';
import { decodeQr } from './helpers/qr.ts';

const SHORT_ROOM_KEY = 'wireless-move:short-room:v1';

test('a six-digit temporary room shares its link and QR, survives reload, and pairs two devices', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, {
    name: 'Desk',
    broker,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const deskPage = desk.page;
  await deskPage.goto('/#room=PARM23');
  await expect(deskPage.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  await deskPage.locator('.room-chip').click();
  const dialog = deskPage.getByRole('dialog', { name: 'The room' });
  await expect(dialog).toBeVisible();
  await dialog.getByRole('button', { name: 'Create a 6-digit room' }).click();

  const digits = dialog.locator('.room-code__digits');
  await expect(digits).toHaveAttribute('aria-label', /^Room code \d{6}$/);
  const code = (await digits.getAttribute('aria-label'))?.replace('Room code ', '') ?? '';
  expect(code).toMatch(/^\d{6}$/);
  const grouped = `${code.slice(0, 3)} ${code.slice(3)}`;
  await expect(dialog.locator('.room-code')).toHaveClass(/room-code--short/);
  await expect(deskPage.locator('.room-chip')).toContainText(`Code ${grouped}`);
  expect(new URL(deskPage.url()).hash).toBe(`#pair=${code}`);
  await expect(dialog.locator('.short-expiry')).toHaveText(/Expires in (9:5\d|10:00)/);
  await expect(dialog.locator('.short-expiry')).toHaveClass(/short-expiry--host/);

  const shareLink = dialog.locator('.room-share__link');
  await expect(shareLink).toHaveText(new RegExp(`#pair=${code}$`));
  const roomQr = dialog.getByRole('img', { name: `QR code to join room ${code}` });
  await expect(roomQr.locator('svg')).toBeVisible();
  expect(await decodeQr(roomQr)).toBe((await shareLink.innerText()).trim());
  await expect(dialog.locator('.relay-line')).toContainText('Relay connected — ready for other devices.');
  await expect(dialog.locator('.qr-frame')).toBeVisible();

  await dialog.getByRole('button', { name: 'Copy link' }).click();
  await expect(dialog.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await deskPage.evaluate(() => navigator.clipboard.readText())).toBe(deskPage.url());

  // The host's expiry survives a reload of the creating tab.
  await deskPage.reload();
  await expect(deskPage.locator('.room-chip')).toContainText(`Code ${grouped}`);
  await expect(deskPage.locator('.section__meta').first()).toContainText('3 of 3 relays up');
  await deskPage.locator('.room-chip').click();
  await expect(dialog.locator('.short-expiry')).toHaveClass(/short-expiry--host/);
  await expect(dialog.locator('.short-expiry')).toHaveText(/Expires in (9:\d\d|10:00)/);
  const storedExpiry = await deskPage.evaluate((key) => JSON.parse(sessionStorage.getItem(key) ?? 'null'), SHORT_ROOM_KEY);
  expect(storedExpiry.code).toBe(code);
  expect(typeof storedExpiry.expiresAt).toBe('number');
  await closeModal(deskPage);

  const phone = await launchApp(browser, { name: 'Phone', broker });
  const phonePage = phone.page;
  await phonePage.goto(`/#pair=${code}`);
  await Promise.all([waitForPeer(deskPage, 'Phone'), waitForPeer(phonePage, 'Desk')]);
  await expect(phonePage.locator('.room-chip')).toContainText(`Code ${grouped}`);
  await phonePage.locator('.room-chip').click();
  const phoneDialog = phonePage.getByRole('dialog', { name: 'The room' });
  await expect(phoneDialog.locator('.short-expiry')).toHaveText(
    'The creating device expires this code after ten minutes.',
  );
  await expect(phoneDialog.locator('.short-expiry')).not.toHaveClass(/short-expiry--host/);
  await expect(phoneDialog.locator('.room-code__digits')).toHaveAttribute('aria-label', `Room code ${code}`);

  expectNoPageErrors(desk, phone);
});

test('numeric join input is treated as a pairing code, validated, and throttled after five attempts', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, { name: 'Desk', broker });
  const page = desk.page;
  await page.goto('/#room=JN2323');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  await page.locator('.room-chip').click();
  const dialog = page.getByRole('dialog', { name: 'The room' });
  const input = dialog.locator('.input--code');
  const join = dialog.getByRole('button', { name: 'Join', exact: true });
  const digits = dialog.locator('.room-code__digits');

  // Short numeric input gets the pairing-code error; other bad input gets the room error.
  await input.fill('12345');
  await join.click();
  await expect(dialog.locator('.field__error')).toHaveText('Pairing codes are six digits, like 482913.');
  await input.fill('no!');
  await join.click();
  await expect(dialog.locator('.field__error')).toHaveText('Room codes are six letters and numbers, like K7Q2M9.');
  expect(new URL(page.url()).hash).toBe('#room=JN2323');

  // Spacing is accepted and the first five valid joins are allowed.
  const codes = ['482913', '482914', '482915', '482916', '482917'];
  for (const [index, code] of codes.entries()) {
    await input.fill(index === 0 ? `${code.slice(0, 3)} ${code.slice(3)}` : code);
    await join.click();
    await expect(digits).toHaveAttribute('aria-label', `Room code ${code}`);
    expect(new URL(page.url()).hash).toBe(`#pair=${code}`);
    await expect(page.locator('.toast', { hasText: `Joined temporary room ${code}.` })).toBeVisible();
  }

  await input.fill('482918');
  await join.click();
  await expect(
    page.locator('.toast', { hasText: 'Too many pairing attempts. Wait a minute and try again.' }),
  ).toBeVisible();
  expect(new URL(page.url()).hash).toBe('#pair=482917');
  await expect(digits).toHaveAttribute('aria-label', 'Room code 482917');

  expectNoPageErrors(desk);
});

test('a temporary room expires on its creating device and falls back to Nearby', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, { name: 'Desk', broker });
  const page = desk.page;
  await page.goto('/#room=EXPT24');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');
  await page.locator('.room-chip').click();
  const dialog = page.getByRole('dialog', { name: 'The room' });
  await dialog.getByRole('button', { name: 'Create a 6-digit room' }).click();
  const digits = dialog.locator('.room-code__digits');
  await expect(digits).toHaveAttribute('aria-label', /^Room code \d{6}$/);

  // Pull the stored expiry close so the real timer path can be exercised quickly.
  await page.evaluate((key) => {
    const stored = JSON.parse(sessionStorage.getItem(key) ?? 'null');
    stored.expiresAt = Date.now() + 3_000;
    sessionStorage.setItem(key, JSON.stringify(stored));
  }, SHORT_ROOM_KEY);
  await page.reload();
  await expect(page.locator('.room-chip')).toContainText('Code ');
  await expect(
    page.locator('.toast', { hasText: 'Pairing code expired. Opened Nearby instead.' }),
  ).toBeVisible({ timeout: 8_000 });
  await expect(page.locator('.room-chip')).toContainText('Nearby');
  expect(new URL(page.url()).hash).not.toContain('#pair=');

  expectNoPageErrors(desk);
});
