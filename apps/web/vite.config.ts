import { execSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

// The app's version (root package.json) and build (git commit), sent with analytics so data from
// different releases can be told apart. Docker builds have no .git, so CI passes the commit in.
const appVersion = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string }).version;
function gitCommit(): string {
  const fromEnv = process.env.BUILD_SHA || process.env.VERCEL_GIT_COMMIT_SHA || process.env.GITHUB_SHA;
  if (fromEnv) return fromEnv.slice(0, 7);
  try {
    return execSync('git rev-parse --short=7 HEAD', { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim();
  } catch {
    return 'dev';
  }
}

export default defineConfig(({ mode }) => ({
  plugins: [react()],
  // The Android app's build (Capacitor copies it into android/) stays apart from the website's.
  build: {
    outDir: mode === 'android' ? 'dist-android' : 'dist',
    // Old Android WebViews (see src/oldBrowsers.ts): Vite's default targets shorten media queries to
    // `(width<=700px)`, which Chrome before 104 ignores, so phones lost their whole layout.
    cssTarget: ['chrome90', 'edge90', 'firefox114', 'safari16.4'],
  },
  define: {
    'import.meta.env.APP_VERSION': JSON.stringify(appVersion),
    'import.meta.env.BUILD': JSON.stringify(gitCommit()),
  },
  // Online play in development: the game server (npm run server) answers /api and /ws.
  server: {
    // Listen on the local network too, so phones on the same Wi-Fi can open the dev server.
    host: true,
    proxy: {
      '/api': 'http://localhost:8787',
      '/ws': { target: 'ws://localhost:8787', ws: true },
    },
  },
  test: { name: 'web', environment: 'jsdom' },
}));
