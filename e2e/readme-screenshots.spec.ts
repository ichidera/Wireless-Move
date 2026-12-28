import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { expect, test, type Page } from '@playwright/test';
import {
  clickSend,
  closeModal,
  expectNoPageErrors,
  launchApp,
  openSettings,
  stageFiles,
  waitForPeer,
} from './helpers/app.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';

// Opt in with `npm run screenshots` (or CAPTURE_README=1) to refresh docs/screenshots.
const CAPTURE = process.env.CAPTURE_README === '1';
const RAW_DIR = process.env.README_SCREENSHOT_DIR ?? join(process.cwd(), 'test-results', 'readme-raw');
const SKIP_REASON = 'Set CAPTURE_README=1 or run `npm run screenshots` to regenerate README images.';

const DESKTOP_VIEWPORT = { width: 1280, height: 900 };
const PHONE_VIEWPORT = { width: 390, height: 844 };
const ROOM_CODE = 'DESK42';

const THEME_SHOTS = [
  { id: 'paper', name: 'Paper' },
  { id: 'dusk', name: 'Dusk' },
  { id: 'airmail', name: 'Airmail' },
  { id: 'field-notes', name: 'Field Notes' },
  { id: 'night-mail', name: 'Night Mail' },
] as const;

const SAMPLE_FILES = [
  { name: 'field-notes.pdf', mimeType: 'application/pdf', buffer: Buffer.alloc(184 * 1024, 0x25) },
  { name: 'studio-map.png', mimeType: 'image/png', buffer: Buffer.alloc(2.4 * 1024 * 1024, 0x52) },
  { name: 'weekend-list.txt', mimeType: 'text/plain', buffer: Buffer.from('Passport\nCharger\nTrain tickets\n', 'utf8') },
];

async function capture(page: Page, name: string, fullPage = true): Promise<void> {
  mkdirSync(RAW_DIR, { recursive: true });
  await page.evaluate(() => document.fonts.ready);
  await page.screenshot({ path: join(RAW_DIR, `${name}.png`), fullPage, animations: 'disabled', caret: 'hide' });
}

async function switchTheme(page: Page, name: string, id: string): Promise<void> {
  await openSettings(page);
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await dialog.getByRole('radio', { name: new RegExp(`^${name}`) }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', id);
  await closeModal(page);
  await page.waitForTimeout(150);
}

test('capture desktop themes, settings, and offline pairing', async ({ browser }) => {
  test.skip(!CAPTURE, SKIP_REASON);

  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, {
    name: 'Desk',
    broker,
    prefs: { theme: 'paper' },
    viewport: DESKTOP_VIEWPORT,
  });
  const phone = await launchApp(browser, {
    name: 'Phone',
    broker,
    prefs: { askBeforeReceiving: false, autoSave: true },
    viewport: DESKTOP_VIEWPORT,
  });

  await Promise.all([desk.page.goto(`/#room=${ROOM_CODE}`), phone.page.goto(`/#room=${ROOM_CODE}`)]);
  await Promise.all([waitForPeer(desk.page, 'Phone'), waitForPeer(phone.page, 'Desk')]);
  await expect(desk.page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  await stageFiles(desk.page, SAMPLE_FILES);
  await clickSend(desk.page, SAMPLE_FILES.length);
  await expect(desk.page.locator('.transfer-card .stamp')).toHaveText('Delivered', { timeout: 20_000 });
  await expect(desk.page.locator('.transfer-file--done')).toHaveCount(SAMPLE_FILES.length);

  for (const theme of THEME_SHOTS) {
    if (theme.id !== 'paper') await switchTheme(desk.page, theme.name, theme.id);
    await expect(desk.page.locator('html')).toHaveAttribute('data-theme', theme.id);
    await capture(desk.page, `app-${theme.id}`);
  }

  await switchTheme(desk.page, 'Paper', 'paper');
  await openSettings(desk.page);
  await expect(desk.page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
  await capture(desk.page, 'settings-themes', false);
  await closeModal(desk.page);

  const offline = await launchApp(browser, {
    name: 'Desk',
    blockRelays: true,
    prefs: { theme: 'paper' },
    viewport: DESKTOP_VIEWPORT,
  });
  const offlinePage = offline.page;
  await offlinePage.goto(`/#room=${ROOM_CODE}`);
  const banner = offlinePage.locator('.banner--warn');
  await expect(banner).toBeVisible();
  await banner.getByRole('button', { name: 'Pair offline' }).click();
  await expect(offlinePage.getByRole('dialog', { name: 'Pair without internet' })).toBeVisible();
  await offlinePage.locator('.pair-choice').first().click();
  await expect(offlinePage.locator('.pair-code')).toBeVisible();
  await expect(offlinePage.getByRole('img', { name: 'Offline pairing invite QR code' }).locator('svg')).toBeVisible();
  await capture(offlinePage, 'offline-pairing', false);

  expectNoPageErrors(desk, phone, offline);
});

test('capture mobile and not-found screenshots', async ({ browser }) => {
  test.skip(!CAPTURE, SKIP_REASON);

  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, {
    name: 'Desk',
    broker,
    prefs: { theme: 'paper' },
    viewport: DESKTOP_VIEWPORT,
  });
  const phone = await launchApp(browser, {
    name: 'Phone',
    broker,
    prefs: { theme: 'paper' },
    viewport: PHONE_VIEWPORT,
    isMobile: true,
    hasTouch: true,
  });

  await Promise.all([desk.page.goto(`/#room=${ROOM_CODE}`), phone.page.goto(`/#room=${ROOM_CODE}`)]);
  await Promise.all([waitForPeer(desk.page, 'Phone'), waitForPeer(phone.page, 'Desk')]);

  await stageFiles(desk.page, SAMPLE_FILES.slice(0, 2));
  await clickSend(desk.page, 2);
  const incoming = phone.page.locator('.transfer-card--incoming');
  await expect(incoming).toBeVisible();
  await expect(incoming.locator('.transfer-card__head')).toBeInViewport();
  await capture(phone.page, 'mobile-incoming', false);

  await phone.page.evaluate(() => window.scrollTo(0, 0));
  await capture(phone.page, 'mobile-home', false);

  await phone.page.locator('.masthead__pip').click();
  await expect(phone.page.locator('.corner-float .mini')).toBeVisible();
  await capture(phone.page, 'mobile-corner', false);
  await phone.page.locator('.corner-float').getByRole('button', { name: 'Close corner window' }).click();
  await expect(phone.page.locator('.corner-float')).toHaveCount(0);

  const notFoundContext = await browser.newContext({ viewport: DESKTOP_VIEWPORT, colorScheme: 'light' });
  const notFound = await notFoundContext.newPage();
  await notFound.goto('/404.html');
  await expect(notFound.getByRole('heading', { name: 'Nothing’s at this address.' })).toBeVisible();
  await capture(notFound, 'not-found', false);
  await notFoundContext.close();

  expectNoPageErrors(desk, phone);
});
