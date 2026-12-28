import { expect, test } from '@playwright/test';
import {
  closeModal,
  expectNoPageErrors,
  launchApp,
  launchRoomPair,
  openSettings,
  waitForPeer,
} from './helpers/app.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';
import { decodeQr } from './helpers/qr.ts';

interface FakeWakeLockState {
  requests: number;
  releases: number;
  lastType: string | null;
}

test('room modal shares code, link and QR; new codes and joins move the room', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, {
    name: 'Desk',
    broker,
    permissions: ['clipboard-read', 'clipboard-write'],
  });
  const page = desk.page;
  await page.goto('/#room=ABCD23');

  const chip = page.locator('.room-chip');
  await expect(chip).toContainText('Room ABCD23');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  // Editing the URL hash (or opening a pasted room link) switches rooms too.
  await page.evaluate(() => {
    window.location.hash = '#room=HASH23';
  });
  await expect(chip).toContainText('Room HASH23');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');
  await page.evaluate(() => {
    window.location.hash = '#room=ABCD23';
  });
  await expect(chip).toContainText('Room ABCD23');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  await chip.click();
  await expect(page.getByRole('dialog', { name: 'The room' })).toBeVisible();
  const digits = page.locator('.room-code__digits');
  await expect(digits).toHaveAttribute('aria-label', 'Room code ABCD23');
  const link = page.locator('.room-share__link');
  await expect(link).toHaveText(/#room=ABCD23$/);
  const roomQr = page.getByRole('img', { name: 'QR code to join room ABCD23' });
  await expect(roomQr.locator('svg')).toBeVisible();
  expect(await decodeQr(roomQr)).toBe((await link.innerText()).trim());
  await expect(page.locator('.relay-line')).toContainText('Relay connected — ready for other devices.');

  // Copy link uses the clipboard and confirms it on the button.
  await page.getByRole('button', { name: 'Copy link' }).click();
  await expect(page.getByRole('button', { name: 'Copied' })).toBeVisible();
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(await page.evaluate(() => location.href));

  // A new code replaces the room and updates the share URL.
  await page.getByRole('button', { name: 'New code' }).click();
  await expect(digits).not.toHaveAttribute('aria-label', 'Room code ABCD23');
  const newLabel = await digits.getAttribute('aria-label');
  const newCode = newLabel?.replace('Room code ', '') ?? '';
  expect(newCode).toMatch(/^[A-Z2-9]{6}$/);
  expect(new URL(page.url()).hash).toBe(`#room=${newCode}`);
  await expect(link).toContainText(`#room=${newCode}`);
  await expect(page.locator('.relay-line')).toContainText('Relay connected — ready for other devices.');

  // Invalid join input is rejected without leaving the room.
  const codeInput = page.locator('.input--code');
  await codeInput.fill('no!');
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(page.locator('.field__error')).toHaveText(
    'Room codes are six letters and numbers, like K7Q2M9.',
  );
  expect(new URL(page.url()).hash).toBe(`#room=${newCode}`);

  // A valid code (even lowercase) switches the room.
  await codeInput.fill('wxyz23');
  await page.getByRole('button', { name: 'Join', exact: true }).click();
  await expect(digits).toHaveAttribute('aria-label', 'Room code WXYZ23');
  expect(new URL(page.url()).hash).toBe('#room=WXYZ23');
  await expect(page.locator('.toast', { hasText: 'Joined room WXYZ23.' })).toBeVisible();
  await expect(page.locator('.relay-line')).toContainText('Relay connected');

  await closeModal(page);
  await expect(chip).toContainText('Room WXYZ23');

  // The joined room is live: a second device lands in the same room and connects.
  const phone = await launchApp(browser, { name: 'Phone', broker });
  await phone.page.goto('/#room=WXYZ23');
  await Promise.all([waitForPeer(page, 'Phone'), waitForPeer(phone.page, 'Desk')]);

  expectNoPageErrors(desk, phone);
});

test('device name changes reach peers and preferences survive a reload', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const { host, guest } = await launchRoomPair(browser, broker, 'NAME23', { host: 'Desk', guest: 'Phone' });
  const desk = host.page;
  const phone = guest.page;

  await openSettings(desk);
  const nameInput = desk.getByLabel('Name of this device');
  await expect(nameInput).toHaveValue('Desk');
  await nameInput.fill('Studio Laptop');
  await nameInput.press('Enter');
  await expect(desk.locator('.toast', { hasText: 'Device name updated.' })).toBeVisible();
  await closeModal(desk);

  await expect(desk.locator('.device--self .device__name')).toHaveText('Studio Laptop');
  await waitForPeer(phone, 'Studio Laptop');

  await openSettings(desk);
  const askToggle = desk.getByRole('switch', { name: 'Ask before receiving' });
  await askToggle.click();
  await expect(askToggle).toHaveAttribute('aria-checked', 'false');
  await closeModal(desk);

  // Reloading restores the saved name and preference.
  await desk.reload();
  await expect(desk.locator('.device--self .device__name')).toHaveText('Studio Laptop');
  await openSettings(desk);
  await expect(desk.getByRole('switch', { name: 'Ask before receiving' })).toHaveAttribute(
    'aria-checked',
    'false',
  );

  // A blank name is never saved.
  const reloadedName = desk.getByLabel('Name of this device');
  await reloadedName.fill('   ');
  await reloadedName.press('Enter');
  await expect(reloadedName).toHaveValue('Studio Laptop');
  await closeModal(desk);
  await expect(desk.locator('.device--self .device__name')).toHaveText('Studio Laptop');

  const stored = await desk.evaluate(() => JSON.parse(localStorage.getItem('wireless-move:prefs:v1') ?? '{}'));
  expect(stored.deviceName).toBe('Studio Laptop');
  expect(stored.deviceNameCustom).toBe(true);
  expect(stored.askBeforeReceiving).toBe(false);

  // A custom name can be handed back to this window's automatic name.
  await openSettings(desk);
  const reset = desk.getByRole('button', { name: /Use automatic name \(/ });
  await expect(reset).toBeVisible();
  const autoName = /\((.+)\)/.exec(await reset.innerText())?.[1] ?? '';
  expect(autoName).toMatch(/^(Windows|Linux|Mac|Device) [A-HJ-KM-NP-Z2-9]{4}$/);
  await reset.click();
  await expect(desk.locator('.toast', { hasText: 'Automatic device name restored.' })).toBeVisible();
  await expect(desk.locator('.field__reset')).toHaveCount(0);
  await closeModal(desk);
  await expect(desk.locator('.device--self .device__name')).toHaveText(autoName);
  await waitForPeer(phone, autoName);

  const autoStored = await desk.evaluate(() => JSON.parse(localStorage.getItem('wireless-move:prefs:v1') ?? '{}'));
  expect(autoStored.deviceNameCustom).toBe(false);
  expect(autoStored.deviceName).toBeUndefined();

  expectNoPageErrors(host, guest);
});

test('automatic names use a device label and a per-window tag', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, { broker });
  const page = desk.page;
  await page.goto('/#room=AUTN24');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  const selfName = page.locator('.device--self .device__name');
  await expect(selfName).toHaveText(/^(Windows|Linux|Mac|Device) [A-HJ-KM-NP-Z2-9]{4}$/);
  const firstWindowName = await selfName.innerText();
  expect(firstWindowName).not.toBe('Windows PC');

  await openSettings(page);
  await expect(page.locator('.field__hint')).toContainText(`Automatic for this window: ${firstWindowName}`);
  await expect(page.locator('.field__reset')).toHaveCount(0);
  await closeModal(page);

  // A second window keeps its own tag, while reloading the first keeps its name.
  const second = await desk.context.newPage();
  await second.goto('/#room=AUTN24');
  await expect(second.locator('.section__meta').first()).toContainText('3 of 3 relays up');
  await expect(second.locator('.device--self .device__name')).toHaveText(
    /^(Windows|Linux|Mac|Device) [A-HJ-KM-NP-Z2-9]{4}$/,
  );
  const secondWindowName = await second.locator('.device--self .device__name').innerText();
  expect(secondWindowName).not.toBe(firstWindowName);

  await page.reload();
  await expect(page.locator('.device--self .device__name')).toHaveText(firstWindowName);
  await second.close();

  // Stored automatic preferences ignore any stale generic name.
  const legacy = await launchApp(browser, {
    broker,
    prefs: { deviceName: 'Windows PC', deviceNameCustom: false, theme: 'dusk' },
  });
  await legacy.page.goto('/#room=AUTN25');
  await expect(legacy.page.locator('.device--self .device__name')).toHaveText(
    /^(Windows|Linux|Mac|Device) [A-HJ-KM-NP-Z2-9]{4}$/,
  );
  await expect(legacy.page.locator('.device--self .device__name')).not.toHaveText('Windows PC');
  await expect(legacy.page.locator('html')).toHaveAttribute('data-theme', 'dusk');

  expectNoPageErrors(desk, legacy);
});

test('modals trap focus, restore it on Escape, and explain the app', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const desk = await launchApp(browser, { name: 'Desk', broker });
  const page = desk.page;
  await page.goto('/#room=KEYS23');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  const howButton = page.locator('.masthead__how-text');
  await howButton.click();
  const howDialog = page.getByRole('dialog', { name: 'How it works' });
  await expect(howDialog).toBeVisible();
  await expect(howDialog.locator('.how-step')).toHaveCount(3);
  await expect(howDialog.locator('.how-card')).toHaveCount(4);
  expect(await page.evaluate(() => document.body.classList.contains('modal-open'))).toBe(true);

  // Focus stays inside the dialog when tabbing backwards past the first control.
  await page.keyboard.press('Shift+Tab');
  expect(await page.evaluate(() => Boolean(document.activeElement?.closest('.modal')))).toBe(true);

  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  await expect(howButton).toBeFocused();
  expect(await page.evaluate(() => document.body.classList.contains('modal-open'))).toBe(false);

  // Invite opens the room dialog and closing it returns focus to the opener.
  const invite = page.locator('.device--invite');
  await invite.click();
  await expect(page.getByRole('dialog', { name: 'The room' })).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(page.locator('.modal')).toHaveCount(0);
  await expect(invite).toBeFocused();

  expectNoPageErrors(desk);
});

test('the screen wake lock follows visibility and the keep-awake preference', async ({ browser }) => {
  const desk = await launchApp(browser, {
    name: 'Desk',
    blockRelays: true,
    prefs: { keepAwake: true },
  });
  const page = desk.page;
  await desk.context.addInitScript(() => {
    const state: FakeWakeLockState = { requests: 0, releases: 0, lastType: null };
    (window as unknown as { __wakeLock: FakeWakeLockState }).__wakeLock = state;
    Object.defineProperty(navigator, 'wakeLock', {
      configurable: true,
      value: {
        request: async (type: string) => {
          state.requests += 1;
          state.lastType = type;
          const listeners: Array<() => void> = [];
          let detach = () => {};
          const sentinel = {
            type,
            released: false,
            addEventListener: (name: string, listener: () => void) => {
              if (name === 'release') listeners.push(listener);
            },
            release: async () => {
              if (sentinel.released) return;
              sentinel.released = true;
              detach();
              state.releases += 1;
              for (const listener of listeners) listener();
            },
          };
          // Real browsers release the sentinel when the tab becomes hidden.
          const onHidden = () => {
            if (document.visibilityState !== 'visible') void sentinel.release();
          };
          document.addEventListener('visibilitychange', onHidden);
          detach = () => document.removeEventListener('visibilitychange', onHidden);
          return sentinel;
        },
      },
    });
  });
  await page.goto('/#room=WAKE24');
  await expect(page.locator('.room-chip')).toContainText('Room WAKE24');

  const wakeState = () =>
    page.evaluate(
      () => (window as unknown as { __wakeLock: FakeWakeLockState }).__wakeLock,
    );
  await expect.poll(async () => (await wakeState()).requests).toBe(1);
  expect((await wakeState()).lastType).toBe('screen');
  expect((await wakeState()).releases).toBe(0);

  await openSettings(page);
  const keepAwake = page.getByRole('switch', { name: 'Keep the screen awake' });
  const keepAwakeRow = page.locator('.setting-row', { hasText: 'Keep the screen awake' });
  await expect(keepAwake).toHaveAttribute('aria-checked', 'true');
  await expect(keepAwakeRow).toContainText('On — the screen stays lit while this tab is open.');

  // Hiding the tab releases the lock; coming back re-acquires it.
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'hidden' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(async () => (await wakeState()).releases).toBe(1);
  await expect(keepAwakeRow).toContainText('On — it switches on as soon as you touch the page.');
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', { configurable: true, get: () => 'visible' });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await expect.poll(async () => (await wakeState()).requests).toBe(2);
  await expect(keepAwakeRow).toContainText('On — the screen stays lit while this tab is open.');

  // Switching the preference off releases immediately and is saved.
  await keepAwake.click();
  await expect(keepAwake).toHaveAttribute('aria-checked', 'false');
  await expect.poll(async () => (await wakeState()).releases).toBe(2);
  await expect(keepAwakeRow).toContainText('Off — your device may sleep mid-transfer.');
  await closeModal(page);
  const stored = await page.evaluate(() => JSON.parse(localStorage.getItem('wireless-move:prefs:v1') ?? '{}'));
  expect(stored.keepAwake).toBe(false);

  expectNoPageErrors(desk);
});
