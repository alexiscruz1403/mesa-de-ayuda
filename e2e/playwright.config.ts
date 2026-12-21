import { defineConfig, devices } from '@playwright/test';

/**
 * End-to-end tests against the seeded `helpdesk` database (`pnpm db:seed`). Locally they reuse the
 * dev servers when `pnpm dev` is running; in CI they start the production builds.
 */
const ci = !!process.env.CI;
const webUrl = process.env.E2E_WEB_URL ?? 'http://localhost:3002';
const apiUrl = process.env.E2E_API_URL ?? 'http://localhost:4002';

export default defineConfig({
  testDir: './tests',
  fullyParallel: false,
  workers: 1,
  forbidOnly: ci,
  retries: ci ? 1 : 0,
  timeout: 60_000,
  // Dev mode compiles each page on its first visit.
  expect: { timeout: ci ? 10_000 : 30_000 },
  reporter: ci ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: webUrl,
    locale: 'es-AR',
    timezoneId: 'America/Argentina/Buenos_Aires',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: [
    {
      command: ci ? 'pnpm --filter @helpdesk/api start' : 'pnpm --filter @helpdesk/api dev',
      url: `${apiUrl}/api/v1/health`,
      cwd: '..',
      reuseExistingServer: !ci,
      timeout: 120_000,
    },
    {
      command: ci ? 'pnpm --filter @helpdesk/web start' : 'pnpm --filter @helpdesk/web dev',
      url: `${webUrl}/login`,
      cwd: '..',
      reuseExistingServer: !ci,
      timeout: 180_000,
    },
  ],
});
