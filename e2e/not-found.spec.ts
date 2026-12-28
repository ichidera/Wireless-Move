import { expect, test } from '@playwright/test';
import { expectNoPageErrors, launchApp } from './helpers/app.ts';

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

  const homeLink = page.getByRole('link', { name: 'Back to Wireless Move' });
  await expect(homeLink).toHaveAttribute('href', '/');
  await expect(page.locator('.brand')).toHaveAttribute('href', '/');
  await homeLink.click();
  await expect(page.locator('.hero__title')).toHaveText('Send it across the room.');
  await expect(page.locator('html')).toHaveAttribute('data-theme', 'airmail');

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
  expect(await missing.text()).toContain('Nothing’s at this address.');
});
