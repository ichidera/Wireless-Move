import { randomBytes } from 'node:crypto';
import { expect, test, type BrowserContext, type Page } from '@playwright/test';
import {
  clickSend,
  expectNoPageErrors,
  launchApp,
  launchRoomPair,
  recordDownloads,
  stageFiles,
  waitForDownloads,
  waitForPeer,
} from './helpers/app.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';

async function waitForPipPage(context: BrowserContext, main: Page): Promise<Page> {
  await expect.poll(() => context.pages().length, { timeout: 8_000 }).toBe(2);
  const pipPage = context.pages().find((candidate) => candidate !== main);
  expect(pipPage, 'Document PiP page').toBeDefined();
  return pipPage as Page;
}

test('the corner window shows live transfers, accepts them, and closes', async ({ browser }, testInfo) => {
  const broker = new MockMqttBroker();
  const { host, guest } = await launchRoomPair(browser, broker, 'PANE23', { host: 'Desk', guest: 'Phone' });
  const desk = host.page;
  const phone = guest.page;

  const pipButton = phone.locator('.masthead button[aria-label="Float in a corner window"]');
  await expect(pipButton).toBeVisible();
  await pipButton.click();

  const pipPage = await waitForPipPage(guest.context, phone);
  pipPage.on('pageerror', (error) => guest.pageErrors.push(error.message));
  // Match the real Document PiP window size so the mini layout is exercised properly.
  await pipPage.setViewportSize({ width: 344, height: 520 }).catch(() => {});

  const mini = pipPage.locator('#pip-root .mini');
  const miniPeer = mini.locator('.mini-peer.is-selected');
  await expect(mini).toBeVisible();
  await expect(mini.locator('.mini__brand')).toContainText('Wireless Move');
  await expect(mini.locator('.mini__room')).toContainText('Room PANE23');
  await expect(mini.locator('.mini__room')).toContainText('live');
  await expect(miniPeer.locator('.mini-peer__name')).toHaveText('Desk');
  await expect(mini.locator('.mini__hint--center')).toHaveText('Transfers show up here.');
  await expect(mini.locator('.mini-send')).toBeDisabled();
  await expect(phone.locator('.masthead button[aria-label="Close the corner window"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // An incoming request appears in the mini window and can be accepted there.
  const payload = randomBytes(150 * 1024);
  const note = Buffer.from('Accepted from the corner window.\n', 'utf8');
  const received = recordDownloads(phone, testInfo.outputPath('pip-received'));
  await stageFiles(desk, [
    { name: 'pip-note.txt', mimeType: 'text/plain', buffer: note },
    { name: 'pip-data.bin', mimeType: 'application/octet-stream', buffer: payload },
  ]);
  await clickSend(desk, 2);

  const incoming = pipPage.locator('.mini-transfer--incoming');
  await expect(incoming).toBeVisible();
  await expect(incoming.locator('.mini-transfer__title')).toHaveText('Desk');
  await expect(incoming.locator('.mini-transfer__meta')).toContainText('2 files');
  await incoming.getByRole('button', { name: 'Accept', exact: true }).click();

  const done = pipPage.locator('.mini-transfer--done');
  await expect(done).toBeVisible();
  await expect(done.locator('.mini-transfer__title')).toHaveText('From Desk');
  await expect(done.getByRole('button', { name: 'Save' })).toBeVisible();
  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Delivered');
  await expect(phone.locator('.transfer-card .stamp')).toHaveText('Arrived');

  const saved = await waitForDownloads(received, 2);
  expect(saved.get('pip-note.txt')?.equals(note)).toBe(true);
  expect(saved.get('pip-data.bin')?.equals(payload)).toBe(true);

  await done.getByRole('button', { name: 'Dismiss' }).click();
  await expect(pipPage.locator('.mini-transfer--done')).toHaveCount(0);
  await expect(mini.locator('.mini__hint--center')).toHaveText('Transfers show up here.');
  // The mini and main views share state, so dismissing there cleared the main card too.
  await expect(phone.locator('.transfer-card')).toHaveCount(0);
  await desk.locator('.transfer-card').getByRole('button', { name: 'Dismiss' }).click();

  // Sending from the mini window works as well.
  const reply = Buffer.from('Sent from the mini window.\n', 'utf8');
  const deskReceived = recordDownloads(desk, testInfo.outputPath('pip-sent'));
  await pipPage
    .locator('.mini input[type=file]')
    .setInputFiles({ name: 'from-mini.txt', mimeType: 'text/plain', buffer: reply });
  await expect(mini.locator('.mini-tray__filled')).toContainText('1 file');
  const miniSend = mini.locator('.mini-send');
  await expect(miniSend).toContainText('Send to Desk');
  await expect(miniSend).toBeEnabled();
  await miniSend.click();

  const deskIncoming = desk.locator('.transfer-card--incoming');
  await expect(deskIncoming).toBeVisible();
  await expect(deskIncoming.locator('.transfer-card__lead')).toHaveText('Phone wants to send you 1 file.');
  await deskIncoming.getByRole('button', { name: 'Accept 1 file' }).click();

  const outgoingDone = pipPage.locator('.mini-transfer--done');
  await expect(outgoingDone).toBeVisible();
  await expect(outgoingDone.locator('.mini-transfer__title')).toHaveText('Delivered to Desk');
  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Arrived');
  const deskSaved = await waitForDownloads(deskReceived, 1);
  expect(deskSaved.get('from-mini.txt')?.equals(reply)).toBe(true);
  await expect(mini.locator('.mini-drop')).toBeVisible();
  await outgoingDone.getByRole('button', { name: 'Dismiss' }).click();
  await expect(mini.locator('.mini__hint--center')).toHaveText('Transfers show up here.');

  // Closing from inside the mini window cleans up the main button state.
  await mini.getByRole('button', { name: 'Close corner window' }).click();
  await expect.poll(() => pipPage.isClosed(), { timeout: 5_000 }).toBe(true);
  await expect
    .poll(() => guest.context.pages().length, { timeout: 5_000 })
    .toBe(1);
  const reopenedButton = phone.locator('.masthead button[aria-label="Float in a corner window"]');
  await expect(reopenedButton).toHaveAttribute('aria-pressed', 'false');

  expectNoPageErrors(host, guest);
});

test('touch screens open the corner window as an in-page overlay and can accept files there', async (
  { browser },
  testInfo,
) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, { name: 'Desk', broker });
  const phone = await launchApp(browser, {
    name: 'Phone',
    broker,
    viewport: { width: 390, height: 844 },
    isMobile: true,
    hasTouch: true,
  });
  await Promise.all([desk.page.goto('/#room=WRAP23'), phone.page.goto('/#room=WRAP23')]);
  await Promise.all([waitForPeer(desk.page, 'Phone'), waitForPeer(phone.page, 'Desk')]);

  const pipButton = phone.page.locator('.masthead__pip');
  await expect(pipButton).toBeVisible();
  await pipButton.click();

  // Touch devices stay in one page: no extra browser window or popup.
  expect(phone.context.pages()).toHaveLength(1);
  const overlay = phone.page.locator('.corner-float');
  await expect(overlay).toBeVisible();
  await expect(overlay).toHaveAttribute('role', 'dialog');
  await expect(overlay).toHaveAttribute('aria-label', 'Corner window');
  const mini = overlay.locator('.mini');
  await expect(mini.locator('.mini__brand')).toContainText('Wireless Move');
  await expect(mini.locator('.mini__room')).toContainText('Room WRAP23');
  await expect(mini.locator('.mini__room')).toContainText('live');
  await expect(mini.locator('.mini-peer.is-selected .mini-peer__name')).toHaveText('Desk');
  await expect(phone.page.locator('.masthead__pip')).toHaveAttribute(
    'aria-label',
    'Close the corner window',
  );
  await expect(phone.page.locator('.masthead__pip')).toHaveAttribute('aria-pressed', 'true');

  const box = await overlay.boundingBox();
  expect(box).not.toBeNull();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.y).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(390);
  expect(box!.y + box!.height).toBeLessThanOrEqual(844);

  const note = Buffer.from('Accepted from the mobile corner overlay.\n', 'utf8');
  const received = recordDownloads(phone.page, testInfo.outputPath('overlay-received'));
  await stageFiles(desk.page, [{ name: 'overlay-note.txt', mimeType: 'text/plain', buffer: note }]);
  await clickSend(desk.page, 1);

  const incoming = overlay.locator('.mini-transfer--incoming');
  await expect(incoming).toBeVisible();
  await expect(incoming.locator('.mini-transfer__title')).toHaveText('Desk');
  await incoming.getByRole('button', { name: 'Accept', exact: true }).click();

  const done = overlay.locator('.mini-transfer--done');
  await expect(done).toBeVisible();
  await expect(done.locator('.mini-transfer__title')).toHaveText('From Desk');
  const saved = await waitForDownloads(received, 1);
  expect(saved.get('overlay-note.txt')?.equals(note)).toBe(true);
  await done.getByRole('button', { name: 'Dismiss' }).click();
  await expect(overlay.locator('.mini-transfer--done')).toHaveCount(0);

  // Close from the mini view, reopen, then close from the header button.
  await mini.getByRole('button', { name: 'Close corner window' }).click();
  await expect(overlay).toHaveCount(0);
  await expect(pipButton).toHaveAttribute('aria-pressed', 'false');
  await pipButton.click();
  await expect(overlay).toBeVisible();
  await phone.page.getByRole('button', { name: 'Close the corner window' }).click();
  await expect(overlay).toHaveCount(0);
  await expect(pipButton).toHaveAttribute('aria-pressed', 'false');

  expectNoPageErrors(desk, phone);
});

test('a compact popup is used when Document Picture-in-Picture is unavailable', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const phone = await launchApp(browser, { name: 'Phone', broker, disableDocumentPip: true });
  const page = phone.page;
  await page.goto('/#room=PANE24');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  const pipButton = page.locator('.masthead button[aria-label="Float in a corner window"]');
  await expect(pipButton).toBeVisible();
  const popupPromise = page.waitForEvent('popup');
  await pipButton.click();
  const popup = await popupPromise;
  popup.on('pageerror', (error) => phone.pageErrors.push(error.message));

  const mini = popup.locator('#pip-root .mini');
  await expect(mini).toBeVisible();
  await expect(mini.locator('.mini__brand')).toContainText('Wireless Move');
  await expect(mini.locator('.mini__room')).toContainText('Room PANE24');
  await expect(mini.locator('.mini__room')).toContainText('live');
  await expect(mini.locator('.mini__hint--center')).toHaveText('Transfers show up here.');
  await expect(page.locator('.masthead button[aria-label="Close the corner window"]')).toHaveAttribute(
    'aria-pressed',
    'true',
  );

  // Copied stylesheets are applied inside the popup.
  await expect
    .poll(() => popup.evaluate(() => getComputedStyle(document.body).backgroundColor))
    .not.toBe('rgba(0, 0, 0, 0)');

  await mini.getByRole('button', { name: 'Close corner window' }).click();
  await expect.poll(() => popup.isClosed(), { timeout: 5_000 }).toBe(true);
  await expect(page.locator('.masthead button[aria-label="Float in a corner window"]')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  // The header button closes the popup as well.
  const secondPopupPromise = page.waitForEvent('popup');
  await page.locator('.masthead button[aria-label="Float in a corner window"]').click();
  const secondPopup = await secondPopupPromise;
  await expect(secondPopup.locator('#pip-root .mini')).toBeVisible();
  await page.locator('.masthead button[aria-label="Close the corner window"]').click();
  await expect.poll(() => secondPopup.isClosed(), { timeout: 5_000 }).toBe(true);
  await expect(page.locator('.masthead button[aria-label="Float in a corner window"]')).toHaveAttribute(
    'aria-pressed',
    'false',
  );

  expectNoPageErrors(phone);
});
