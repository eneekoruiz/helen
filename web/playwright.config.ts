import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://localhost:3000';
// His time zone, for these tests and for the browser: in another one, an hour a day «today» is not the same day for both.
process.env.TZ = 'Europe/Madrid';

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  // The service worker would answer before the fake server does.
  // Nor is there a graphics card where these run: drawn by the processor, she takes all of it and everything else waits. Her picture stays instead.
  use: { baseURL, timezoneId: 'Europe/Madrid', serviceWorkers: 'block', trace: 'on-first-retry', launchOptions: { args: ['--disable-3d-apis'] } },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  ...(process.env.BASE_URL ? {} : { webServer: { command: 'npm run start', url: baseURL, reuseExistingServer: true } }),
});
