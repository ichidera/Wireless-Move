import { expect, test, type Page } from '@playwright/test';
import { closeModal, expectNoPageErrors, launchApp, openSettings } from './helpers/app.ts';
import { PREFS_STORAGE_KEY } from './helpers/config.ts';
import { MockMqttBroker } from './helpers/mock-broker.ts';

const PALETTES = [
  { name: 'Paper', id: 'paper', meta: '#f4efe4', paper: 'rgb(244, 239, 228)' },
  { name: 'Dusk', id: 'dusk', meta: '#18140f', paper: 'rgb(24, 20, 15)' },
  { name: 'Airmail', id: 'airmail', meta: '#eef2f4', paper: 'rgb(238, 242, 244)' },
  { name: 'Field Notes', id: 'field-notes', meta: '#eff0e4', paper: 'rgb(239, 240, 228)' },
  { name: 'Night Mail', id: 'night-mail', meta: '#10161f', paper: 'rgb(16, 22, 31)' },
] as const;

async function readContrast(page: Page, selectors: string[]) {
  return page.evaluate((requestedSelectors) => {
    const parseColor = (value: string) => {
      const match = /rgba?\(([^)]+)\)/.exec(value);
      if (!match) return null;
      const parts = match[1]!.split(',').map((part) => Number.parseFloat(part.trim()));
      return { r: parts[0]!, g: parts[1]!, b: parts[2]!, a: parts[3] ?? 1 };
    };
    const effectiveBackground = (element: Element) => {
      const layers = [];
      let node: Element | null = element;
      while (node) {
        const color = parseColor(getComputedStyle(node).backgroundColor);
        if (color && color.a > 0) layers.push(color);
        node = node.parentElement;
      }
      let composed = { r: 255, g: 255, b: 255, a: 1 };
      for (let index = layers.length - 1; index >= 0; index -= 1) {
        const layer = layers[index]!;
        composed = {
          r: layer.r * layer.a + composed.r * (1 - layer.a),
          g: layer.g * layer.a + composed.g * (1 - layer.a),
          b: layer.b * layer.a + composed.b * (1 - layer.a),
          a: 1,
        };
      }
      return composed;
    };
    const luminance = (color: { r: number; g: number; b: number }) => {
      const channels = [color.r, color.g, color.b].map((value) => {
        const scaled = value / 255;
        return scaled <= 0.04045 ? scaled / 12.92 : Math.pow((scaled + 0.055) / 1.055, 2.4);
      });
      return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
    };
    const contrast = (selector: string) => {
      const element = document.querySelector(selector);
      if (!element) return null;
      const background = effectiveBackground(element);
      const foreground = parseColor(getComputedStyle(element).color);
      if (!foreground) return null;
      const blended = {
        r: foreground.r * foreground.a + background.r * (1 - foreground.a),
        g: foreground.g * foreground.a + background.g * (1 - foreground.a),
        b: foreground.b * foreground.a + background.b * (1 - foreground.a),
      };
      const first = luminance(blended);
      const second = luminance(background);
      return (Math.max(first, second) + 0.05) / (Math.min(first, second) + 0.05);
    };

    const ratios: Record<string, number | null> = {};
    for (const selector of requestedSelectors) ratios[selector] = contrast(selector);
    const send = document.querySelector('.btn--send');
    return {
      ratios,
      sendDisabled: send instanceof HTMLButtonElement ? send.disabled : false,
    };
  }, selectors);
}

test('theme picker switches palettes, follows the system on auto, and persists', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const session = await launchApp(browser, { name: 'Desk', broker, prefs: { theme: 'auto' } });
  const page = session.page;
  await page.emulateMedia({ colorScheme: 'light' });
  await page.goto('/#room=THEM23');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');

  await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#f4efe4');

  await openSettings(page);
  const dialog = page.getByRole('dialog', { name: 'Settings' });
  await expect(dialog.getByRole('group', { name: 'Theme' })).toBeVisible();
  await expect(dialog.getByRole('radio')).toHaveCount(6);
  await expect(dialog.getByRole('radio', { name: /^Auto/ })).toBeChecked();

  for (const palette of PALETTES) {
    await dialog.getByRole('radio', { name: new RegExp(`^${palette.name}`) }).check();
    await expect(page.locator('html')).toHaveAttribute('data-theme', palette.id);
    await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', palette.meta);
    await expect
      .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
      .toBe(palette.paper);
    await expect(dialog.getByRole('radio', { name: new RegExp(`^${palette.name}`) })).toBeChecked();
  }

  // Explicit palettes ignore the system scheme; Auto follows it live.
  await dialog.getByRole('radio', { name: /^Auto/ }).check();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dusk');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#18140f');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'paper');

  await dialog.getByRole('radio', { name: /^Night Mail/ }).check();
  await page.emulateMedia({ colorScheme: 'dark' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night-mail');
  await page.emulateMedia({ colorScheme: 'light' });
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night-mail');

  const stored = await page.evaluate((key) => localStorage.getItem(key), PREFS_STORAGE_KEY);
  expect(JSON.parse(stored ?? '{}').theme).toBe('night-mail');
  await closeModal(page);

  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night-mail');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#10161f');
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
    .toBe('rgb(16, 22, 31)');
  await openSettings(page);
  await expect(page.getByRole('dialog', { name: 'Settings' }).getByRole('radio', { name: /^Night Mail/ })).toBeChecked();

  expectNoPageErrors(session);
});

test('dark palettes keep helper text and disabled controls readable', async ({ browser }) => {
  const broker = new MockMqttBroker();
  for (const theme of ['dusk', 'night-mail'] as const) {
    const session = await launchApp(browser, { name: 'Desk', broker, prefs: { theme } });
    const page = session.page;
    await page.goto('/#room=DARK24');
    await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');
    await expect(page.locator('html')).toHaveAttribute('data-theme', theme);

    const main = await readContrast(page, ['.btn--send', '.tray__hint', '.tray__to', '.footer__note']);
    expect(main.sendDisabled).toBe(true);
    for (const [selector, ratio] of Object.entries(main.ratios)) {
      expect(ratio, `${theme}: ${selector}`).not.toBeNull();
      expect(ratio!, `${theme}: ${selector}`).toBeGreaterThanOrEqual(4.5);
    }

    await openSettings(page);
    await page.waitForTimeout(250);
    const modal = await readContrast(page, [
      '.field__hint',
      '.setting-row__hint',
      '.settings-extra .modal__text',
    ]);
    for (const [selector, ratio] of Object.entries(modal.ratios)) {
      expect(ratio, `${theme}: ${selector}`).not.toBeNull();
      expect(ratio!, `${theme}: ${selector}`).toBeGreaterThanOrEqual(4.5);
    }
    await closeModal(page);
    expectNoPageErrors(session);
    await session.context.close();
  }
});

test('the corner window mirrors live theme changes', async ({ browser }) => {
  const broker = new MockMqttBroker();
  const session = await launchApp(browser, { name: 'Desk', broker, prefs: { theme: 'night-mail' } });
  const page = session.page;
  await page.goto('/#room=THEM24');
  await expect(page.locator('.section__meta').first()).toContainText('3 of 3 relays up');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'night-mail');

  await page.locator('.masthead button[aria-label="Float in a corner window"]').click();
  await expect.poll(() => session.context.pages().length, { timeout: 8_000 }).toBe(2);
  const miniPage = session.context.pages().find((candidate) => candidate !== page);
  expect(miniPage, 'corner window page').toBeDefined();
  miniPage!.on('pageerror', (error) => session.pageErrors.push(error.message));
  const mini = miniPage!.locator('#pip-root .mini');
  await expect(mini).toBeVisible();
  await expect(miniPage!.locator('html')).toHaveAttribute('data-theme', 'night-mail');
  await expect.poll(() => mini.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(16, 22, 31)');

  await openSettings(page);
  await page.getByRole('radio', { name: /^Airmail/ }).check();
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'airmail');
  await expect(miniPage!.locator('html')).toHaveAttribute('data-theme', 'airmail');
  await expect.poll(() => mini.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe('rgb(238, 242, 244)');

  expectNoPageErrors(session);
});
