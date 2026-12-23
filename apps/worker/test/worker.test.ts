// Runs the Worker locally (`wrangler dev`: the real workerd runtime, Durable Objects and all) and
// plays the way the browser does: create a room over HTTP, then join and start it over a WebSocket.
import { spawn, type ChildProcess } from 'node:child_process';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { ServerMessage } from '@spicy-rummy/protocol';

const PORT = 8798;
const BASE = `http://127.0.0.1:${PORT}`;
let server: ChildProcess;

beforeAll(async () => {
  // wrangler wants the assets folder to exist; CI's unit-test job doesn't build the web app.
  mkdirSync(join(import.meta.dirname, '..', '..', 'web', 'dist'), { recursive: true });
  server = spawn('npx', ['wrangler', 'dev', '--port', String(PORT), '--ip', '127.0.0.1', '--persist-to', join(import.meta.dirname, '.wrangler-test')], {
    cwd: join(import.meta.dirname, '..'),
    stdio: 'ignore',
    detached: true,
  });
  for (let i = 0; i < 200; i++) {
    try {
      if ((await fetch(`${BASE}/api/info`)).ok) return;
    } catch {
      // not up yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error('wrangler dev did not start');
});

afterAll(() => {
  if (server.pid) process.kill(-server.pid);
});

async function connect(path: string) {
  const ws = new WebSocket(`ws://127.0.0.1:${PORT}${path}`);
  const inbox: ServerMessage[] = [];
  let wake = () => {};
  ws.onmessage = (e) => {
    inbox.push(JSON.parse(String(e.data)) as ServerMessage);
    wake();
  };
  const closed = new Promise<number>((resolve) => (ws.onclose = (e) => resolve(e.code)));
  await new Promise<void>((resolve, reject) => {
    ws.onopen = () => resolve();
    ws.onerror = () => reject(new Error('socket error'));
  });
  /** The first message (taken from the inbox) that matches, waiting up to `ms`. */
  async function next<T extends ServerMessage['type']>(type: T, where: (m: Extract<ServerMessage, { type: T }>) => boolean = () => true, ms = 5000): Promise<Extract<ServerMessage, { type: T }>> {
    const deadline = Date.now() + ms;
    for (;;) {
      const i = inbox.findIndex((m) => m.type === type && where(m as Extract<ServerMessage, { type: T }>));
      if (i >= 0) return inbox.splice(i, 1)[0] as Extract<ServerMessage, { type: T }>;
      if (Date.now() > deadline) throw new Error(`no ${type}; got ${JSON.stringify(inbox)}`);
      await new Promise<void>((r) => {
        wake = r;
        setTimeout(r, 100);
      });
    }
  }
  return { send: (m: unknown) => ws.send(JSON.stringify(m)), raw: (s: string) => ws.send(s), next, closed, close: () => ws.close() };
}

const createRoom = async () => {
  const res = await fetch(`${BASE}/api/rooms`, { method: 'POST' });
  expect(res.status).toBe(201);
  return ((await res.json()) as { code: string }).code;
};

describe('the hosted server', () => {
  it('says online play works here', async () => {
    expect(await (await fetch(`${BASE}/api/info`)).json()).toEqual({ addresses: [], hosted: true });
  });

  it('lets the Android app, and no other site, read its answers', async () => {
    const from = async (origin: string) => (await fetch(`${BASE}/api/info`, { headers: { origin } })).headers.get('access-control-allow-origin');
    expect(await from('https://localhost')).toBe('https://localhost');
    expect(await from('https://example.com')).toBeNull();
  });

  it('creates a room that the join screen can find, and not one it made up', async () => {
    const code = await createRoom();
    expect(code).toMatch(/^[A-Z2-9]{4}$/);
    expect(await (await fetch(`${BASE}/api/rooms/${code}`)).json()).toEqual({ code, phase: 'lobby' });
    expect((await fetch(`${BASE}/api/rooms/ZZZZ`)).status).toBe(404);
    expect((await fetch(`${BASE}/api/nope`)).status).toBe(404);
  });

  it('plays a room: join, seat bots, start, and come back to the seat by token', async () => {
    const code = await createRoom();
    const a = await connect(`/ws?room=${code}`);
    a.raw('{"type":"ping"}');
    await a.next('pong');
    a.send({ type: 'hello', version: 1, room: code, name: 'Asha', lastSeq: 0 });
    const welcome = await a.next('welcome');
    expect(welcome.seat).toBe(0);
    a.send({ type: 'setBot', seat: 1, level: 'easy' });
    a.send({ type: 'setBot', seat: 2, level: 'easy' });
    await a.next('room', (m) => m.room.seats.every((s) => s.kind !== 'empty'));
    a.send({ type: 'start' });
    await a.next('started');
    expect(await (await fetch(`${BASE}/api/rooms/${code}`)).json()).toEqual({ code, phase: 'playing' });
    a.close();
    await a.closed;

    // Back by token: the same seat, and the game is still there.
    const b = await connect(`/ws?room=${code}`);
    b.send({ type: 'hello', version: 1, room: code, token: welcome.token, lastSeq: 0 });
    const again = await b.next('welcome');
    expect(again.seat).toBe(0);
    expect(again.room.phase).toBe('playing');
    b.close();
  });

  it('answers on the socket for a room that does not exist, or an old page with no room in the address', async () => {
    const a = await connect('/ws?room=QQQQ');
    a.send({ type: 'hello', version: 1, room: 'QQQQ', name: 'Asha', lastSeq: 0 });
    expect((await a.next('error')).code).toBe('no-room');
    a.close();
    const old = await connect('/ws');
    old.send({ type: 'hello', version: 1, room: 'QQQQ', name: 'Asha', lastSeq: 0 });
    expect((await old.next('error')).code).toBe('version');
    old.close();
  });

  // Last: it uses up this address's allowance.
  it('limits how many rooms one address can create', async () => {
    const statuses: number[] = [];
    for (let i = 0; i < 8; i++) statuses.push((await fetch(`${BASE}/api/rooms`, { method: 'POST' })).status);
    expect(statuses).toContain(429);
  });
});
