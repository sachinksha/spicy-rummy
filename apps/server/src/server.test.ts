import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import WebSocket from 'ws';
import { mediumBot } from '@my-rummy/bots';
import type { GameAction, PlayerView } from '@my-rummy/engine';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '@my-rummy/protocol';
import { RoomRegistry } from './rooms.ts';
import { createGameServer } from './server.ts';
import { FileRoomStore } from './store.ts';

const cleanup: (() => Promise<void> | void)[] = [];
afterEach(async () => {
  for (const fn of cleanup.splice(0).reverse()) await fn();
});

async function startServer(dataDir = mkdtempSync(join(tmpdir(), 'rummy-')), staticDir: string | null = null) {
  const registry = new RoomRegistry({ store: new FileRoomStore(dataDir), botDelayMs: 0, undoWindowMs: 0 });
  const server = createGameServer({ registry, staticDir });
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
    writeFileSync(join(dir, 'index.html'), '<!doctype html><title>My Rummy</title>');
    writeFileSync(join(dir, 'assets', 'app-1.js'), 'console.log(1)');
    writeFileSync(join(tmpdir(), 'rummy-secret.txt'), 'secret');
    cleanup.push(() => rmSync(dir, { recursive: true, force: true }));
    const { base } = await startServer(undefined, dir);

    const page = await fetch(`${base}/r/K7QX`);
    expect(await page.text()).toContain('My Rummy');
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
