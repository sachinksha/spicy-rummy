import { join } from 'node:path';
import { defineConfig, devices } from '@playwright/test';

// Browser tests: what jsdom can't check (layout, drag and drop, real focus, online play over
// WebSockets). They run against the production build served by the bundled game server, the same
// files the hosted site runs. `npm run e2e` builds and starts it; rooms go to a scratch data folder.
const PORT = 4179;

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  use: {
    baseURL: `http://127.0.0.1:${PORT}`,
    trace: 'retain-on-failure',
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  webServer: {
    command: 'npm run build && npm run build:server && npm run start:bundle -w @spicy-rummy/server',
    url: `http://127.0.0.1:${PORT}/api/info`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { PORT: String(PORT), HOST: '127.0.0.1', DATA_DIR: join(import.meta.dirname, 'e2e', '.data') },
  },
});
