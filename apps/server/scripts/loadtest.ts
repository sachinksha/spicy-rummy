// Load test (8d): many rooms at once on one server process, over real sockets, with moves
// written to disk as in real use. In each room one client plays its seat over the protocol
// (its moves chosen by the medium bot) and two server bots play the others.
//
//   npm run loadtest -w @spicy-rummy/server -- [rooms=100] [deals=3] [botDelayMs=100] [serverBots=medium]
//
// Reports how long each move took from send to ack (what a person feels), how long the event
// loop was blocked (what everyone else feels while one bot thinks), and memory.

import { mkdtempSync, rmSync } from 'node:fs';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { monitorEventLoopDelay, performance } from 'node:perf_hooks';
import WebSocket from 'ws';
import { mediumBot, type BotLevel } from '@spicy-rummy/bots';
import type { DealCount, GameAction, PlayerView } from '@spicy-rummy/engine';
import { PROTOCOL_VERSION, type ServerMessage } from '@spicy-rummy/protocol';
import { RoomRegistry } from '../src/rooms.ts';
import { createGameServer } from '../src/server.ts';
import { FileRoomStore } from '../src/store.ts';

const args = process.argv.slice(2);
const [rooms = 100, deals = 3, botDelayMs = 100] = args.slice(0, 3).map(Number);
const level = (args[3] ?? 'medium') as BotLevel;
const dataDir = mkdtempSync(join(tmpdir(), 'rummy-load-'));
const registry = new RoomRegistry({ store: new FileRoomStore(dataDir), botDelayMs, undoWindowMs: botDelayMs });
const server = createGameServer({ registry, roomLimit: { capacity: rooms, perSecond: 1 } });
await new Promise<void>((resolve) => server.http.listen(0, '127.0.0.1', resolve));
const { port } = server.http.address() as AddressInfo;
const base = `http://127.0.0.1:${port}`;

const RESOLUTION_MS = 10;
const loop = monitorEventLoopDelay({ resolution: RESOLUTION_MS });
loop.enable();
const latencies: number[] = [];
let peakRss = 0;
const rss = setInterval(() => (peakRss = Math.max(peakRss, process.memoryUsage().rss)), 200);

/** One table: create, seat two bots, start, play our seat to the end of the game. */
async function playRoom(): Promise<{ moves: number; rejects: number }> {
  const { code } = (await (await fetch(`${base}/api/rooms`, { method: 'POST' })).json()) as { code: string };
  const socket = new WebSocket(`ws://127.0.0.1:${port}/ws`);
  await new Promise((resolve) => socket.once('open', resolve));
  const send = (m: object) => socket.send(JSON.stringify(m));

  let view: PlayerView | null = null;
  let seq = 0;
  let moves = 0;
  let rejects = 0;
  const pending = new Map<number, number>(); // clientSeq → sent at
  let resolveDone!: () => void;
  const done = new Promise<void>((r) => (resolveDone = r));

  const think = () => {
    if (!view || pending.size > 0) return;
    if (view.status === 'finished') return resolveDone();
    const action: GameAction | null = view.status === 'between-deals' ? { type: 'nextDeal' } : mediumBot.choose(view);
    if (!action) return;
    seq += 1;
    pending.set(seq, performance.now());
    send({ type: 'act', clientSeq: seq, action });
  };

  socket.on('message', (data) => {
    const m = JSON.parse(data.toString()) as ServerMessage;
    if (m.type === 'welcome') {
      send({ type: 'configure', setup: { players: 3, deals: deals as DealCount, rules: m.room.setup.rules } });
      send({ type: 'setBot', seat: 1, level });
      send({ type: 'setBot', seat: 2, level });
      send({ type: 'start' });
    } else if (m.type === 'started' || m.type === 'update') {
      view = m.view;
      think();
    } else if (m.type === 'ack' || m.type === 'reject') {
      const sent = pending.get(m.clientSeq);
      pending.delete(m.clientSeq);
      if (sent !== undefined) latencies.push(performance.now() - sent);
      if (m.type === 'ack') moves++;
      else rejects++;
      think();
    } else if (m.type === 'error') {
      console.error(code, m.code, m.message);
    }
  });
  send({ type: 'hello', version: PROTOCOL_VERSION, room: code, lastSeq: 0, name: 'Load' });
  await done;
  socket.close();
  return { moves, rejects };
}

const started = performance.now();
const results = await Promise.all(Array.from({ length: rooms }, () => playRoom()));
const seconds = (performance.now() - started) / 1000;
clearInterval(rss);
loop.disable();

const sorted = latencies.toSorted((a, b) => a - b);
const pct = (p: number) => sorted[Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length))]!.toFixed(1);
// The histogram includes its own sampling interval; take it off to get time actually blocked.
const ms = (ns: number) => Math.max(0, ns / 1e6 - RESOLUTION_MS).toFixed(1);
const total = results.reduce((n, r) => n + r.moves, 0);
console.log(`${rooms} rooms × ${deals} deal(s), ${level} server bots wait ${botDelayMs} ms: all games finished in ${seconds.toFixed(1)} s`);
console.log(`client moves: ${total} acked, ${results.reduce((n, r) => n + r.rejects, 0)} rejected (all moves incl. bots: ~${Math.round(total * 3)})`);
console.log(`send → ack: p50 ${pct(50)} ms, p95 ${pct(95)} ms, p99 ${pct(99)} ms, max ${pct(100)} ms`);
console.log(`event loop blocked: p50 ${ms(loop.percentile(50))} ms, p99 ${ms(loop.percentile(99))} ms, max ${ms(loop.max)} ms`);
console.log(`peak memory (RSS): ${(peakRss / 1024 / 1024).toFixed(0)} MB`);

await server.close();
rmSync(dataDir, { recursive: true, force: true });
