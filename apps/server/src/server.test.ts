import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { request } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { mediumBot } from '@spicy-rummy/bots';
import type { GameAction, PlayerView } from '@spicy-rummy/engine';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '@spicy-rummy/protocol';
import { RoomRegistry } from './rooms.ts';
import { createGameServer, type ServerOptions } from './server.ts';
import { FileRoomStore } from './store.ts';

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function startServer(dataDir = mkdtempSync(join(tmpdir(), 'rummy-')), staticDir: string | null = null, options: Partial<ServerOptions> = {}) {
  const registry = new RoomRegistry({ store: new FileRoomStore(dataDir), botDelayMs: 0, undoWindowMs: 0 });
  // The tests' clients play at machine speed, far past what the default limit allows a person.
  const server = createGameServer({ registry, staticDir, messageLimit: { capacity: 10_000, perSecond: 10_000 }, ...options });
  await new Promise<void>((resolve) => server.http.listen(0, '127.0.0.1', resolve));
  const { port } = server.http.address() as AddressInfo;
  let closed = false;
  const stop = async () => {
    if (!closed) await server.close();
    closed = true;
  };
  cleanup.push(stop);
  return { port, dataDir, stop, base: `http://127.0.0.1:${port}` };
}

/** A test client: a real socket, every message it received, and a way to wait for one. */
class Client {
  readonly got: ServerMessage[] = [];
  readonly socket: WebSocket;
  #waiters: (() => void)[] = [];
  readonly opened: Promise<void>;
  readonly closed: Promise<void>;

  constructor(port: number) {
    this.socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    this.opened = new Promise((resolve) => this.socket.once('open', () => resolve()));
    this.closed = new Promise((resolve) => this.socket.once('close', () => resolve()));
    this.socket.on('message', (data) => {
      this.got.push(JSON.parse(data.toString()) as ServerMessage);
      for (const w of this.#waiters.splice(0)) w();
    });
    cleanup.push(() => this.socket.terminate());
  }

  send(message: ClientMessage | Record<string, unknown>) {
    this.socket.send(JSON.stringify(message));
  }

  async waitFor<T extends ServerMessage>(test: (m: ServerMessage) => m is T, from = 0, ms = 5000): Promise<T> {
    const deadline = Date.now() + ms;
    for (;;) {
      const found = this.got.slice(from).find(test);
      if (found) return found;
      if (Date.now() > deadline) throw new Error(`timed out; last messages: ${JSON.stringify(this.got.slice(-3)).slice(0, 400)}`);
      await new Promise<void>((resolve) => {
        this.#waiters.push(resolve);
        setTimeout(resolve, 50);
      });
    }
  }

  latestView(): PlayerView | null {
    for (let i = this.got.length - 1; i >= 0; i--) {
      const m = this.got[i]!;
      if ((m.type === 'update' || m.type === 'started' || m.type === 'welcome') && m.view) return m.view;
    }
    return null;
  }
}

const is = <T extends ServerMessage['type']>(type: T) => (m: ServerMessage): m is Extract<ServerMessage, { type: T }> => m.type === type;
const hello = (room: string, extra: object) => ({ type: 'hello', version: PROTOCOL_VERSION, room, lastSeq: 0, ...extra }) as ClientMessage;

async function createRoom(base: string): Promise<string> {
  const res = await fetch(`${base}/api/rooms`, { method: 'POST' });
  expect(res.status).toBe(201);
  return ((await res.json()) as { code: string }).code;
}

async function joinRoom(port: number, code: string, who: object) {
  const client = new Client(port);
  await client.opened;
  client.send(hello(code, who));
  const welcome = await client.waitFor(is('welcome'));
  return { client, welcome };
}

/** Each person's moves are chosen by mediumBot from the view their browser received. */
async function playUntil(people: Client[], done: (v: PlayerView) => boolean, maxMoves = 5000) {
  const seqs = new Map<Client, number>();
  for (let moves = 0; moves < maxMoves; moves++) {
    const views = people.map((c) => c.latestView());
    if (views.some((v) => v && done(v))) return;
    let acted = false;
    for (const [i, client] of people.entries()) {
      const view = views[i];
      if (!view || view.status === 'finished') continue;
      const action: GameAction | null = view.status === 'between-deals' ? { type: 'nextDeal' } : mediumBot.choose(view);
      if (!action) continue;
      // Like RemoteGameService: continue after the last clientSeq the server told us about.
      const welcomed = client.got.filter(is('welcome')).at(-1)?.lastClientSeq ?? 0;
      const clientSeq = Math.max(seqs.get(client) ?? 0, welcomed) + 1;
      seqs.set(client, clientSeq);
      const from = client.got.length;
      client.send({ type: 'act', action, clientSeq });
      const answer = await client.waitFor((m): m is ServerMessage => (m.type === 'ack' || m.type === 'reject') && m.clientSeq === clientSeq, from);
      // Wait for the update that goes with an ack, so the next decision uses the new view.
      if (answer.type === 'ack') await client.waitFor((m): m is ServerMessage => m.type === 'update' && m.entry.seq >= answer.seq, from);
      acted ||= answer.type === 'ack';
    }
    if (!acted) await new Promise((r) => setTimeout(r, 5)); // a server bot is thinking
  }
  throw new Error('game did not reach the expected point');
}

describe('game server over real sockets', () => {
  it('creates a room, two people and a bot play a whole game, and the game record stays private', async () => {
    const { port, base, dataDir } = await startServer();
    const code = await createRoom(base);
    expect(await (await fetch(`${base}/api/rooms/${code}`)).json()).toEqual({ code, phase: 'lobby' });

    const asha = await joinRoom(port, code, { name: 'Asha' });
    const ravi = await joinRoom(port, code, { name: 'Ravi' });
    expect([asha.welcome.seat, ravi.welcome.seat]).toEqual([0, 1]);
    asha.client.send({ type: 'setBot', seat: 2, level: 'hard' });
    asha.client.send({ type: 'start' });
    await ravi.client.waitFor(is('started'));

    await playUntil([asha.client, ravi.client], (v) => v.status === 'finished');
    const finished = (m: ServerMessage): m is ServerMessage => m.type === 'update' && m.view.status === 'finished';
    await asha.client.waitFor(finished);
    await ravi.client.waitFor(finished);
    const final = asha.client.latestView()!;
    expect(final.winners?.length).toBeGreaterThan(0);
    expect(ravi.client.latestView()!.totals).toEqual(final.totals);
    // The seed (it would reveal every hand) never went over the wire.
    const { seed } = JSON.parse(readFileSync(join(dataDir, `${code}.json`), 'utf8')) as { seed: string };
    expect(seed).toBeTruthy();
    for (const c of [asha.client, ravi.client]) expect(JSON.stringify(c.got)).not.toContain(seed);
  }, 60_000);

  it('survives a dropped connection and a server restart in the middle of a game', async () => {
    const first = await startServer();
    const code = await createRoom(first.base);
    const asha = await joinRoom(first.port, code, { name: 'Asha' });
    asha.client.send({ type: 'setBot', seat: 1, level: 'medium' });
    asha.client.send({ type: 'setBot', seat: 2, level: 'easy' });
    asha.client.send({ type: 'start' });
    await asha.client.waitFor(is('started'));
    await playUntil([asha.client], (v) => v.discards.length >= 6);

    // Wi-Fi blip: the socket dies, she comes back with her token and the last seq she saw.
    const lastSeq = asha.client.got.filter(is('update')).at(-1)!.entry.seq;
    asha.client.socket.terminate();
    const back = new Client(first.port);
    await back.opened;
    back.send(hello(code, { token: asha.welcome.token, lastSeq }));
    const rejoined = await back.waitFor(is('welcome'));
    expect(rejoined.seat).toBe(0);
    expect(rejoined.log.every((e) => e.seq > lastSeq)).toBe(true);

    // The server restarts; the room comes back from disk and the game carries on.
    const before = back.latestView()!;
    await first.stop();
    await back.closed;
    const second = await startServer(first.dataDir);
    const again = new Client(second.port);
    await again.opened;
    again.send(hello(code, { token: asha.welcome.token, lastSeq: 0 }));
    const restored = await again.waitFor(is('welcome'));
    expect(restored.view?.hand).toEqual(before.hand);
    expect(restored.view?.discards.length).toBeGreaterThanOrEqual(before.discards.length);
    await playUntil([again], (v) => v.status !== 'playing' || v.dealIndex > 0);
  }, 60_000);

  it('lets someone play after the lobby shrank and moved them to another seat', async () => {
    const { port, base } = await startServer();
    const { code } = (await (await fetch(`${base}/api/rooms`, { method: 'POST' })).json()) as { code: string };
    const host = new Client(port);
    const guest = new Client(port);
    await Promise.all([host.opened, guest.opened]);
    const isRoom = (test: (m: Extract<ServerMessage, { type: 'room' }>) => boolean) => (m: ServerMessage): m is Extract<ServerMessage, { type: 'room' }> => m.type === 'room' && test(m);
    host.send({ type: 'hello', version: PROTOCOL_VERSION, room: code, name: 'Asha', lastSeq: 0 });
    await host.waitFor(isRoom(() => true));
    host.send({ type: 'setBot', seat: 1, level: 'easy' });
    await host.waitFor(isRoom((m) => m.room.seats[1]!.kind === 'bot'));
    guest.send({ type: 'hello', version: PROTOCOL_VERSION, room: code, name: 'Ravi', lastSeq: 0 });
    const lobby = await guest.waitFor(isRoom((m) => m.seat === 2));
    host.send({ type: 'configure', setup: { ...lobby.room.setup, players: 2 } });
    await guest.waitFor(isRoom((m) => m.seat === 1));
    host.send({ type: 'start' });
    await guest.waitFor((m): m is Extract<ServerMessage, { type: 'started' }> => m.type === 'started');
    // Any answer will do (it may not be their turn): before, a moved player got none at all.
    guest.send({ type: 'act', clientSeq: 1, action: { type: 'draw', player: 1, from: 'stock' } });
    const answer = await guest.waitFor((m): m is Extract<ServerMessage, { type: 'ack' | 'reject' }> => m.type === 'ack' || m.type === 'reject');
    expect(answer.type === 'reject' ? answer.error.message : '').not.toMatch(/not your seat/);
    guest.socket.close();
    await host.waitFor(isRoom((m) => m.room.seats.length === 2 && !m.room.seats[1]!.connected));
  });

  it('picks up mid-turn after a drop: a move lost with the socket is resent and applied exactly once', async () => {
    const { port, base } = await startServer();
    const code = await createRoom(base);
    const asha = await joinRoom(port, code, { name: 'Asha' });
    asha.client.send({ type: 'setBot', seat: 1, level: 'easy' });
    asha.client.send({ type: 'setBot', seat: 2, level: 'easy' });
    asha.client.send({ type: 'start' });
    await asha.client.waitFor(is('started'));
    // Play until it is Asha's turn to draw, then draw.
    await playUntil([asha.client], (v) => v.turn === 0 && v.phase === 'draw' && v.status === 'playing');
    let seq = Math.max(0, ...asha.client.got.filter(is('ack')).map((m) => m.clientSeq)) + 1;
    asha.client.send({ type: 'act', clientSeq: seq, action: { type: 'draw', player: 0, from: 'stock' } });
    await asha.client.waitFor((m): m is ServerMessage => m.type === 'ack' && m.clientSeq === seq);
    const drawn = await asha.client.waitFor((m): m is Extract<ServerMessage, { type: 'update' }> => m.type === 'update' && m.view.phase === 'discard' && m.view.turn === 0);
    const myDiscards = (v: PlayerView) => v.discards.filter((d) => d.seat === 0).length;
    const before = myDiscards(drawn.view);

    // She discards and the Wi-Fi dies at once: she never hears back.
    seq += 1;
    const discard = { type: 'act', clientSeq: seq, action: { type: 'discard', player: 0, card: drawn.view.hand[0]!.id } } as const;
    asha.client.send(discard);
    asha.client.socket.terminate();

    // Her browser reconnects with her token and resends what was unanswered.
    const back = new Client(port);
    await back.opened;
    back.send(hello(code, { token: asha.welcome.token, lastSeq: drawn.entry.seq }));
    await back.waitFor(is('welcome'));
    back.send(discard);
    await back.waitFor((m): m is ServerMessage => m.type === 'ack' && m.clientSeq === seq);
    const view = back.latestView()!;
    expect(myDiscards(view)).toBe(before + 1);
    expect(view.hand).toHaveLength(13);
  }, 30_000);

  it('limits how fast a socket may send and how many rooms one device may create', async () => {
    const { port, base } = await startServer(undefined, null, { messageLimit: { capacity: 5, perSecond: 1 }, roomLimit: { capacity: 2, perSecond: 0.001 } });
    expect((await fetch(`${base}/api/rooms`, { method: 'POST' })).status).toBe(201);
    expect((await fetch(`${base}/api/rooms`, { method: 'POST' })).status).toBe(201);
    const third = await fetch(`${base}/api/rooms`, { method: 'POST' });
    expect(third.status).toBe(429);
    expect(await third.json()).toMatchObject({ error: 'rate-limit' });

    const flood = new Client(port);
    await flood.opened;
    for (let i = 0; i < 80; i++) flood.socket.send('{}');
    await flood.waitFor((m): m is ServerMessage => m.type === 'error' && m.code === 'rate-limit');
    await flood.closed; // kept going: closed
    expect(flood.socket.readyState).toBe(WebSocket.CLOSED);
    expect(flood.got.filter((m) => m.type === 'error' && m.code === 'bad-message')).toHaveLength(5); // only the first 5 were read
  });

  it('behind a trusted proxy, limits rooms per player address, not per proxy', async () => {
    const { base } = await startServer(undefined, null, { trustProxy: true, shareAddresses: false, roomLimit: { capacity: 1, perSecond: 0.001 } });
    const create = (ip: string) => fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'fly-client-ip': ip } });
    expect((await create('203.0.113.1')).status).toBe(201);
    expect((await create('203.0.113.1')).status).toBe(429);
    expect((await create('203.0.113.2')).status).toBe(201); // someone else, same proxy
    expect((await fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'x-forwarded-for': '203.0.113.3, 10.0.0.1' } })).status).toBe(201);
    // Hosted: no network addresses for share links.
    expect(await (await fetch(`${base}/api/info`)).json()).toEqual({ addresses: [], hosted: true });
  });

  it('redirects old host names to the main address, but not the health check or other hosts', async () => {
    const { port } = await startServer(undefined, null, { canonical: { origin: 'https://rummy.example.com', fromHosts: ['old.fly.dev'] } });
    const get = (host: string, path: string) =>
      new Promise<{ status: number; location: string | undefined }>((resolve, reject) => {
        request({ host: '127.0.0.1', port, path, headers: { host } }, (res) => {
          res.resume();
          resolve({ status: res.statusCode ?? 0, location: res.headers.location });
        })
          .on('error', reject)
          .end();
      });
    expect(await get('old.fly.dev', '/r/ABCD?x=1')).toEqual({ status: 308, location: 'https://rummy.example.com/r/ABCD?x=1' });
    expect(await get('OLD.fly.dev:443', '/')).toEqual({ status: 308, location: 'https://rummy.example.com/' });
    expect((await get('old.fly.dev', '/api/info')).status).toBe(200);
    expect((await get('rummy.example.com', '/api/info')).status).toBe(200);
  });

  it('can still open a game socket on an old host name', async () => {
    const { port } = await startServer(undefined, null, { canonical: { origin: 'https://rummy.example.com', fromHosts: ['127.0.0.1'] } });
    const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
    await new Promise<void>((resolve, reject) => {
      socket.once('open', () => resolve());
      socket.once('error', reject);
    });
    expect(socket.readyState).toBe(WebSocket.OPEN);
    socket.close();
  });

  it('ignores address headers when no proxy is trusted', async () => {
    const { base } = await startServer(undefined, null, { roomLimit: { capacity: 1, perSecond: 0.001 } });
    const create = (ip: string) => fetch(`${base}/api/rooms`, { method: 'POST', headers: { 'fly-client-ip': ip } });
    expect((await create('203.0.113.1')).status).toBe(201);
    expect((await create('203.0.113.2')).status).toBe(429); // a made-up header doesn't buy more rooms
  });

  it('answers a heartbeat ping with a pong, before and after hello', async () => {
    const { port, base } = await startServer();
    const code = await createRoom(base);
    const c = new Client(port);
    await c.opened;
    c.send({ type: 'ping' });
    await c.waitFor(is('pong'));
    const { client } = await joinRoom(port, code, { name: 'Asha' });
    const from = client.got.length;
    client.send({ type: 'ping' });
    await client.waitFor(is('pong'), from);
    // A ping is not a move or a room change: nobody else hears about it.
    expect(client.got.slice(from).map((m) => m.type)).toEqual(['pong']);
  });

  it('answers bad input with errors instead of falling over', async () => {
    const { port, base } = await startServer();
    const code = await createRoom(base);
    const c = new Client(port);
    await c.opened;
    c.socket.send('not json');
    await c.waitFor((m): m is ServerMessage => m.type === 'error' && m.code === 'bad-message');
    c.send({ type: 'act', clientSeq: 1, action: { type: 'drop', player: 0 } });
    await c.waitFor((m): m is ServerMessage => m.type === 'error' && m.code === 'bad-request');
    c.send(hello('ZZZZ', { name: 'X' }));
    await c.waitFor((m): m is ServerMessage => m.type === 'error' && m.code === 'no-room');
    c.send({ type: 'hello', version: 99, room: code, lastSeq: 0 });
    await c.waitFor((m): m is ServerMessage => m.type === 'error' && m.code === 'bad-message');
    expect((await fetch(`${base}/api/rooms/NOPE`)).status).toBe(404);
    // Still serving after all that.
    expect((await fetch(`${base}/api/rooms/${code}`)).status).toBe(200);
  });

  it('serves the web app, falls back to index.html for room links, and never leaves its folder', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'rummy-web-'));
    mkdirSync(join(dir, 'assets'));
    mkdirSync(join(dir, 'privacy'));
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>Spicy Rummy</title>');
    writeFileSync(join(dir, 'privacy', 'index.html'), '<!doctype html><title>Privacy policy</title>');
    writeFileSync(join(dir, 'assets', 'app-1.js'), 'console.log(1)');
    writeFileSync(join(tmpdir(), 'rummy-secret.txt'), 'secret');
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const { base } = await startServer(undefined, dir);

    const page = await fetch(`${base}/r/K7QX`);
    expect(await page.text()).toContain('Spicy Rummy');
    expect(await (await fetch(`${base}/privacy/`)).text()).toContain('Privacy policy');
    const asset = await fetch(`${base}/assets/app-1.js`);
    expect(asset.headers.get('cache-control')).toContain('immutable');
    expect(await asset.text()).toBe('console.log(1)');
    for (const path of ['/..%2frummy-secret.txt', '/%2e%2e/rummy-secret.txt']) {
      const res = await fetch(`${base}${path}`);
      expect(await res.text()).not.toContain('secret');
    }
    expect((await fetch(`${base}/%E0`)).status).toBe(400);
  });
});
