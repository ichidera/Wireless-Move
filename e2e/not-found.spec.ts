import { expect, test } from '@playwright/test';
import { expectNoPageErrors, launchApp } from './helpers/app.ts';

const REMOVED_OFFLINE_NOTICE = 'Even offline, this notice arrives.';

test('the static 404 page uses the saved theme and returns home', async ({ browser }) => {
  const session = await launchApp(browser, { name: 'Desk', blockRelays: true, prefs: { theme: 'airmail' } });
  const page = session.page;

  await page.goto('/404.html');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'airmail');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#eef2f4');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing’s at this address.');
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
    .toBe('rgb(238, 242, 244)');
  await expect(page.locator('.stamp')).toContainText('Return to sender');

  const mascot = page.locator('.mascot img');
  await expect(mascot).toBeVisible();
  await expect(mascot).toHaveAttribute('alt', /postal carrier/i);
  expect(await mascot.getAttribute('src')).toMatch(/^data:image\/webp;base64,/);
  await expect
    .poll(() => mascot.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBe(768);
  await expect(page.locator('body')).not.toContainText(REMOVED_OFFLINE_NOTICE);

  const favicons = await page.locator('link[rel="icon"]').evaluateAll((links) =>
    links.map((link) => ({
      type: link.getAttribute('type'),
      href: link.getAttribute('href') ?? '',
    })),
  );
  expect(favicons).toHaveLength(2);
  expect(favicons[0]?.type).toBe('image/svg+xml');
  expect(favicons[0]?.href).toMatch(/^data:image\/svg\+xml,/);
  expect(favicons[1]?.type).toBe('image/png');
  expect(favicons[1]?.href).toMatch(/^data:image\/png;base64,/);
  const appleTouch = page.locator('link[rel="apple-touch-icon"]');
  await expect(appleTouch).toHaveAttribute('href', /^data:image\/png;base64,/);

  const homeLink = page.getByRole('link', { name: 'Back to Wireless Move' });
  await expect(homeLink).toHaveAttribute('href', '/');
  await expect(page.locator('.brand')).toHaveAttribute('href', '/');
  await homeLink.click();
  await expect(page.locator('.hero__title')).toHaveText('Send it across the room.');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'airmail');
  await expect(page.locator('link[rel="icon"]')).toHaveCount(2);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveCount(1);

  expectNoPageErrors(session);
});

test('the 404 page follows the system in dark mode and fits a phone screen', async ({ browser }) => {
  const session = await launchApp(browser, {
    viewport: { width: 360, height: 740 },
    isMobile: true,
    hasTouch: true,
    blockRelays: true,
  });
  const page = session.page;
  await page.emulateMedia({ colorScheme: 'dark' });

  await page.goto('/404.html');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'dusk');
  await expect(page.locator('meta[name="theme-color"]')).toHaveAttribute('content', '#18140f');
  await expect
    .poll(() => page.evaluate(() => getComputedStyle(document.body).backgroundColor))
    .toBe('rgb(24, 20, 15)');
  await expect(page.getByRole('link', { name: 'Back to Wireless Move' })).toBeVisible();
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);

  expectNoPageErrors(session);
});

test('unknown routes and hosting metadata behave like a GitHub Pages deployment', async ({ request }) => {
  const home = await request.get('/');
  expect(home.status()).toBe(200);
  const html = await home.text();
  expect(html).toMatch(/<link rel="canonical" href="https?:\/\/[^"]+"\s*\/?>/);
  expect(html).toMatch(/<meta property="og:image" content="https?:\/\/[^"]+\/social-card\.png"\s*\/?>/);
  expect(html).toMatch(/<meta name="twitter:card" content="summary_large_image"\s*\/?>/);

  const robots = await request.get('/robots.txt');
  expect(robots.status()).toBe(200);
  expect(robots.headers()['content-type']).toContain('text/plain');
  expect(await robots.text()).toMatch(/Sitemap: https?:\/\/\S+\/sitemap\.xml/);

  const sitemap = await request.get('/sitemap.xml');
  expect(sitemap.status()).toBe(200);
  expect(sitemap.headers()['content-type']).toContain('application/xml');
  expect(await sitemap.text()).toContain('<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">');

  const card = await request.get('/social-card.png');
  expect(card.status()).toBe(200);
  expect(card.headers()['content-type']).toContain('image/png');
  expect((await card.body()).length).toBeGreaterThan(10_000);

  const missing = await request.get('/no-such-page', { failOnStatusCode: false });
  expect(missing.status()).toBe(404);
  expect(missing.headers()['content-type']).toContain('text/html');
  const missingHtml = await missing.text();
  expect(missingHtml).toContain('Nothing’s at this address.');
  expect(missingHtml).not.toContain(REMOVED_OFFLINE_NOTICE);

  // Nested wrong turns get the same self-contained page, with inline
  // favicons so the browser never asks the wrong directory for an icon.
  const nested = await request.get('/some/deeper/missing-page', { failOnStatusCode: false });
  expect(nested.status()).toBe(404);
  const nestedHtml = await nested.text();
  expect(nestedHtml).toContain('Nothing’s at this address.');
  expect(nestedHtml).toContain('data:image/webp;base64,');
  expect(nestedHtml).toMatch(/<link rel="icon" type="image\/svg\+xml" href="data:image\/svg\+xml,/);
  expect(nestedHtml).toMatch(/<link rel="apple-touch-icon"[^>]*href="data:image\/png;base64,/);
  expect(nestedHtml).not.toContain(REMOVED_OFFLINE_NOTICE);
  expect(nestedHtml).not.toContain('__NOT_FOUND_MASCOT__');
});

test('a nested 404 page is self-contained and finds its way home', async ({ browser }) => {
  const session = await launchApp(browser, { name: 'Desk', blockRelays: true });
  const page = session.page;

  const response = await page.goto('/some/deeper/missing-page');
  expect(response?.status()).toBe(404);
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Nothing’s at this address.');

  const mascot = page.locator('.mascot img');
  await expect(mascot).toBeVisible();
  await expect
    .poll(() => mascot.evaluate((image) => (image as HTMLImageElement).naturalWidth))
    .toBe(768);
  const iconHrefs = await page
    .locator('link[rel="icon"], link[rel="apple-touch-icon"]')
    .evaluateAll((links) => links.map((link) => link.getAttribute('href') ?? ''));
  expect(iconHrefs).toHaveLength(3);
  expect(iconHrefs.every((href) => href.startsWith('data:image/'))).toBe(true);
  await expect(page.locator('body')).not.toContainText(REMOVED_OFFLINE_NOTICE);

  const homeLink = page.getByRole('link', { name: 'Back to Wireless Move' });
  await expect(homeLink).toHaveAttribute('href', '/');
  await homeLink.click();
  await expect(page.locator('.hero__title')).toHaveText('Send it across the room.');
  expectNoPageErrors(session);
});
