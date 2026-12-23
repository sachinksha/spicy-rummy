import { DEFAULT_HOUSE_RULES, newGame, viewFor, type GameAction, type PlayerView } from '@spicy-rummy/engine';
import { CLOSE_REPLACED, HEARTBEAT_MS, SILENCE_MS, type ClientMessage, type LogEntry, type RoomInfo, type ServerMessage } from '@spicy-rummy/protocol';
import { describe, expect, it } from 'vitest';
import { RemoteGameService, WAKE_CHECK_MS, type SocketLike } from './RemoteGameService.ts';

const setup = { players: 3, deals: 3 as const, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds: false } };
const view: PlayerView = viewFor(newGame(setup, 'remote'), 1);
const room: RoomInfo = {
  code: 'K7QX',
  phase: 'playing',
  setup,
  seats: [
    { seat: 0, name: 'Asha', kind: 'human', bot: null, connected: true, host: true },
    { seat: 1, name: 'Ravi', kind: 'human', bot: null, connected: true, host: false },
    { seat: 2, name: 'Bot 3', kind: 'bot', bot: 'hard', connected: true, host: false },
  ],
};
const entry = (seq: number): LogEntry => ({ seq, at: 1000 + seq, action: { type: 'seeWildJoker', player: 0 }, text: `move ${seq}` });
const welcome = (log: LogEntry[] = []): ServerMessage => ({ type: 'welcome', seat: 1, token: 'tok-1', room, view, log, startedAt: 500, lastClientSeq: 0 });
const drop: GameAction = { type: 'drop', player: 1 };

class FakeSocket implements SocketLike {
  sent: ClientMessage[] = [];
  closed = false;
  onopen: (() => void) | null = null;
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onclose: ((event?: { code?: number }) => void) | null = null;
  send(data: string) {
    this.sent.push(JSON.parse(data) as ClientMessage);
  }
  close() {
    this.closed = true;
  }
  serverSays(message: ServerMessage) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }
  drop(code?: number) {
    this.onclose?.(code === undefined ? undefined : { code });
  }
}

function setupClient(options: { token?: string } = {}) {
  const sockets: FakeSocket[] = [];
  const timers: { fn: () => void; ms: number }[] = [];
  const tokens: string[] = [];
  const beats: ((() => void) | null)[] = [];
  const clock = { now: 0 };
  /** Moves the clock on by one heartbeat and runs the live heartbeat timers. */
  const beat = () => {
    clock.now += HEARTBEAT_MS;
    for (const fn of beats) fn?.();
  };
  const client = new RemoteGameService({
    url: 'ws://test',
    room: 'K7QX',
    name: 'Ravi',
    ...options,
    onToken: (t) => tokens.push(t),
    connect: () => {
      const s = new FakeSocket();
      sockets.push(s);
      return s;
    },
    schedule: (fn, ms) => timers.push({ fn, ms }),
    cancel: () => {},
    random: () => 0.5,
    every: (fn) => (beats.push(fn), beats.length - 1),
    stopEvery: (handle) => {
      beats[handle as number] = null;
    },
    now: () => clock.now,
  });
  client.start();
  const socket = () => sockets.at(-1)!;
  const runTimers = () => timers.splice(0).forEach((t) => t.fn());
  return { client, sockets, socket, timers, runTimers, tokens, beat, clock };
}

describe('RemoteGameService', () => {
  it('joins with a name, then keeps the token the server gives', () => {
    const { client, socket, tokens } = setupClient();
    socket().onopen?.();
    expect(socket().sent[0]).toEqual({ type: 'hello', version: 1, room: 'K7QX', name: 'Ravi', lastSeq: 0 });
    socket().serverSays(welcome());
    expect(tokens).toEqual(['tok-1']);
    expect(client.seat).toBe(1);
    expect(client.getStatus()).toBe('open');
    expect(client.getView()).toEqual(view); // a copy: it came over the wire as JSON
    expect(client.nameOf(0)).toBe('Asha');
    expect(client.nameOf(1)).toBe('You');
    expect(client.botLabel(2)).toBe('Hard');
  });

  it('rejoins with a token instead of a name', () => {
    const { socket } = setupClient({ token: 'tok-9' });
    socket().onopen?.();
    expect(socket().sent[0]).toMatchObject({ type: 'hello', token: 'tok-9' });
    expect(socket().sent[0]).not.toHaveProperty('name');
  });

  it('resolves a move on ack and reports a reject', async () => {
    const { client, socket } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome());
    const first = client.dispatch(drop);
    const second = client.dispatch(drop);
    expect(socket().sent.slice(1)).toEqual([
      { type: 'act', action: drop, clientSeq: 1 },
      { type: 'act', action: drop, clientSeq: 2 },
    ]);
    socket().serverSays({ type: 'ack', clientSeq: 1, seq: 1 });
    socket().serverSays({ type: 'reject', clientSeq: 2, error: { rule: 'R17', message: 'Already dropped' } });
    await expect(first).resolves.toEqual({ ok: true, value: undefined });
    await expect(second).resolves.toEqual({ ok: false, error: { rule: 'R17', message: 'Already dropped' } });
  });

  it('applies updates in order and ignores repeats', () => {
    const { client, socket } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome([entry(1)]));
    let changes = 0;
    client.subscribe(() => changes++);
    socket().serverSays({ type: 'update', entry: entry(2), view });
    socket().serverSays({ type: 'update', entry: entry(2), view });
    expect(client.getLog().map((e) => e.seq)).toEqual([1, 2]);
    expect(changes).toBe(1);
  });

  it('asks to catch up when an update skips a seq', () => {
    const { client, socket } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome([entry(1)]));
    socket().serverSays({ type: 'update', entry: entry(3), view });
    expect(client.getLog().map((e) => e.seq)).toEqual([1]);
    expect(socket().sent.at(-1)).toMatchObject({ type: 'hello', lastSeq: 1, token: 'tok-1' });
    socket().serverSays(welcome([entry(2), entry(3)]));
    expect(client.getLog().map((e) => e.seq)).toEqual([1, 2, 3]);
  });

  it('reconnects with growing pauses, catches up, and resends unanswered moves', async () => {
    const { client, sockets, socket, timers, runTimers } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome([entry(1)]));
    const move = client.dispatch(drop);

    socket().drop();
    expect(client.getStatus()).toBe('reconnecting');
    expect(timers.map((t) => t.ms)).toEqual([500]);
    runTimers();
    socket().drop(); // the first retry fails too
    expect(timers.map((t) => t.ms)).toEqual([1000]);
    runTimers();
    expect(sockets).toHaveLength(3);

    socket().onopen?.();
    expect(socket().sent[0]).toMatchObject({ type: 'hello', token: 'tok-1', lastSeq: 1 });
    socket().serverSays(welcome([entry(2)]));
    expect(socket().sent[1]).toEqual({ type: 'act', action: drop, clientSeq: 1 });
    expect(client.getLog().map((e) => e.seq)).toEqual([1, 2]);
    socket().serverSays({ type: 'ack', clientSeq: 1, seq: 3 });
    await expect(move).resolves.toMatchObject({ ok: true });
  });

  it('stands down when another tab takes the seat, until the player picks this tab again', () => {
    const { client, sockets, socket, timers } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome([entry(1)]));
    socket().drop(CLOSE_REPLACED);
    // No retry: reconnecting would take the seat back from the other tab, and so on forever.
    expect(client.getStatus()).toBe('replaced');
    expect(timers).toHaveLength(0);
    client.wake();
    expect(sockets).toHaveLength(1);

    client.playHere();
    expect(client.getStatus()).toBe('connecting');
    expect(sockets).toHaveLength(2);
    socket().onopen?.();
    expect(socket().sent[0]).toMatchObject({ type: 'hello', token: 'tok-1', lastSeq: 1 });
    socket().serverSays(welcome([entry(2)]));
    expect(client.getStatus()).toBe('open');
  });

  it('retries at once when the page wakes up, instead of waiting out the pause', () => {
    const { client, sockets, socket, timers } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome());
    socket().drop();
    expect(timers.map((t) => t.ms)).toEqual([500]);
    client.wake();
    expect(sockets).toHaveLength(2);
    client.wake(); // already trying: nothing more
    expect(sockets).toHaveLength(2);
  });

  it('pings the server, and drops a link that has gone silent to reconnect at once', () => {
    const { client, sockets, socket, beat } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome([entry(1)]));
    beat();
    expect(socket().sent.at(-1)).toEqual({ type: 'ping' });
    socket().serverSays({ type: 'pong' });
    // Long waits for other players are fine: the pongs keep coming.
    for (let i = 0; i < 10; i++) {
      beat();
      socket().serverSays({ type: 'pong' });
    }
    expect(client.getStatus()).toBe('open');
    // Then nothing at all, though the socket never closed (a phone that slept).
    const dead = socket();
    for (let t = 0; t <= SILENCE_MS; t += HEARTBEAT_MS) beat();
    expect(dead.closed).toBe(true);
    expect(sockets).toHaveLength(2);
    expect(client.getStatus()).toBe('reconnecting');
    socket().onopen?.();
    expect(socket().sent[0]).toMatchObject({ type: 'hello', token: 'tok-1', lastSeq: 1 });
    // The dead socket's late close changes nothing.
    dead.drop();
    socket().serverSays(welcome());
    expect(client.getStatus()).toBe('open');
  });

  it('never calls silence dead on a server that does not answer pings', () => {
    const { client, sockets, socket, beat } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome());
    for (let t = 0; t <= SILENCE_MS * 3; t += HEARTBEAT_MS) beat();
    expect(sockets).toHaveLength(1);
    expect(client.getStatus()).toBe('open');
  });

  it('checks the link when the page wakes, and reconnects if nothing answers', () => {
    const { client, sockets, socket, timers, runTimers, beat, clock } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome());
    beat();
    socket().serverSays({ type: 'pong' });

    // Woken, and the server answers: nothing changes.
    client.wake();
    expect(socket().sent.at(-1)).toEqual({ type: 'ping' });
    clock.now += 100;
    socket().serverSays({ type: 'pong' });
    expect(timers.map((t) => t.ms)).toEqual([WAKE_CHECK_MS]);
    runTimers();
    expect(sockets).toHaveLength(1);

    // Woken, and silence: reconnect without waiting for the heartbeat.
    clock.now += 60_000;
    client.wake();
    runTimers();
    expect(sockets).toHaveLength(2);
    expect(client.getStatus()).toBe('reconnecting');
  });

  it('stops retrying when the room does not exist', () => {
    const { client, socket, timers } = setupClient();
    socket().onopen?.();
    socket().serverSays({ type: 'error', code: 'no-room', message: 'No room K7QX' });
    socket().drop();
    expect(client.getStatus()).toBe('failed');
    expect(client.getError()).toBe('No room K7QX');
    expect(timers).toHaveLength(0);
  });

  it('never hands out the game record online', () => {
    const { client } = setupClient();
    expect('recordText' in client).toBe(false);
  });
});

describe('RemoteGameService after a page reload', () => {
  it('numbers new moves after the last clientSeq the server saw', () => {
    const { client, socket } = setupClient({ token: 'tok-1' });
    socket().onopen?.();
    socket().serverSays({ type: 'welcome', seat: 1, token: 'tok-1', room, view, log: [], startedAt: 500, lastClientSeq: 41 });
    void client.dispatch(drop);
    expect(socket().sent.at(-1)).toEqual({ type: 'act', action: drop, clientSeq: 42 });
  });
});

describe('RemoteGameService start and stop', () => {
  it('closes on stop without retrying, and reconnects with its seat on start', () => {
    const { client, sockets, socket, timers } = setupClient();
    socket().onopen?.();
    socket().serverSays(welcome([entry(1)]));
    const first = socket();
    client.stop();
    expect(first.closed).toBe(true);
    first.drop();
    expect(timers).toHaveLength(0);
    client.start();
    expect(sockets).toHaveLength(2);
    socket().onopen?.();
    expect(socket().sent[0]).toMatchObject({ type: 'hello', token: 'tok-1', lastSeq: 1 });
  });

  it('tells the server when you leave on purpose, but only during a game', () => {
    const { client, sockets } = setupClient();
    client.start();
    const socket = sockets[0]!;
    socket.onopen?.();
    client.leave();
    expect(socket.sent.map((m) => m.type)).not.toContain('leave');
    socket.serverSays(welcome());
    client.leave();
    expect(socket.sent.at(-1)).toEqual({ type: 'leave' });
  });
});
