import { expect, test } from '@playwright/test';
import { expectNoPageErrors, launchApp } from './helpers/app.ts';
import { APP_VERSION } from './helpers/config.ts';

test('the production build installs a service worker and opens from cache while offline', async ({ browser }) => {
  const session = await launchApp(browser, { name: 'Desk', blockRelays: true });
  const page = session.page;

  await page.goto('/');
  await expect(page.locator('link[rel="manifest"]')).toHaveAttribute('href', 'manifest.webmanifest');
  const manifest = await page.evaluate(async () => {
    const response = await fetch('manifest.webmanifest');
    return response.json() as Promise<{
      name: string;
      display: string;
      start_url: string;
      icons: Array<{ sizes: string; purpose?: string }>;
    }>;
  });
  expect(manifest.name).toBe('Wireless Move');
  expect(manifest.display).toBe('standalone');
  expect(manifest.start_url).toBe('./');
  expect(manifest.icons.map((icon) => icon.sizes)).toEqual(
    expect.arrayContaining(['192x192', '512x512']),
  );

  // Wait for the worker to install and take control of the page.
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() => page.evaluate(() => Boolean(navigator.serviceWorker.controller)), { timeout: 15_000 })
    .toBe(true);

  const cacheSummary = await page.evaluate(async () => {
    const keys = await caches.keys();
    const counts = await Promise.all(
      keys
        .filter((key) => key.startsWith('wireless-move-'))
        .map(async (key) => (await (await caches.open(key)).keys()).length),
    );
    return { keys, counts };
  });
  expect(cacheSummary.keys.some((key) => key.startsWith('wireless-move-'))).toBe(true);
  expect(Math.max(0, ...cacheSummary.counts)).toBeGreaterThan(5);

  // Cut the network: a fresh navigation and its assets now come from the precache.
  await session.context.setOffline(true);
  await page.goto('/?offline=1#room=SAFE24');
  await expect(page.locator('.hero__title')).toHaveText('Send it across the room.');
  await expect(page.locator('.tray__title')).toHaveText('Drop files here');
  await expect(page.locator('.room-chip')).toContainText('Room SAFE24');
  await expect(page.locator('.footer__version')).toContainText(`v${APP_VERSION}`);

  // A reload with no connection still boots the cached shell.
  await page.reload();
  await expect(page.locator('.hero__title')).toHaveText('Send it across the room.');
  await expect(page.locator('.masthead .brand__name')).toHaveText('Wireless Move');
  await expect(page.locator('.room-chip')).toContainText('Room SAFE24');

  // An unknown address offline gets the precached 404 page with a real 404 status.
  const notFoundResponse = await page.goto('/a-route-that-does-not-exist');
  expect(notFoundResponse?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing’s at this address.');
  const homeLink = page.getByRole('link', { name: 'Back to Wireless Move' });
  await expect(homeLink).toHaveAttribute('href', /^https?:\/\/[^/]+\/$/);
  await homeLink.click();
  await expect(page.locator('.hero__title')).toHaveText('Send it across the room.');
  await expect(page.locator('.masthead .brand__name')).toHaveText('Wireless Move');

  expectNoPageErrors(session);
});
