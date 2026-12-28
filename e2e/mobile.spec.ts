import { randomBytes } from 'node:crypto';
import { expect, test, type Page } from '@playwright/test';
import {
  clickSend,
  closeModal,
  expectNoPageErrors,
  launchApp,
  openSettings,
  recordDownloads,
  stageFiles,
  waitForDownloads,
  waitForPeer,
} from './helpers/app.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';
import { decodeQr } from './helpers/qr.ts';

const PHONE_VIEWPORT = { width: 390, height: 844 };
const SMALL_VIEWPORT = { width: 320, height: 700 };

async function expectNoHorizontalOverflow(page: Page): Promise<void> {
  const widths = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    root: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
  }));
  expect(widths.root, 'document scrollWidth').toBeLessThanOrEqual(widths.viewport);
  expect(widths.body, 'body scrollWidth').toBeLessThanOrEqual(widths.viewport);
}

async function expectInsideWidth(page: Page, selector: string, width: number): Promise<void> {
  const box = await page.locator(selector).boundingBox();
  expect(box, `${selector} bounding box`).not.toBeNull();
  expect(box!.x, `${selector} left edge`).toBeGreaterThanOrEqual(-0.5);
  expect(box!.x + box!.width, `${selector} right edge`).toBeLessThanOrEqual(width + 0.5);
}

test('phone screens fit without sideways scrolling and surface incoming requests', async ({ browser }, testInfo) => {
  const broker = new MockMqttBroker();
  const mobile = { viewport: PHONE_VIEWPORT, isMobile: true, hasTouch: true };
  const deskSession = await launchApp(browser, { name: 'Desk', broker, ...mobile });
  const phoneSession = await launchApp(browser, { name: 'Phone', broker, ...mobile });
  const desk = deskSession.page;
  const phone = phoneSession.page;

  await Promise.all([desk.goto('/#room=HAND23'), phone.goto('/#room=HAND23')]);
  await Promise.all([waitForPeer(desk, 'Phone'), waitForPeer(phone, 'Desk')]);

  // Phones get the corner window as an in-page overlay, with the header button kept visible.
  await expect(desk.locator('.masthead__pip')).toBeVisible();
  await expect(desk.locator('.masthead__pip')).toHaveAttribute('aria-label', 'Float in a corner window');

  for (const page of [desk, phone]) {
    await expectNoHorizontalOverflow(page);
    await expectInsideWidth(page, '.brand', PHONE_VIEWPORT.width);
    await expectInsideWidth(page, '.masthead__nav', PHONE_VIEWPORT.width);
  }
  await expect(phone.locator('.masthead__how-icon')).toBeVisible();
  await expect(phone.locator('.masthead__how-text')).toBeHidden();

  const clip = randomBytes(180 * 1024);
  const note = Buffer.from('Mobile note.\n', 'utf8');
  const received = recordDownloads(phone, testInfo.outputPath('mobile-received'));
  await stageFiles(desk, [
    { name: 'trip.txt', mimeType: 'text/plain', buffer: note },
    { name: 'clip.bin', mimeType: 'application/octet-stream', buffer: clip },
  ]);
  await clickSend(desk, 2);

  const incoming = phone.locator('.transfer-card--incoming');
  await expect(incoming).toBeVisible();
  await expect.poll(() => phone.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(incoming.locator('.transfer-card__head')).toBeInViewport();
  const accept = incoming.getByRole('button', { name: 'Accept 2 files' });
  await expect(accept).toBeInViewport();
  await accept.click();

  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Delivered', { timeout: 20_000 });
  await expect(phone.locator('.transfer-card .stamp')).toHaveText('Arrived', { timeout: 20_000 });
  const saved = await waitForDownloads(received, 2);
  expect(saved.get('trip.txt')?.equals(note)).toBe(true);
  expect(saved.get('clip.bin')?.equals(clip)).toBe(true);

  for (const page of [desk, phone]) {
    await expectNoHorizontalOverflow(page);
    await expectInsideWidth(page, '.transfer-card', PHONE_VIEWPORT.width);
  }

  expectNoPageErrors(deskSession, phoneSession);
});

test('offline pairing and a 320px header fit without sideways scrolling', async ({ browser }) => {
  const phone = await launchApp(browser, {
    name: 'Desk',
    blockRelays: true,
    viewport: PHONE_VIEWPORT,
    isMobile: true,
    hasTouch: true,
  });
  const page = phone.page;
  await page.goto('/#room=SAFE24');

  const banner = page.locator('.banner--warn');
  await expect(banner).toBeVisible();
  await expectNoHorizontalOverflow(page);

  await banner.getByRole('button', { name: 'Pair offline' }).click();
  await page.locator('.pair-choice').first().click();
  const qr = page.getByRole('img', { name: 'Offline pairing invite QR code' });
  await expect(qr.locator('svg')).toBeVisible();
  const invite = (await page.locator('.pair-code').innerText()).trim();
  expect(await decodeQr(qr)).toBe(invite);

  // The pairing QR is deliberately enlarged on phones so dense codes stay readable.
  const qrBox = await qr.boundingBox();
  expect(qrBox).not.toBeNull();
  expect(qrBox!.width).toBeGreaterThanOrEqual(220);
  expect(qrBox!.width).toBeLessThanOrEqual(PHONE_VIEWPORT.width);
  await expectInsideWidth(page, '.modal', PHONE_VIEWPORT.width);
  await expectNoHorizontalOverflow(page);
  await closeModal(page);

  // Touch browsers without an install prompt still get Add to Home screen guidance.
  await openSettings(page);
  const settings = page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.locator('.settings-extra')).toContainText('Add to Home screen');
  await expect(settings.locator('.settings-extra')).toContainText('floats a compact mini view');
  await closeModal(page);

  // Even a 320px-wide screen keeps the masthead on one row.
  const tiny = await launchApp(browser, {
    name: 'Mini',
    blockRelays: true,
    viewport: SMALL_VIEWPORT,
    isMobile: true,
    hasTouch: true,
  });
  const tinyPage = tiny.page;
  await tinyPage.goto('/#room=HAND24');
  await expect(tinyPage.locator('.room-chip')).toContainText('Room HAND24');
  await expect(tinyPage.locator('.brand__text')).toBeHidden();
  await expect(tinyPage.locator('.masthead__how-icon')).toBeVisible();
  await expect(tinyPage.locator('.masthead__pip')).toBeVisible();
  await expectInsideWidth(tinyPage, '.masthead__nav', SMALL_VIEWPORT.width);
  await expectNoHorizontalOverflow(tinyPage);

  expectNoPageErrors(phone, tiny);
});
