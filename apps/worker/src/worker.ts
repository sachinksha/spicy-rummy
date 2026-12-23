// The hosted Spicy Rummy server on Cloudflare: the same HTTP API and WebSocket protocol as the Node
// server (apps/server/src/server.ts), which still runs games on a home network.
//
//   POST /api/rooms        create a room → 201 { code }
//   GET  /api/rooms/:code  { code, phase } or 404
//   GET  /api/info         { addresses: [], hosted: true }: online play works here
//   WS   /ws?room=CODE     the game protocol, handled by that room's Durable Object
//   anything else          the built web app (static assets, wrangler.toml [assets])
//
// Each room is its own Durable Object, named by its code (src/room-object.ts).

import { randomInt } from 'node:crypto';
import { CODE_LETTERS } from '../../server/src/rooms.ts';
import type { Env } from './env.ts';

export { RoomObject } from './room-object.ts';

const CODE = /^[A-Z0-9]{4,8}$/;

const json = (status: number, body: unknown): Response =>
  new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });

const newCode = (): string => Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');

/** A page from before the room went into the socket address: tell it to reload. */
function reloadSocket(): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  server.accept();
  server.addEventListener('message', () => {
    server.send(JSON.stringify({ type: 'error', code: 'version', message: 'Please reload the page to get the latest version.' }));
  });
  return new Response(null, { status: 101, webSocket: client });
}

/** The Android app's own page address. Its requests come from there, not from this site. */
const APP_ORIGIN = 'https://localhost';

export default {
  async fetch(request, env): Promise<Response> {
    const response = await answer(request, env);
    if (!new URL(request.url).pathname.startsWith('/api/')) return response;
    // Only the app may read the answers from another origin (the socket needs no such header).
    response.headers.append('vary', 'Origin');
    if (request.headers.get('origin') === APP_ORIGIN) response.headers.set('access-control-allow-origin', APP_ORIGIN);
    return response;
  },
} satisfies ExportedHandler<Env>;

async function answer(request: Request, env: Env): Promise<Response> {
  const url = new URL(request.url);
  const { pathname } = url;

  if (pathname === '/ws') {
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('Expected a WebSocket', { status: 426 });
    const code = (url.searchParams.get('room') ?? '').toUpperCase();
    if (!CODE.test(code)) return reloadSocket();
    return env.ROOMS.get(env.ROOMS.idFromName(code)).fetch(request);
  }

  if (pathname === '/api/info' && request.method === 'GET') return json(200, { addresses: [], hosted: true });

  if (pathname === '/api/rooms' && request.method === 'POST') {
    const address = request.headers.get('cf-connecting-ip') ?? '?';
    const { success } = await env.ROOM_LIMIT.limit({ key: address });
    if (!success) return json(429, { error: 'rate-limit', message: 'Too many new rooms from this device. Try again in a minute.' });
    for (let i = 0; i < 10; i++) {
      const code = newCode();
      if (await env.ROOMS.get(env.ROOMS.idFromName(code)).create(code)) return json(201, { code });
    }
    return json(503, { error: 'full', message: 'The server has too many rooms open. Try again later.' });
  }

  const match = /^\/api\/rooms\/([A-Z0-9]{4,8})$/.exec(pathname);
  if (match && request.method === 'GET') {
    const summary = await env.ROOMS.get(env.ROOMS.idFromName(match[1]!)).summary();
    return summary ? json(200, summary) : json(404, { error: 'no-room' });
  }
  if (pathname.startsWith('/api/')) return json(404, { error: 'not-found' });

  return env.ASSETS.fetch(request);
}
