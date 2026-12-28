import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  DEFAULT_VIEWPORT,
  clickSend,
  closeModal,
  dismissTransfer,
  expectNoPageErrors,
  launchRoomPair,
  openSettings,
  recordDownloads,
  stageFiles,
  waitForDownloads,
} from './helpers/app.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';

const DEFAULT_TITLE = 'Wireless Move — send files across the room';
const INCOMING_TITLE = '● Files waiting — Wireless Move';

test('two devices meet in a room and transfer several files byte-for-byte', async ({ browser }, testInfo) => {
  const broker = new MockMqttBroker();
  // A shorter viewport makes sure an incoming request below the fold is scrolled into view.
  const { host, guest } = await launchRoomPair(
    browser,
    broker,
    'DESK23',
    { host: 'Desk', guest: 'Phone' },
    { viewport: { width: 1280, height: 820 } },
  );
  const desk = host.page;
  const phone = guest.page;

  await expect(desk.locator('.room-chip')).toContainText('Room DESK23');
  await expect(desk.locator('.section__meta').first()).toContainText('3 of 3 relays up');
  await expect(desk.locator('.device--peer.is-selected .device__name')).toHaveText('Phone');
  await expect(desk.locator('.tray__to')).toContainText('To: Phone');

  const notes = Buffer.from('Packing list — desk to phone ✓\nLine two.\n', 'utf8');
  const photo = randomBytes(700 * 1024);
  const empty = Buffer.alloc(0);
  await stageFiles(desk, [
    { name: 'notes.txt', mimeType: 'text/plain', buffer: notes },
    { name: 'photo.bin', mimeType: 'application/octet-stream', buffer: photo },
    { name: 'empty.dat', mimeType: 'application/octet-stream', buffer: empty },
  ]);

  await expect(desk.locator('.tray__bar-text')).toContainText('3 files');
  await expect(desk.locator('.tray__bar-text')).toContainText('staged');
  await expect(desk.locator('.file-row__name')).toHaveText(['notes.txt', 'photo.bin', 'empty.dat']);
  await clickSend(desk, 3);

  // Sender waits for the receiver to accept.
  const deskCard = desk.locator('.transfer-card');
  await expect(deskCard.locator('.transfer-card__title')).toHaveText('To Phone');
  await expect(deskCard.locator('.stamp')).toHaveText('Knocking');
  await expect(deskCard.locator('.transfer-progress__label')).toHaveText('Waiting for Phone to accept…');
  await expect(desk.locator('.tray__title')).toHaveText('Drop files here');

  // The receiver gets a visible prompt, scrolled into view, with the tab title flagging it.
  const incoming = phone.locator('.transfer-card--incoming');
  await expect(incoming).toBeVisible();
  await expect(phone).toHaveTitle(INCOMING_TITLE);
  await expect(incoming.locator('.transfer-card__title')).toHaveText('From Desk');
  await expect(incoming.locator('.transfer-card__lead')).toHaveText('Desk wants to send you 3 files.');
  await expect(incoming.locator('.transfer-file__name')).toHaveText(['notes.txt', 'photo.bin', 'empty.dat']);
  await expect(incoming.getByRole('button', { name: 'Accept 3 files' })).toBeVisible();
  await expect.poll(() => phone.evaluate(() => window.scrollY)).toBeGreaterThan(0);
  await expect(incoming.locator('.transfer-card__head')).toBeInViewport();

  const received = recordDownloads(phone, testInfo.outputPath('received'));
  await incoming.getByRole('button', { name: 'Accept 3 files' }).click();

  // Both sides report success only after the receiver verified every byte.
  await expect(deskCard.locator('.stamp')).toHaveText('Delivered');
  await expect(deskCard.locator('.progress')).toHaveAttribute('aria-valuenow', '100');
  await expect(deskCard.locator('.transfer-progress__label')).toHaveText('Delivered to Phone.');
  await expect(deskCard.locator('.transfer-file--done')).toHaveCount(3);

  const phoneCard = phone.locator('.transfer-card');
  await expect(phoneCard.locator('.stamp')).toHaveText('Arrived');
  await expect(phoneCard.locator('.progress')).toHaveAttribute('aria-valuenow', '100');
  await expect(phoneCard.locator('.transfer-progress__label')).toHaveText('Arrived from Desk.');
  await expect(phoneCard.locator('.transfer-file--done')).toHaveCount(3);
  await expect(phone.getByRole('button', { name: 'Save again' })).toBeVisible();
  await expect(phone.locator('.toast', { hasText: 'Received 3 files from Desk.' })).toBeVisible();
  await expect(phone).toHaveTitle(DEFAULT_TITLE);

  const saved = await waitForDownloads(received, 3);
  expect(saved.size).toBe(3);
  for (const [name, expected] of [
    ['notes.txt', notes],
    ['photo.bin', photo],
    ['empty.dat', empty],
  ] as const) {
    const actual = saved.get(name);
    expect(actual, `download ${name}`).toBeDefined();
    expect(actual!.equals(expected), `bytes of ${name}`).toBe(true);
  }

  expectNoPageErrors(host, guest);
});

test('declining, sender cancel, auto-accept, and manual save work as configured', async ({ browser }, testInfo) => {
  const broker = new MockMqttBroker();
  const { host, guest } = await launchRoomPair(
    browser,
    broker,
    'SEND23',
    { host: 'Desk', guest: 'Phone' },
    { viewport: DEFAULT_VIEWPORT },
  );
  const desk = host.page;
  const phone = guest.page;

  // 1. The receiver declines a request.
  await stageFiles(desk, [{ name: 'rejected.txt', mimeType: 'text/plain', buffer: Buffer.from('no thanks') }]);
  await clickSend(desk, 1);
  const declinedPrompt = phone.locator('.transfer-card--incoming');
  await expect(declinedPrompt).toBeVisible();
  await declinedPrompt.getByRole('button', { name: 'Decline' }).click();

  await expect(phone.locator('.transfer-card .stamp')).toHaveText('Declined');
  await expect(phone.locator('.transfer-card__note')).toHaveText('You declined these files.');
  await expect(phone.locator('.transfer-file')).toHaveCount(0);
  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Declined');
  await expect(desk.locator('.transfer-card__note')).toHaveText('Phone declined these files.');
  await dismissTransfer(desk);
  await dismissTransfer(phone);

  // 2. The sender withdraws a request that is still waiting.
  await stageFiles(desk, [{ name: 'abandoned.txt', mimeType: 'text/plain', buffer: Buffer.from('changed my mind') }]);
  await clickSend(desk, 1);
  await expect(phone.locator('.transfer-card--incoming')).toBeVisible();
  await desk.locator('.transfer-card').getByRole('button', { name: 'Cancel' }).click();

  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Canceled');
  await expect(phone.locator('.transfer-card .stamp')).toHaveText('Canceled');
  await expect(phone.locator('.transfer-card--incoming')).toHaveCount(0);
  await expect(phone.locator('.transfer-card__note')).toHaveText('Stopped before the last byte.');
  await dismissTransfer(desk);
  await dismissTransfer(phone);

  // 3. Turning "Ask before receiving" off accepts automatically.
  await openSettings(phone);
  const askToggle = phone.getByRole('switch', { name: 'Ask before receiving' });
  await expect(askToggle).toHaveAttribute('aria-checked', 'true');
  await askToggle.click();
  await expect(askToggle).toHaveAttribute('aria-checked', 'false');
  await closeModal(phone);

  const autoPayload = randomBytes(256 * 1024);
  const autoDir = testInfo.outputPath('auto');
  const autoDownloads = recordDownloads(phone, autoDir);
  await stageFiles(desk, [
    { name: 'auto.bin', mimeType: 'application/octet-stream', buffer: autoPayload },
  ]);
  await clickSend(desk, 1);

  await expect(phone.locator('.transfer-card .stamp')).toHaveText('Arrived');
  await expect(phone.locator('.transfer-card--incoming')).toHaveCount(0);
  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Delivered');
  const autoSaved = await waitForDownloads(autoDownloads, 1);
  expect(autoSaved.get('auto.bin')?.equals(autoPayload)).toBe(true);
  await dismissTransfer(desk);
  await dismissTransfer(phone);

  // 4. Turning automatic saving off leaves files in the tab until Save is pressed.
  await openSettings(phone);
  const autoSaveToggle = phone.getByRole('switch', { name: 'Save received files automatically' });
  await expect(autoSaveToggle).toHaveAttribute('aria-checked', 'true');
  await autoSaveToggle.click();
  await expect(autoSaveToggle).toHaveAttribute('aria-checked', 'false');
  await closeModal(phone);

  const manual = Buffer.from('Saved by hand, exactly when asked.', 'utf8');
  const manualDir = testInfo.outputPath('manual');
  const manualDownloads = recordDownloads(phone, manualDir);
  await stageFiles(desk, [{ name: 'manual.txt', mimeType: 'text/plain', buffer: manual }]);
  await clickSend(desk, 1);

  await expect(phone.locator('.transfer-card .stamp')).toHaveText('Arrived');
  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Delivered');
  const saveButton = phone.locator('.transfer-card').getByRole('button', { name: 'Save file' });
  await expect(saveButton).toBeVisible();
  await phone.waitForTimeout(400);
  expect(manualDownloads, 'no automatic download when auto-save is off').toHaveLength(0);

  await saveButton.click();
  const manualSaved = await waitForDownloads(manualDownloads, 1);
  expect(manualSaved.get('manual.txt')?.equals(manual)).toBe(true);

  expectNoPageErrors(host, guest);
});
