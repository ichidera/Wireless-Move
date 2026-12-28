import { randomBytes } from 'node:crypto';
import { expect, test } from '@playwright/test';
import {
  clickSend,
  expectNoPageErrors,
  launchApp,
  recordDownloads,
  stageFiles,
  waitForDownloads,
} from './helpers/app.ts';
import { decodeQr } from './helpers/qr.ts';

test('pairs two devices with codes and no relays, then transfers files directly', async ({ browser }, testInfo) => {
  const host = await launchApp(browser, {
    name: 'Desk',
    blockRelays: true,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const guest = await launchApp(browser, { name: 'Phone', blockRelays: true });
  const desk = host.page;
  const phone = guest.page;

  await Promise.all([desk.goto('/#room=SAFE23'), phone.goto('/#room=SAFE23')]);

  // With every relay unreachable the app offers offline pairing on both sides.
  const deskBanner = desk.locator('.banner--warn');
  const phoneBanner = phone.locator('.banner--warn');
  await expect(deskBanner).toBeVisible();
  await expect(phoneBanner).toBeVisible();
  await expect(deskBanner).toContainText('The signaling relays can’t be reached.');
  await expect(desk.locator('.room-chip')).toContainText('Room SAFE23');

  // First device: create an invite.
  await deskBanner.getByRole('button', { name: 'Pair offline' }).click();
  await expect(desk.getByRole('dialog', { name: 'Pair without internet' })).toBeVisible();
  await desk.locator('.pair-choice').first().click();

  const deskCode = desk.locator('.pair-code');
  await expect(deskCode).toBeVisible();
  const invite = (await deskCode.innerText()).trim();
  expect(invite.startsWith('WM1.')).toBe(true);
  expect(invite.length).toBeLessThan(900);
  const inviteQr = desk.getByRole('img', { name: 'Offline pairing invite QR code' });
  await expect(inviteQr.locator('svg')).toBeVisible();
  expect(await decodeQr(inviteQr)).toBe(invite);

  await desk.getByRole('button', { name: 'Copy invite code' }).click();
  await expect(desk.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await desk.evaluate(() => navigator.clipboard.readText())).toBe(invite);

  // Second device: open the invite step, check the camera fallback, then use the pasted code.
  await phoneBanner.getByRole('button', { name: 'Pair offline' }).click();
  await phone.locator('.pair-choice').nth(1).click();
  const inviteInput = phone.getByLabel('Invite code from the first device');
  await expect(inviteInput).toBeVisible();

  await phone.getByRole('button', { name: 'Scan invite QR' }).click();
  const scanner = phone.getByRole('dialog', { name: 'Scan a QR code' });
  await expect(scanner).toBeVisible();
  await expect(scanner.locator('.scanner__error')).toContainText(/camera|paste the code/i);
  await scanner.getByRole('button', { name: 'Stop camera' }).click();
  await expect(scanner).toHaveCount(0);

  await inviteInput.fill('WM1.this-is-not-a-real-code');
  await phone.getByRole('button', { name: 'Create reply' }).click();
  await expect(phone.locator('.form-error')).toHaveText("That doesn't look like a Wireless Move invite code.");

  await inviteInput.fill(invite);
  await phone.getByRole('button', { name: 'Create reply' }).click();
  const phoneCode = phone.locator('.pair-code');
  await expect(phoneCode).toBeVisible();
  const reply = (await phoneCode.innerText()).trim();
  expect(reply.startsWith('WM1.')).toBe(true);
  expect(reply).not.toBe(invite);
  expect(reply.length).toBeLessThan(900);
  const replyQr = phone.getByRole('img', { name: 'Offline pairing reply QR code' });
  await expect(replyQr.locator('svg')).toBeVisible();
  expect(await decodeQr(replyQr)).toBe(reply);
  await expect(phone.locator('.pair-waiting')).toBeVisible();

  // First device: apply the reply. Both sides notice the open data channel.
  await desk.getByLabel('Reply code from the other device').fill(reply);
  await desk.getByRole('button', { name: 'Pair devices' }).click();
  await expect(desk.locator('.paired')).toBeVisible();
  await expect(desk.getByText('The devices are talking directly.')).toBeVisible();
  await expect(phone.locator('.paired')).toBeVisible();

  // Both dialogs close on their own a moment after the channel opens.
  await expect(desk.locator('.modal')).toHaveCount(0, { timeout: 6_000 });
  await expect(phone.locator('.modal')).toHaveCount(0, { timeout: 6_000 });

  const deskPeer = desk.locator('.device--peer:not(:disabled)');
  const phonePeer = phone.locator('.device--peer:not(:disabled)');
  await expect(deskPeer.locator('.device__name')).toHaveText('Phone');
  await expect(deskPeer.locator('.device__status')).toContainText('Paired directly');
  await expect(phonePeer.locator('.device__name')).toHaveText('Desk');
  await expect(phonePeer.locator('.device__status')).toContainText('Paired directly');

  // Files cross the direct data channel without any broker involved.
  const payload = randomBytes(420 * 1024);
  const note = Buffer.from('Offline but online enough.\n', 'utf8');
  await stageFiles(desk, [
    { name: 'lan-payload.bin', mimeType: 'application/octet-stream', buffer: payload },
    { name: 'lan-note.txt', mimeType: 'text/plain', buffer: note },
  ]);
  await clickSend(desk, 2);

  const incoming = phone.locator('.transfer-card--incoming');
  await expect(incoming).toBeVisible();
  await expect(incoming.locator('.transfer-card__lead')).toHaveText('Desk wants to send you 2 files.');
  const received = recordDownloads(phone, testInfo.outputPath('offline-received'));
  await incoming.getByRole('button', { name: 'Accept 2 files' }).click();

  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Delivered', { timeout: 20_000 });
  await expect(phone.locator('.transfer-card .stamp')).toHaveText('Arrived', { timeout: 20_000 });
  const saved = await waitForDownloads(received, 2);
  expect(saved.get('lan-payload.bin')?.equals(payload)).toBe(true);
  expect(saved.get('lan-note.txt')?.equals(note)).toBe(true);

  expectNoPageErrors(host, guest);
});
