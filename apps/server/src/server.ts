// HTTP and WebSocket front door. Thin on purpose: it parses messages, ties each socket to
// a seat after hello, and hands everything else to the room.
//
//   POST /api/rooms        create a room → 201 { code }
//   GET  /api/rooms/:code  { code, phase } or 404, so the join screen can check a code
//   GET  /api/info         { addresses, hosted }: this machine's home-network IPv4 addresses (none when hosted),
//                          and whether it's the hosted server. Any JSON answer here means online play works.
//   WS   /ws               the game protocol (packages/protocol)
//   GET  anything else     the built web app, if a static directory is given (one port for everything)
//
// Limits (8d): each socket may send a burst of 40 messages, then 10 a second; a socket that keeps
// going past that is closed. Each IP address may create 5 rooms in a burst, then 1 a minute, and
// the server holds at most `maxRooms`. People playing never come near these numbers.

import { createReadStream, existsSync, statSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { networkInterfaces } from 'node:os';
import { extname, join, normalize, sep } from 'node:path';
import { WebSocketServer, type WebSocket } from 'ws';
import { CLOSE_REPLACED, parseClientMessage, type ServerMessage } from '@spicy-rummy/protocol';
import { KeyedLimiter, TokenBucket } from './limits.ts';
import type { Connection } from './room.ts';
import type { RoomRegistry } from './rooms.ts';

export type ServerOptions = {
  readonly registry: RoomRegistry;
  /** The built web app (apps/web/dist) to serve, or null. */
  readonly staticDir?: string | null;
  /** Close a socket that hasn't said hello by then. */
  readonly helloTimeoutMs?: number;
  /** Ping interval; a socket that misses a pong is dropped (dead Wi-Fi, sleeping laptop). */
  readonly heartbeatMs?: number;
  /** Per socket: burst size and steady messages per second. */
  readonly messageLimit?: { readonly capacity: number; readonly perSecond: number };
  /** Per IP address: burst size and steady rooms per second. */
  readonly roomLimit?: { readonly capacity: number; readonly perSecond: number };
  readonly maxRooms?: number;
  /**
   * Behind a proxy (Fly.io): every request arrives from the proxy, so the room limit keys on the
   * player's address from these headers instead. Only enable it when a proxy sets them; otherwise
   * anyone could send a made-up address.
   */
  readonly trustProxy?: boolean;
  /** List this machine's network addresses at /api/info, for home-network share links. Off when hosted. */
  readonly shareAddresses?: boolean;
  /**
   * Send page requests for these old host names to the site's main address, keeping the path
   * (so room links like /r/ABCD still work). WebSockets and /api/info (Fly's health check) are
   * never redirected, so games already open on an old address carry on.
   */
  readonly canonical?: { readonly origin: string; readonly fromHosts: readonly string[] };
};

/** Messages dropped for going too fast before the socket is closed. */
const MAX_DROPPED = 50;

const MAX_MESSAGE_BYTES = 16 * 1024;
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.png': 'image/png', '.ico': 'image/x-icon', '.woff2': 'font/woff2', '.mp3': 'audio/mpeg' };

export function createGameServer({
  registry,
  staticDir = null,
  helloTimeoutMs = 10_000,
  heartbeatMs = 30_000,
  messageLimit = { capacity: 40, perSecond: 10 },
  roomLimit = { capacity: 5, perSecond: 1 / 60 },
  maxRooms = 1000,
  trustProxy = false,
  shareAddresses = true,
  canonical,
}: ServerOptions): { http: Server; close: () => Promise<void> } {
  const roomLimiter = new KeyedLimiter(roomLimit.capacity, roomLimit.perSecond);
  const http = createServer((req, res) => handleHttp(req, res, { registry, staticDir, roomLimiter, maxRooms, trustProxy, shareAddresses, canonical }));
  const wss = new WebSocketServer({ server: http, path: '/ws', maxPayload: MAX_MESSAGE_BYTES });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on('connection', (socket) => {
    alive.set(socket, true);
    socket.on('pong', () => alive.set(socket, true));
    const conn: Connection = {
      send: (message: ServerMessage) => {
        if (socket.readyState === socket.OPEN) socket.send(JSON.stringify(message));
      },
      close: () => socket.close(CLOSE_REPLACED, 'replaced by a newer connection'),
      moved: (seat) => {
        if (joined) joined = { ...joined, seat };
      },
    };
    let joined: { code: string; seat: number } | null = null;
    const bucket = new TokenBucket(messageLimit.capacity, messageLimit.perSecond);
    let dropped = 0;
    const helloTimer = setTimeout(() => {
      if (!joined) socket.close(4001, 'no hello');
    }, helloTimeoutMs);

    socket.on('message', (data, isBinary) => {
      if (!bucket.take()) {
        if (++dropped >= MAX_DROPPED) return socket.close(4008, 'too many messages');
        if (dropped === 1) conn.send({ type: 'error', code: 'rate-limit', message: 'Too many messages at once; some were ignored.' });
        return;
      }
      dropped = 0;
      if (isBinary) return conn.send({ type: 'error', code: 'bad-message', message: 'Text frames only.' });
      const parsed = parseClientMessage(data.toString());
      if (!parsed.ok) return conn.send({ type: 'error', code: 'bad-message', message: parsed.error });
      const message = parsed.message;

      // The client's heartbeat: answering proves the whole path (socket, proxy, server) works.
      if (message.type === 'ping') return conn.send({ type: 'pong' });
      if (message.type === 'hello') {
        if (message.version !== 1) return conn.send({ type: 'error', code: 'version', message: 'Please reload the page to get the latest version.' });
        const room = registry.get(message.room);
        if (!room) return conn.send({ type: 'error', code: 'no-room', message: `There is no room ${message.room}.` });
        if (joined && (joined.code !== room.code)) registry.get(joined.code)?.disconnect(joined.seat, conn);
        const seat = room.hello(conn, message);
        if (seat !== null) joined = { code: room.code, seat };
        return;
      }
      if (!joined) return conn.send({ type: 'error', code: 'bad-request', message: 'Say hello first.' });
      registry.get(joined.code)?.handle(joined.seat, message);
    });

    socket.on('close', () => {
      clearTimeout(helloTimer);
      if (joined) registry.get(joined.code)?.disconnect(joined.seat, conn);
    });
  });

  const heartbeat = setInterval(() => {
    for (const socket of wss.clients) {
      if (!alive.get(socket)) {
        socket.terminate();
        continue;
      }
      alive.set(socket, false);
      socket.ping();
    }
  }, heartbeatMs);

  return {
    http,
    close: () =>
      new Promise((resolve) => {
        clearInterval(heartbeat);
        registry.close();
        for (const socket of wss.clients) socket.terminate();
        wss.close(() => http.close(() => resolve()));
      }),
  };
}

type HttpDeps = { registry: RoomRegistry; staticDir: string | null; roomLimiter: KeyedLimiter; maxRooms: number; trustProxy: boolean; shareAddresses: boolean; canonical: ServerOptions['canonical'] };

/** The player's address: the socket's, or behind a trusted proxy the one it reports (Fly-Client-IP, else the first X-Forwarded-For). */
export function clientAddress(req: IncomingMessage, trustProxy: boolean): string {
  if (trustProxy) {
    const fly = req.headers['fly-client-ip'];
    if (typeof fly === 'string' && fly.trim()) return fly.trim();
    const forwarded = req.headers['x-forwarded-for'];
    const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(',')[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress ?? '?';
}

function handleHttp(req: IncomingMessage, res: ServerResponse, { registry, staticDir, roomLimiter, maxRooms, trustProxy, shareAddresses, canonical }: HttpDeps): void {
  const url = new URL(req.url ?? '/', 'http://localhost');
  const hostName = (req.headers.host ?? '').toLowerCase().replace(/:\d+$/, '');
  if (canonical && url.pathname !== '/api/info' && canonical.fromHosts.includes(hostName)) {
    res.writeHead(308, { location: `${canonical.origin.replace(/\/$/, '')}${req.url ?? '/'}`, 'cache-control': 'public, max-age=3600' });
    res.end();
    return;
  }
  const json = (status: number, body: unknown) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  if (url.pathname === '/api/info' && req.method === 'GET') {
    // The server's home-network addresses, so the lobby can show a link that works on other devices.
    if (!shareAddresses) return json(200, { addresses: [], hosted: true });
    const addresses = Object.values(networkInterfaces())
      .flat()
      .filter((a) => a && a.family === 'IPv4' && !a.internal)
      .map((a) => a!.address);
    return json(200, { addresses, hosted: false });
  }
  if (url.pathname === '/api/rooms' && req.method === 'POST') {
    if (!roomLimiter.take(clientAddress(req, trustProxy))) return json(429, { error: 'rate-limit', message: 'Too many new rooms from this device. Try again in a minute.' });
    if (registry.size >= maxRooms) return json(503, { error: 'full', message: 'The server has too many rooms open. Try again later.' });
    const room = registry.create();
    return json(201, { code: room.code });
  }
  const match = /^\/api\/rooms\/([A-Z0-9]{4,8})$/.exec(url.pathname);
  if (match && req.method === 'GET') {
    const room = registry.get(match[1]!);
    return room ? json(200, { code: room.code, phase: room.meta.phase }) : json(404, { error: 'no-room' });
  }
  if (url.pathname.startsWith('/api/')) return json(404, { error: 'not-found' });

  if (!staticDir || (req.method !== 'GET' && req.method !== 'HEAD')) {
    res.writeHead(404).end();
    return;
  }
  // Static files, never outside staticDir; unknown paths get index.html so /r/K7QX loads the app.
  const root = normalize(staticDir);
  let path: string;
  try {
    path = decodeURIComponent(url.pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  let file = normalize(join(root, path));
  if (!file.startsWith(root + sep) && file !== root) {
    res.writeHead(403).end();
    return;
  }
  // A folder serves its own index.html (/privacy/), like the hosted site does.
  if (existsSync(file) && statSync(file).isDirectory()) file = join(file, 'index.html');
  if (!existsSync(file)) file = join(root, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(404).end();
    return;
  }
  const hashed = file.includes(`${sep}assets${sep}`);
  res.writeHead(200, { 'content-type': TYPES[extname(file)] ?? 'application/octet-stream', 'cache-control': hashed ? 'public, max-age=31536000, immutable' : 'no-cache' });
  createReadStream(file).pipe(res);
}
