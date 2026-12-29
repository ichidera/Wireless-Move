import { expect, test } from '@playwright/test';
import { closeModal, expectNoPageErrors, launchApp, openSettings } from './helpers/app.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';

test('relay settings validate input, persist across reload, and clear cleanly', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, { name: 'Desk', broker });
  const page = desk.page;
  await page.goto('/#room=REAY23');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  await openSettings(page);
  const stun = page.getByLabel('STUN URLs', { exact: true });
  const turn = page.getByLabel('TURN URLs', { exact: true });
  const username = page.getByLabel('TURN username', { exact: true });
  const credential = page.getByLabel('TURN credential', { exact: true });
  await expect(stun).toHaveValue('');
  await expect(turn).toHaveValue('');
  await expect(username).toHaveValue('');
  await expect(credential).toHaveValue('');

  await stun.fill('stun:stun.example.org:3478, http://bad.example, stuns:backup.example.org:5349');
  await turn.fill('turn:relay.example.org:3478?transport=udp, not-a-url');
  await username.fill('desk-user');
  await credential.fill('secret-pass');
  await page.getByRole('button', { name: 'Save relays' }).click();
  await expect(
    page.locator('.toast', { hasText: 'Ignored 2 invalid relay URLs. Use stun: or turn: addresses.' }),
  ).toBeVisible();

  // Valid entries are canonicalized and invalid ones dropped.
  await expect(stun).toHaveValue('stun:stun.example.org:3478, stuns:backup.example.org:5349');
  await expect(turn).toHaveValue('turn:relay.example.org:3478?transport=udp');
  await expect(username).toHaveValue('desk-user');
  await expect(credential).toHaveValue('secret-pass');
  const stored = await page.evaluate(
    () => JSON.parse(localStorage.getItem('wireless-move:prefs:v1') ?? '{}').ice,
  );
  expect(stored).toEqual({
    stunUrls: 'stun:stun.example.org:3478, stuns:backup.example.org:5349',
    turnUrls: 'turn:relay.example.org:3478?transport=udp',
    turnUsername: 'desk-user',
    turnCredential: 'secret-pass',
  });
  await closeModal(page);

  // Reloading restores the saved relay configuration.
  await page.reload();
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');
  await openSettings(page);
  await expect(stun).toHaveValue('stun:stun.example.org:3478, stuns:backup.example.org:5349');
  await expect(turn).toHaveValue('turn:relay.example.org:3478?transport=udp');
  await expect(username).toHaveValue('desk-user');
  await expect(credential).toHaveValue('secret-pass');

  await page.getByRole('button', { name: 'Clear relays' }).click();
  await expect(
    page.locator('.toast', { hasText: 'Relay settings saved for new connections.' }),
  ).toBeVisible();
  await expect(stun).toHaveValue('');
  await expect(turn).toHaveValue('');
  await expect(username).toHaveValue('');
  await expect(credential).toHaveValue('');
  const cleared = await page.evaluate(
    () => JSON.parse(localStorage.getItem('wireless-move:prefs:v1') ?? '{}').ice,
  );
  expect(cleared).toEqual({ stunUrls: '', turnUrls: '', turnUsername: '', turnCredential: '' });

  expectNoPageErrors(desk);
});
