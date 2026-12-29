import { expect, test, type Page } from '@playwright/test';
import {
  clickSend,
  closeModal,
  expectNoPageErrors,
  launchRoomPair,
  openSettings,
  recordDownloads,
  stageFiles,
  waitForDownloads,
  waitForPeer,
} from './helpers/app.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';

const FINGERPRINT = /^[A-Z0-9_-]{4}(?:-[A-Z0-9_-]{4}){3}$/;

async function readIdentity(page: Page): Promise<{ identityId: string; fingerprint: string }> {
  await openSettings(page);
  const element = page.locator('.identity-fingerprint');
  await expect(element).toHaveText(FINGERPRINT);
  const fingerprint = (await element.innerText()).trim();
  const identityId = await element.getAttribute('data-identity-id');
  expect(identityId).toMatch(/^[A-Za-z0-9_-]{43}$/);
  await closeModal(page);
  return { identityId: identityId!, fingerprint };
}

test('persistent identities verify peers and trust survives reloads until forgotten', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const { host, guest } = await launchRoomPair(browser, broker, 'TRST23', { host: 'Desk', guest: 'Phone' });
  const desk = host.page;
  const phone = guest.page;

  const deskIdentity = await readIdentity(desk);
  const phoneIdentity = await readIdentity(phone);
  expect(deskIdentity.identityId).not.toBe(phoneIdentity.identityId);
  expect(deskIdentity.fingerprint).not.toBe(phoneIdentity.fingerprint);

  const peerCard = desk.locator('.peer-card');
  await expect(peerCard.locator('.device__trust')).toHaveText('New device');
  const trustButton = peerCard.getByRole('button', { name: 'Trust Phone for 30 days' });
  await expect(trustButton).toBeVisible();
  await trustButton.click();
  await expect(desk.locator('.toast', { hasText: 'Phone is now trusted for 30 days.' })).toBeVisible();
  await expect(peerCard.locator('.device__trust')).toHaveText('Trusted');
  await expect(peerCard.locator('.peer-card__trust')).toHaveCount(0);

  // The stored trust record is listed with the peer's identity fingerprint.
  await openSettings(desk);
  const trustItem = desk.locator('.trust-item', { hasText: 'Phone' });
  await expect(trustItem).toBeVisible();
  await expect(trustItem.locator('.trust-badge')).toHaveText('Trusted');
  await expect(trustItem).toContainText(phoneIdentity.fingerprint);
  await expect(trustItem).toContainText(/Trusted until /);
  await closeModal(desk);

  // Reloading preserves the local identity and still recognizes the peer.
  await desk.reload();
  await waitForPeer(desk, 'Phone');
  await expect(peerCard.locator('.device__trust')).toHaveText('Trusted');
  expect(await readIdentity(desk)).toEqual(deskIdentity);

  // Forgetting removes the trust record from the list and from the peer card.
  await openSettings(desk);
  await expect(desk.locator('.trust-item')).toHaveCount(1);
  await desk.getByRole('button', { name: 'Forget Phone' }).click();
  await expect(desk.locator('.toast', { hasText: 'Phone was forgotten.' })).toBeVisible();
  await expect(desk.locator('.trust-item')).toHaveCount(0);
  await closeModal(desk);
  await expect(peerCard.locator('.device__trust')).toHaveText('New device');
  await expect(peerCard.getByRole('button', { name: 'Trust Phone for 30 days' })).toBeVisible();

  await desk.reload();
  await waitForPeer(desk, 'Phone');
  await expect(peerCard.locator('.device__trust')).toHaveText('New device');

  expectNoPageErrors(host, guest);
});

test('finished transfers are recorded, persist across reload, and can be cleared', async ({ browser }, testInfo) => {
  const broker = new MockMqttBroker();
  const { host, guest } = await launchRoomPair(browser, broker, 'HSTR23', { host: 'Desk', guest: 'Phone' });
  const desk = host.page;
  const phone = guest.page;

  // A completed batch.
  const received = recordDownloads(phone, testInfo.outputPath('history-received'));
  await stageFiles(desk, [{ name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('history payload\n') }]);
  await clickSend(desk, 1);
  await phone.locator('.transfer-card--incoming').getByRole('button', { name: 'Accept 1 file' }).click();
  await expect(desk.locator('.transfer-card .stamp')).toHaveText('Delivered');
  await expect(phone.locator('.transfer-card .stamp')).toHaveText('Arrived');
  await waitForDownloads(received, 1);

  // A declined batch.
  await stageFiles(desk, [{ name: 'skip-me.bin', buffer: Buffer.from('no') }]);
  await clickSend(desk, 1);
  const declinedPrompt = phone.locator('.transfer-card--incoming');
  await expect(declinedPrompt).toBeVisible();
  await declinedPrompt.getByRole('button', { name: 'Decline' }).click();
  await expect(desk.locator('.transfer-card .stamp').first()).toHaveText('Declined');
  await expect(phone.locator('.transfer-card .stamp').first()).toHaveText('Declined');

  // The receiver's history holds both final batches, newest first.
  await phone.getByRole('button', { name: 'History' }).click();
  const phoneDialog = phone.getByRole('dialog', { name: 'Transfer history' });
  await expect(phoneDialog).toBeVisible();
  const phoneItems = phoneDialog.locator('.history-item');
  await expect(phoneItems).toHaveCount(2);
  await expect(phoneItems.nth(0).locator('.history-item__status')).toHaveText('You declined');
  await expect(phoneItems.nth(0).locator('.history-item__title')).toHaveText('From Desk');
  await expect(phoneItems.nth(0).locator('.history-item__files')).toHaveText('skip-me.bin');
  await expect(phoneItems.nth(1).locator('.history-item__status')).toHaveText('Received');
  await expect(phoneItems.nth(1).locator('.history-item__meta')).toContainText('1 file');
  await expect(phoneItems.nth(1).locator('.history-item__files')).toHaveText('notes.txt');
  await closeModal(phone);

  await desk.getByRole('button', { name: 'History' }).click();
  const deskDialog = desk.getByRole('dialog', { name: 'Transfer history' });
  await expect(deskDialog).toBeVisible();
  const deskItems = deskDialog.locator('.history-item');
  await expect(deskItems).toHaveCount(2);
  await expect(deskItems.nth(0).locator('.history-item__status')).toHaveText('Declined');
  await expect(deskItems.nth(0).locator('.history-item__title')).toHaveText('To Phone');
  await expect(deskItems.nth(1).locator('.history-item__status')).toHaveText('Delivered');
  await expect(deskItems.nth(1).locator('.history-item__files')).toHaveText('notes.txt');
  await closeModal(desk);

  // Reloading reads the history back from IndexedDB.
  await phone.reload();
  await expect(phone.locator('.room-chip')).toContainText('Room HSTR23');
  await phone.getByRole('button', { name: 'History' }).click();
  await expect(phoneItems).toHaveCount(2);
  await expect(phoneItems.nth(0).locator('.history-item__status')).toHaveText('You declined');
  await expect(phoneItems.nth(1).locator('.history-item__files')).toHaveText('notes.txt');

  await phoneDialog.getByRole('button', { name: 'Clear history' }).click();
  await expect(phone.locator('.toast', { hasText: 'Transfer history cleared.' })).toBeVisible();
  await expect(phoneDialog.locator('.history-empty__title')).toHaveText('No finished transfers yet.');
  await closeModal(phone);

  await phone.reload();
  await expect(phone.locator('.room-chip')).toContainText('Room HSTR23');
  await phone.getByRole('button', { name: 'History' }).click();
  await expect(phoneDialog.locator('.history-empty__title')).toHaveText('No finished transfers yet.');

  expectNoPageErrors(host, guest);
});
