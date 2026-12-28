import { defineConfig, devices } from '@playwright/test';
import { E2E_BASE_URL } from './e2e/helpers/config.ts';

const externalServer = Boolean(process.env.E2E_BASE_URL);
const captureReadme = process.env.CAPTURE_README === '1';

export default defineConfig({
  testDir: './e2e',
  testIgnore: captureReadme ? undefined : ['**/readme-screenshots.spec.ts'],
  outputDir: 'test-results',
  timeout: 90_000,
  expect: { timeout: 10_000 },
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 2 : 0,
  // WebRTC transfers are timing-sensitive; two workers keeps CPU load predictable.
  workers: 2,
  reporter: [['list'], ['html', { open: 'never' }]],
  use: {
    baseURL: E2E_BASE_URL,
    acceptDownloads: true,
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1280, height: 900 } },
    },
  ],
  webServer: externalServer
    ? undefined
    : {
        // Test the production build (service worker, hashed assets, lazy chunks).
        command: 'npm run build && npm run preview',
        url: E2E_BASE_URL,
        reuseExistingServer: false,
        timeout: 180_000,
      },
});
