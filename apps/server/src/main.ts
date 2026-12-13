// Starts the server for play on the home network:  npm run server
// Then open the printed address on each phone or laptop on the same Wi-Fi.
//   PORT (default 8787), HOST (default 0.0.0.0: every network interface), DATA_DIR (default ./data)
//   TRUST_PROXY=1: behind a proxy that sets Fly-Client-IP or X-Forwarded-For (on by default on Fly.io)
//   CANONICAL_ORIGIN, REDIRECT_HOSTS: redirect page requests for these hosts (comma-separated) to that origin
//
// Hosted on Fly.io (see fly.toml and the Dockerfile), Fly sets FLY_APP_NAME: the server then trusts
// Fly's proxy for player addresses and keeps its own network addresses to itself.

import { existsSync } from 'node:fs';
import { networkInterfaces } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { RoomRegistry } from './rooms.ts';
import { createGameServer } from './server.ts';
import { FileRoomStore } from './store.ts';

const here = dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT ?? 8787);
const host = process.env.HOST ?? '0.0.0.0';
const dataDir = resolve(process.env.DATA_DIR ?? join(here, '..', 'data'));
const webDist = join(here, '..', '..', 'web', 'dist');
const hosted = Boolean(process.env.FLY_APP_NAME);
const trustProxy = process.env.TRUST_PROXY ? process.env.TRUST_PROXY === '1' : hosted;

const registry = new RoomRegistry({ store: new FileRoomStore(dataDir) });
// CANONICAL_ORIGIN + REDIRECT_HOSTS: send old addresses (e.g. spicy-rummy.fly.dev) to the main one.
const canonicalOrigin = process.env.CANONICAL_ORIGIN?.trim();
const redirectHosts = (process.env.REDIRECT_HOSTS ?? '').split(',').map((h) => h.trim().toLowerCase()).filter(Boolean);
const canonical = canonicalOrigin && redirectHosts.length ? { origin: canonicalOrigin, fromHosts: redirectHosts } : undefined;

const server = createGameServer({ registry, staticDir: existsSync(webDist) ? webDist : null, trustProxy, shareAddresses: !hosted, ...(canonical ? { canonical } : {}) });

// 8d: clear out rooms nobody has used for a while, now and then every hour.
const sweep = () => {
  const removed = registry.sweep();
  if (removed.length) console.log(`Removed ${removed.length} idle room(s): ${removed.join(', ')}`);
};
sweep();
const sweeper = setInterval(sweep, 60 * 60 * 1000);
sweeper.unref();

server.http.listen(port, host, () => {
  console.log(`Spicy Rummy server: ${registry.size} room(s) restored from ${dataDir}`);
  if (!existsSync(webDist)) console.log('No web build found; run "npm run build" to serve the app from here too.');
  const addresses = Object.values(networkInterfaces())
    .flat()
    .filter((a) => a && a.family === 'IPv4' && !a.internal)
    .map((a) => a!.address);
  for (const address of ['localhost', ...addresses]) console.log(`  http://${address}:${port}`);
});

const stop = () => {
  console.log('Stopping…');
  void server.close().then(() => process.exit(0));
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);
