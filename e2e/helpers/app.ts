import { mkdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, type Browser, type BrowserContext, type Page } from '@playwright/test';
import type { ThemePref } from '../../src/app/themes.ts';
import { E2E_BASE_URL, PREFS_STORAGE_KEY } from './config.ts';
import type { MockMqttBroker } from './mock-broker.ts';
import { blockSignaling } from './signaling.ts';

export interface TestFile {
  name: string;
  mimeType?: string;
  buffer: Buffer;
}

export interface LaunchOptions {
  name?: string;
  prefs?: Partial<{
    deviceName: string;
    deviceNameCustom: boolean;
    theme: ThemePref;
    keepAwake: boolean;
    askBeforeReceiving: boolean;
    autoSave: boolean;
  }>;
  broker?: MockMqttBroker;
  blockRelays?: boolean;
  viewport?: { width: number; height: number };
  isMobile?: boolean;
  hasTouch?: boolean;
  disableDocumentPip?: boolean;
  permissions?: string[];
}

export interface AppSession {
  context: BrowserContext;
  page: Page;
  /** Uncaught page errors; network/console noise is intentionally not included. */
  pageErrors: string[];
}

export const DEFAULT_VIEWPORT = { width: 1280, height: 900 };

/** Opens an isolated browser context with seeded preferences and optional signaling routes. */
export async function launchApp(browser: Browser, options: LaunchOptions = {}): Promise<AppSession> {
  const context = await browser.newContext({
    baseURL: E2E_BASE_URL,
    viewport: options.viewport ?? DEFAULT_VIEWPORT,
    isMobile: options.isMobile ?? false,
    hasTouch: options.hasTouch ?? false,
    acceptDownloads: true,
  });

  if (options.broker) await options.broker.routeContext(context);
  if (options.blockRelays) await blockSignaling(context);
  if (options.permissions?.length) await context.grantPermissions(options.permissions, { origin: E2E_BASE_URL });

  if (options.name || options.prefs) {
    const prefs = {
      deviceName: options.name ?? 'Test Device',
      deviceNameCustom: true,
      keepAwake: false,
      askBeforeReceiving: true,
      autoSave: true,
      ...options.prefs,
    };
    await context.addInitScript(
      ({ key, value }) => {
        try {
          // Seed once, like a first visit; later reloads keep what the app saved.
          if (localStorage.getItem(key) === null) localStorage.setItem(key, value);
        } catch {
          // Ignore the initial about:blank frame where storage is unavailable.
        }
      },
      { key: PREFS_STORAGE_KEY, value: JSON.stringify(prefs) },
    );
  }

  if (options.disableDocumentPip) {
    await context.addInitScript(() => {
      Object.defineProperty(window, 'documentPictureInPicture', { value: undefined, configurable: true });
    });
  }

  const page = await context.newPage();
  const pageErrors: string[] = [];
  page.on('pageerror', (error) => pageErrors.push(error.message));
  return { context, page, pageErrors };
}

/** Launches two devices and joins both to the same private room. */
export async function launchRoomPair(
  browser: Browser,
  broker: MockMqttBroker,
  roomCode: string,
  names: { host: string; guest: string },
  options: Pick<LaunchOptions, 'viewport'> = {},
): Promise<{ host: AppSession; guest: AppSession }> {
  const host = await launchApp(browser, { name: names.host, broker, viewport: options.viewport });
  const guest = await launchApp(browser, { name: names.guest, broker, viewport: options.viewport });
  await Promise.all([host.page.goto(`/#room=${roomCode}`), guest.page.goto(`/#room=${roomCode}`)]);
  await Promise.all([waitForPeer(host.page, names.guest), waitForPeer(guest.page, names.host)]);
  return { host, guest };
}

export async function waitForPeer(page: Page, peerName: string, timeout = 20_000): Promise<void> {
  await expect(page.locator('.device--peer:not(:disabled) .device__name')).toHaveText(peerName, { timeout });
}

export async function stageFiles(page: Page, files: TestFile[]): Promise<void> {
  await page.locator('.tray input[type=file]').setInputFiles(
    files.map((file) => ({
      name: file.name,
      mimeType: file.mimeType ?? 'application/octet-stream',
      buffer: file.buffer,
    })),
  );
}

export async function clickSend(page: Page, count: number): Promise<void> {
  const label = count === 1 ? 'Send 1 file' : `Send ${count} files`;
  await page.getByRole('button', { name: label }).click();
}

export async function dismissTransfer(page: Page): Promise<void> {
  await page.locator('.transfer-card').getByRole('button', { name: 'Dismiss' }).click();
  await expect(page.locator('.transfer-card')).toHaveCount(0);
}

export async function openSettings(page: Page): Promise<void> {
  await page.locator('.masthead').getByRole('button', { name: 'Settings' }).click();
  await expect(page.getByRole('dialog', { name: 'Settings' })).toBeVisible();
}

export async function closeModal(page: Page): Promise<void> {
  await page.locator('.modal').getByRole('button', { name: 'Close' }).click();
  await expect(page.locator('.modal')).toHaveCount(0);
}

export interface DownloadRecord {
  name: string;
  bytes: Buffer;
}

/** Saves every download from a page into a folder inside the test's output directory. */
export function recordDownloads(page: Page, directory: string): DownloadRecord[] {
  mkdirSync(directory, { recursive: true });
  const records: DownloadRecord[] = [];
  let nextIndex = 0;
  page.on('download', (download) => {
    const index = nextIndex;
    nextIndex += 1;
    void (async () => {
      const target = join(directory, `${index}-${download.suggestedFilename()}`);
      await download.saveAs(target);
      records.push({ name: download.suggestedFilename(), bytes: readFileSync(target) });
    })();
  });
  return records;
}

/** Polls until the recorder has captured `count` downloads and returns them by file name. */
export async function waitForDownloads(
  records: DownloadRecord[],
  count: number,
  timeout = 15_000,
): Promise<Map<string, Buffer>> {
  await expect.poll(() => records.length, { timeout }).toBe(count);
  return new Map(records.map((record) => [record.name, record.bytes]));
}

export function expectNoPageErrors(...sessions: AppSession[]): void {
  for (const session of sessions) expect(session.pageErrors).toEqual([]);
}
