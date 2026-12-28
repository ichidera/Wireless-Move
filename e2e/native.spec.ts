import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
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

interface NativeSaveRecord {
  name: string;
  mimeType: string;
  chunks: string[];
  status: 'open' | 'finished' | 'canceled';
  location: string;
}

declare global {
  interface Window {
    __nativeSaves: { saves: NativeSaveRecord[]; nextToken: number };
  }
}

test('the Android shell saves received files through its native bridge and skips the service worker', async ({
  browser,
}) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, { name: 'Desk', broker });
  const phone = await launchApp(browser, { name: 'Phone', broker });

  await phone.context.addInitScript(() => {
    const state: { saves: NativeSaveRecord[]; nextToken: number } = { saves: [], nextToken: 1 };
    window.__nativeSaves = state;
    (window as unknown as { WirelessMoveAndroid: unknown }).WirelessMoveAndroid = {
      beginSave(name: string, mimeType: string) {
        const token = `save-${state.nextToken}`;
        state.nextToken += 1;
        state.saves.push({ name, mimeType, chunks: [], status: 'open', location: '' });
        return token;
      },
      appendSave(token: string, base64: string) {
        const index = Number(token.replace('save-', '')) - 1;
        const save = state.saves[index];
        if (!save || save.status !== 'open') return false;
        save.chunks.push(base64);
        return true;
      },
      finishSave(token: string) {
        const index = Number(token.replace('save-', '')) - 1;
        const save = state.saves[index];
        if (!save || save.status !== 'open') return '';
        save.status = 'finished';
        save.location = `Downloads/Wireless Move/${save.name}`;
        return save.location;
      },
      cancelSave(token: string) {
        const index = Number(token.replace('save-', '')) - 1;
        const save = state.saves[index];
        if (save && save.status === 'open') save.status = 'canceled';
      },
    };
  });

  await Promise.all([desk.page.goto('/#room=APKX23'), phone.page.goto('/#room=APKX23')]);
  await Promise.all([waitForPeer(desk.page, 'Phone'), waitForPeer(phone.page, 'Desk')]);

  // The APK bundles the web build, so the worker must not register inside the shell.
  await phone.page.waitForTimeout(400);
  expect(
    await phone.page.evaluate(async () => (await navigator.serviceWorker.getRegistrations()).length),
  ).toBe(0);

  await openSettings(phone.page);
  const settings = phone.page.getByRole('dialog', { name: 'Settings' });
  await expect(settings.locator('.settings-extra')).toContainText('Bundled Android app');
  await expect(settings.locator('.settings-extra')).not.toContainText('Add to Home screen');
  await expect(settings.locator('.settings-extra')).not.toContainText('Install as an app');
  await closeModal(phone.page);

  const note = Buffer.from('Saved through the Android download bridge.\n', 'utf8');
  const payload = randomBytes(300 * 1024);
  await stageFiles(desk.page, [
    { name: 'apk-note.txt', mimeType: 'text/plain', buffer: note },
    { name: 'apk-payload.bin', mimeType: 'application/octet-stream', buffer: payload },
  ]);
  await clickSend(desk.page, 2);

  const incoming = phone.page.locator('.transfer-card--incoming');
  await expect(incoming).toBeVisible();
  await incoming.getByRole('button', { name: 'Accept 2 files' }).click();

  await expect(desk.page.locator('.transfer-card .stamp')).toHaveText('Delivered', { timeout: 20_000 });
  await expect(phone.page.locator('.transfer-card .stamp')).toHaveText('Arrived', { timeout: 20_000 });

  await expect
    .poll(async () =>
      phone.page.evaluate(() => window.__nativeSaves.saves.filter((save) => save.status === 'finished').length),
    )
    .toBe(2);

  const saves = await phone.page.evaluate(() => window.__nativeSaves.saves);
  const byName = new Map(saves.map((save) => [save.name, save]));
  expect(byName.get('apk-note.txt')?.mimeType).toBe('text/plain');
  expect(byName.get('apk-payload.bin')?.mimeType).toBe('application/octet-stream');
  expect(byName.get('apk-payload.bin')?.chunks.length).toBeGreaterThanOrEqual(2);
  expect(byName.get('apk-payload.bin')?.location).toBe('Downloads/Wireless Move/apk-payload.bin');

  const decode = (save: NativeSaveRecord | undefined) =>
    Buffer.concat((save?.chunks ?? []).map((chunk) => Buffer.from(chunk, 'base64')));
  expect(decode(byName.get('apk-note.txt')).equals(note)).toBe(true);
  expect(decode(byName.get('apk-payload.bin')).equals(payload)).toBe(true);

  expectNoPageErrors(desk, phone);
});
