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
    // The server lets one address make 5 rooms in a burst. Each test process (a retry starts a new one) counts as its own.
    extraHTTPHeaders: { 'x-forwarded-for': `10.0.0.${process.env.TEST_WORKER_INDEX ?? 0}` },
  },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // E2E_SERVER=worker: the same tests against the hosted server (Cloudflare Worker, run by wrangler dev).
  webServer: process.env.E2E_SERVER === 'worker' ? {
    command: `npm run build && npx wrangler dev -c apps/worker/wrangler.toml --ip 127.0.0.1 --port ${PORT} --persist-to e2e/.data/wrangler`,
    url: `http://127.0.0.1:${PORT}/api/info`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
  } : {
    command: 'npm run build && npm run build:server && npm run start:bundle -w @spicy-rummy/server',
    url: `http://127.0.0.1:${PORT}/api/info`,
    reuseExistingServer: !process.env.CI,
    timeout: 120_000,
    env: { PORT: String(PORT), HOST: '127.0.0.1', TRUST_PROXY: '1', DATA_DIR: join(import.meta.dirname, 'e2e', '.data') },
  },
});
