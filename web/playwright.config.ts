import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL ?? 'http://localhost:3000';

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? 'github' : 'list',
  // The service worker would answer before the fake server does.
  use: { baseURL, serviceWorkers: 'block', trace: 'on-first-retry' },
  projects: [{ name: 'phone', use: { ...devices['Pixel 7'] } }],
  ...(process.env.BASE_URL ? {} : { webServer: { command: 'npm run start', url: baseURL, reuseExistingServer: true } }),
});
