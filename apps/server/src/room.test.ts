import { BOT_NAMES } from '@spicy-rummy/bots';
import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES, type GameAction } from '@spicy-rummy/engine';
import { mediumBot } from '@spicy-rummy/bots';
import { PROTOCOL_VERSION, type ClientMessage, type ServerMessage } from '@spicy-rummy/protocol';
import { Room, resizeSeats, type Connection, type RoomDeps } from './room.ts';
import { MemoryRoomStore } from './store.ts';
import { RoomRegistry } from './rooms.ts';

type Hello = Extract<ClientMessage, { type: 'hello' }>;
const hello = (extra: Partial<Hello>): Hello => ({ type: 'hello', version: PROTOCOL_VERSION, room: 'TEST', lastSeq: 0, ...extra });

class FakeConn implements Connection {
  got: ServerMessage[] = [];
  closed = false;
  /** The seat it was last told it moved to. */
  seat: number | null = null;
  moved(seat: number) {
    this.seat = seat;
  }
  send(m: ServerMessage) {
    this.got.push(structuredClone(m));
  }
  close() {
    this.closed = true;
  }
  last<T extends ServerMessage['type']>(type: T) {
    return this.got.filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type).at(-1);
  }
}

function makeRoom(players = 3) {
  const store = new MemoryRoomStore();
  const timers: (() => void)[] = [];
  let tokens = 0;
  const deps: RoomDeps = {
    store,
    now: () => 1_000,
    newSeed: () => 'seed-1',
    newToken: () => `token-${++tokens}`,
    schedule: (fn) => timers.push(fn),
    cancel: () => {},
    botDelayMs: 0,
    undoWindowMs: 0,
  };
  const room = Room.create('TEST', deps, { players, deals: 3, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds: false } });
  /** Runs bot moves until no bot has anything to do. */
  const runBots = () => {
    for (let i = 0; i < 10_000 && timers.length > 0; i++) timers.shift()!();
  };
  return { room, store, deps, runBots };
}

/** Host + one friend + one hard bot, game started. */
function startedRoom() {
  const t = makeRoom(3);
  const host = new FakeConn();
  const friend = new FakeConn();
  t.room.hello(host, hello({ name: 'Asha' }));
  t.room.hello(friend, hello({ name: 'Ravi' }));
  t.room.handle(0, { type: 'setBot', seat: 2, level: 'hard' });
  t.room.handle(0, { type: 'start' });
  return { ...t, host, friend };
}

describe('Room lobby', () => {
  it('seats people in order, makes the first one host, and hands out tokens', () => {
    const { room } = makeRoom();
    const a = new FakeConn();
    const b = new FakeConn();
    expect(room.hello(a, hello({ name: 'Asha' }))).toBe(0);
    expect(room.hello(b, hello({ name: 'Ravi' }))).toBe(1);
    expect(a.last('welcome')).toMatchObject({ seat: 0, token: 'token-1', view: null });
    expect(b.last('welcome')).toMatchObject({ seat: 1, token: 'token-2' });
    expect(room.info().seats.map((s) => [s.name, s.host, s.connected])).toEqual([['Asha', true, true], ['Ravi', false, true], [null, false, false]]);
    expect(a.last('room')?.room.seats[1]?.name).toBe('Ravi'); // the host saw Ravi arrive
  });

  it('stores only a hash of each token', () => {
    const { room, store } = makeRoom();
    room.hello(new FakeConn(), hello({ name: 'Asha' }));
    expect(JSON.stringify(store.metas.get('TEST'))).not.toContain('token-1');
  });

  it('only lets the host configure, seat bots and start', () => {
    const { room } = makeRoom();
    const host = new FakeConn();
    const friend = new FakeConn();
    room.hello(host, hello({ name: 'Asha' }));
    room.hello(friend, hello({ name: 'Ravi' }));
    room.handle(1, { type: 'setBot', seat: 2, level: 'easy' });
    room.handle(1, { type: 'start' });
    expect(friend.got.filter((m) => m.type === 'error').map((m) => m.type === 'error' && m.code)).toEqual(['not-host', 'not-host']);
  });

  it('names seated bots after spices from their level, never twice at one table', () => {
    const { room } = makeRoom(4);
    room.hello(new FakeConn(), hello({ name: 'Asha' }));
    room.handle(0, { type: 'setBot', seat: 1, level: 'easy' });
    room.handle(0, { type: 'setBot', seat: 2, level: 'easy' });
    room.handle(0, { type: 'setBot', seat: 3, level: 'hard' });
    const names = room.info().seats.slice(1).map((s) => s.name!);
    expect(BOT_NAMES.easy).toContain(names[0]);
    expect(BOT_NAMES.easy).toContain(names[1]);
    expect(BOT_NAMES.hard).toContain(names[2]);
    expect(new Set(names).size).toBe(3);
  });

  it('refuses to start with an empty seat and to seat a bot over a person', () => {
    const { room } = makeRoom();
    const host = new FakeConn();
    room.hello(host, hello({ name: 'Asha' }));
    room.handle(0, { type: 'start' });
    room.handle(0, { type: 'setBot', seat: 0, level: 'easy' });
    expect(host.got.filter((m) => m.type === 'error')).toHaveLength(2);
    expect(room.meta.phase).toBe('lobby');
  });

  it('lets the host remove someone: a bot takes the seat, which only the host can open again', () => {
    const { room, store, deps } = makeRoom();
    const host = new FakeConn();
    const ravi = new FakeConn();
    room.hello(host, hello({ name: 'Asha' }));
    room.hello(ravi, hello({ name: 'Ravi' }));
    room.handle(1, { type: 'remove', seat: 0 });
    expect(ravi.last('error')?.code).toBe('not-host');
    room.handle(0, { type: 'remove', seat: 0 });
    expect(host.last('error')?.code).toBe('bad-request');

    room.handle(0, { type: 'remove', seat: 1 });
    expect(ravi.last('error')).toMatchObject({ code: 'bad-token', removed: true });
    expect(ravi.closed).toBe(true);
    const seat = host.last('room')!.room.seats[1]!;
    expect(seat).toMatchObject({ kind: 'bot', bot: 'medium' });
    expect(seat.name).not.toBe('Ravi');

    // Their token is refused, with the reason, also after a restart.
    const back = new FakeConn();
    expect(new Room(store.loadAll()[0]!.meta, [], deps).hello(back, hello({ token: 'token-2' }))).toBeNull();
    expect(back.last('error')).toMatchObject({ code: 'bad-token', removed: true });

    room.handle(0, { type: 'setBot', seat: 1, level: null });
    expect(room.hello(new FakeConn(), hello({ name: 'Meena' }))).toBe(1);
  });

  it('refuses newcomers once every seat is taken or the game has started', () => {
    const { room, friend } = { ...startedRoom() };
    const late = new FakeConn();
    expect(room.hello(late, hello({ name: 'Meera' }))).toBeNull();
    expect(late.last('error')?.code).toBe('room-full');
    expect(friend.closed).toBe(false);
  });

  it('removes bots and empty seats from the end when shrinking, never people', () => {
    const human = { name: 'A', kind: 'human' as const, bot: null, tokenHash: 'h', host: false };
    const bot = { name: 'Bot', kind: 'bot' as const, bot: 'easy' as const, tokenHash: null, host: false };
    const empty = { name: null, kind: 'empty' as const, bot: null, tokenHash: null, host: false };
    const r = resizeSeats([human, bot, human, empty], 2)!;
    expect(r.seats.map((s) => s.kind)).toEqual(['human', 'human']);
    expect([...r.moved]).toEqual([[2, 1]]);
    expect(resizeSeats([human, human, human], 2)).toBeNull();
    expect(resizeSeats([human], 3)!.seats.map((s) => s.kind)).toEqual(['human', 'empty', 'empty']);
  });

  it('tells a person their new seat when shrinking moves them', () => {
    const { room } = makeRoom(4);
    const host = new FakeConn();
    const friend = new FakeConn();
    room.hello(host, hello({ name: 'Asha' }));
    room.handle(0, { type: 'setBot', seat: 1, level: 'easy' });
    room.hello(friend, hello({ name: 'Ravi' })); // seat 2
    room.handle(0, { type: 'configure', setup: { players: 2, deals: 3, rules: DEFAULT_HOUSE_RULES } });
    expect(friend.last('room')).toMatchObject({ seat: 1 });
    expect(room.info().seats.map((s) => s.name)).toEqual(['Asha', 'Ravi']);
  });
});

describe('Room rejoin by name (lobby)', () => {
  it('gives a returning person their own seat back instead of a second one, keeping host', () => {
    const { room } = makeRoom();
    const first = new FakeConn();
    room.hello(first, hello({ name: 'Asha' }));
    room.disconnect(0, first);
    const again = new FakeConn(); // another browser: no token
    expect(room.hello(again, hello({ name: ' asha ' }))).toBe(0);
    expect(room.info().seats.filter((s) => s.kind === 'human')).toHaveLength(1);
    expect(room.info().seats[0]).toMatchObject({ host: true, connected: true });
    // The old link no longer opens the seat.
    const old = new FakeConn();
    expect(room.hello(old, hello({ token: 'token-1' }))).toBeNull();
  });

  it('refuses a name that someone connected is already using', () => {
    const { room } = makeRoom();
    room.hello(new FakeConn(), hello({ name: 'Asha' }));
    const twin = new FakeConn();
    expect(room.hello(twin, hello({ name: 'ASHA' }))).toBeNull();
    expect(twin.last('error')).toMatchObject({ code: 'name-taken' });
  });
});

describe('RoomRegistry cleanup', () => {
  const HOUR = 3_600_000;
  function registry() {
    let now = 0;
    const store = new MemoryRoomStore();
    const reg = new RoomRegistry({ store, now: () => now, schedule: () => 0, cancel: () => {} });
    return { reg, store, at: (t: number) => (now = t) };
  }

  it('removes empty lobbies after a day and keeps rooms with someone in them', () => {
    const { reg, store, at } = registry();
    const quiet = reg.create();
    const busy = reg.create();
    busy.hello(new FakeConn(), { type: 'hello', version: PROTOCOL_VERSION, room: busy.code, lastSeq: 0, name: 'Asha' });
    at(23 * HOUR);
    expect(reg.sweep()).toEqual([]);
    at(25 * HOUR);
    expect(reg.sweep()).toEqual([quiet.code]);
    expect(reg.get(quiet.code)).toBeUndefined();
    expect(store.metas.has(quiet.code)).toBe(false);
    expect(reg.get(busy.code)).toBe(busy);
  });

  it('keeps a game left halfway for a week, counted from when the last person left', () => {
    const { reg, at } = registry();
    const room = reg.create();
    const conn = new FakeConn();
    room.hello(conn, { type: 'hello', version: PROTOCOL_VERSION, room: room.code, lastSeq: 0, name: 'Asha' });
    room.handle(0, { type: 'setBot', seat: 1, level: 'easy' });
    room.handle(0, { type: 'setBot', seat: 2, level: 'easy' });
    room.handle(0, { type: 'start' });
    at(10 * HOUR);
    room.disconnect(0, conn);
    at(10 * HOUR + 6 * 24 * HOUR);
    expect(reg.sweep()).toEqual([]);
    at(10 * HOUR + 7 * 24 * HOUR);
    expect(reg.sweep()).toEqual([room.code]);
  });
});

describe('Room game', () => {
  it('sends each person only their own view; the seed never leaves the server', () => {
    const { host, friend } = startedRoom();
    const a = host.last('started')!.view;
    const b = friend.last('started')!.view;
    expect(a.seat).toBe(0);
    expect(b.seat).toBe(1);
    expect(a.seats[1]!.revealedHand).toBeNull();
    for (const conn of [host, friend]) expect(JSON.stringify(conn.got)).not.toContain('seed-1');
  });

  it('rejects moves for another seat and illegal moves, with the rule', () => {
    const { room, friend, host } = startedRoom();
    const turn = host.last('started')!.view.turn;
    const other = turn === 0 ? 1 : 0;
    const conn = other === 0 ? host : friend;
    room.handle(other, { type: 'act', clientSeq: 1, action: { type: 'draw', player: turn, from: 'stock' } });
    expect(conn.last('reject')?.error.message).toMatch(/not your seat/);
    room.handle(other, { type: 'act', clientSeq: 2, action: { type: 'draw', player: other, from: 'stock' } });
    expect(conn.last('reject')?.error.rule).toMatch(/^R/);
  });

  it('applies a move once even when it is sent twice, and answers the same both times', () => {
    const { room, host, friend } = startedRoom();
    const view = host.last('started')!.view;
    const seat = view.turn;
    const conn = seat === 0 ? host : friend;
    const draw: GameAction = { type: 'draw', player: seat, from: 'stock' };
    room.handle(seat, { type: 'act', clientSeq: 7, action: draw });
    room.handle(seat, { type: 'act', clientSeq: 7, action: draw });
    const acks = conn.got.filter((m) => m.type === 'ack');
    expect(acks).toEqual([{ type: 'ack', clientSeq: 7, seq: 1 }, { type: 'ack', clientSeq: 7, seq: 1 }]);
    expect(conn.got.filter((m) => m.type === 'update')).toHaveLength(1);
    room.handle(seat, { type: 'act', clientSeq: 3, action: draw });
    expect(conn.last('reject')?.error.message).toMatch(/already handled/);
  });

  it('writes log lines per reader: "You" for yourself, names for others', () => {
    const { room, host, friend } = startedRoom();
    const seat = host.last('started')!.view.turn;
    room.handle(seat, { type: 'act', clientSeq: 1, action: { type: 'draw', player: seat, from: 'stock' } });
    const mover = seat === 0 ? host : friend;
    const watcher = seat === 0 ? friend : host;
    expect(mover.last('update')!.entry.text).toBe('You drew from the stock');
    expect(watcher.last('update')!.entry.text).toBe(`${seat === 0 ? 'Asha' : 'Ravi'} drew from the stock`);
  });

  it('catches a returning player up from the last log entry they saw', () => {
    const { room, host, friend, runBots } = startedRoom();
    playSome(room, [host, friend], runBots, 12);
    const total = host.last('update')!.entry.seq;
    room.disconnect(1, friend);
    expect(host.last('room')!.room.seats[1]!.connected).toBe(false);
    const back = new FakeConn();
    expect(room.hello(back, hello({ token: 'token-2', lastSeq: 5 }))).toBe(1);
    const welcome = back.last('welcome')!;
    expect(welcome.log.map((e) => e.seq)).toEqual(Array.from({ length: total - 5 }, (_, i) => i + 6));
    expect(welcome.view?.seat).toBe(1);
    expect(welcome.lastClientSeq).toBeGreaterThan(0);
  });

  it('closes the older connection when a seat connects again', () => {
    const { room, friend } = startedRoom();
    const second = new FakeConn();
    room.hello(second, hello({ token: 'token-2', lastSeq: 0 }));
    expect(friend.closed).toBe(true);
    room.disconnect(1, friend); // the old socket's close event must not mark the seat offline
    expect(room.info().seats[1]!.connected).toBe(true);
  });

  it('rejects an unknown token', () => {
    const { room } = startedRoom();
    const conn = new FakeConn();
    expect(room.hello(conn, hello({ token: 'nope' }))).toBeNull();
    expect(conn.last('error')?.code).toBe('bad-token');
  });

  it('lets the host hand a seat to a bot and back', () => {
    const { room, host, friend, runBots } = startedRoom();
    room.handle(0, { type: 'handToBot', seat: 1, level: 'easy' });
    expect(host.last('room')!.room.seats[1]).toMatchObject({ name: 'Ravi', bot: 'easy' });
    // Asha plays; Ravi's seat is now played by the bot.
    playSome(room, [host], runBots, 8);
    expect(friend.got.filter((m) => m.type === 'update').length).toBeGreaterThan(0);
    room.handle(1, { type: 'act', clientSeq: 99, action: { type: 'drop', player: 1 } });
    expect(friend.last('reject')?.error.message).toMatch(/bot is playing/);
    room.handle(0, { type: 'handToBot', seat: 1, level: null });
    expect(room.info().seats[1]!.bot).toBeNull();
  });

  it('gives a seat back from its bot when that player comes back after being away', () => {
    const { room, host, friend, runBots } = startedRoom();
    room.disconnect(1, friend);
    room.handle(0, { type: 'handToBot', seat: 1, level: 'easy' });
    playSome(room, [host], runBots, 4);
    const back = new FakeConn();
    expect(room.hello(back, hello({ token: 'token-2', lastSeq: 0 }))).toBe(1);
    expect(room.info().seats[1]).toMatchObject({ name: 'Ravi', bot: null, connected: true });
    expect(host.last('room')!.room.seats[1]!.bot).toBeNull();
  });

  it('lets another player keep the game going when the host leaves on their turn', () => {
    const { room, host, friend } = startedRoom();
    // While the host is here, only the host decides.
    room.handle(1, { type: 'handToBot', seat: 0, level: 'medium' });
    expect(friend.last('error')?.code).toBe('not-host');
    expect(room.info().seats[0]!.bot).toBeNull();

    room.handle(0, { type: 'leave' });
    room.disconnect(0, host);
    expect(friend.last('room')!.room.seats[0]).toMatchObject({ connected: false, left: true });
    room.handle(1, { type: 'handToBot', seat: 0, level: 'medium' });
    expect(room.info().seats[0]).toMatchObject({ name: 'Asha', bot: 'medium', host: true });

    // The host comes back to their own seat, as host again.
    const back = new FakeConn();
    room.hello(back, hello({ token: 'token-1', lastSeq: 0 }));
    expect(room.info().seats[0]).toMatchObject({ bot: null, connected: true, left: false, host: true });
    friend.got = [];
    room.disconnect(0, back);
    room.hello(new FakeConn(), hello({ token: 'token-1', lastSeq: 0 }));
    room.handle(1, { type: 'handToBot', seat: 0, level: 'medium' });
    expect(friend.last('error')?.code).toBe('not-host');
  });

  it('never lets a stand-in take over someone who is here, or take a seat back from a bot', () => {
    const t = makeRoom(3);
    const conns = ['Asha', 'Ravi', 'Meena'].map((name) => {
      const conn = new FakeConn();
      t.room.hello(conn, hello({ name }));
      return conn;
    });
    t.room.handle(0, { type: 'start' });
    t.room.disconnect(0, conns[0]!);
    t.room.handle(1, { type: 'handToBot', seat: 2, level: 'easy' });
    expect(t.room.info().seats[2]!.bot).toBeNull();
    t.room.handle(1, { type: 'handToBot', seat: 0, level: 'easy' });
    t.room.handle(1, { type: 'handToBot', seat: 0, level: null });
    expect(t.room.info().seats[0]!.bot).toBe('easy');
  });

  it('tells leaving apart from a dropped connection, also after a restart', () => {
    const { room, store, deps, host, friend } = startedRoom();
    room.disconnect(1, friend);
    expect(host.last('room')!.room.seats[1]).toMatchObject({ connected: false, left: false });
    const again = new FakeConn();
    room.hello(again, hello({ token: 'token-2', lastSeq: 0 }));
    room.handle(1, { type: 'leave' });
    room.disconnect(1, again);
    room.close();
    const { meta, moves } = store.loadAll()[0]!;
    expect(new Room(meta, moves, deps).info().seats[1]).toMatchObject({ connected: false, left: true });
  });

  it('removes a player for good: a bot has the seat, and neither the token nor the name gets it back', () => {
    const { room, store, deps, host, friend, runBots } = startedRoom();
    room.handle(0, { type: 'remove', seat: 1 });
    expect(friend.last('error')).toMatchObject({ code: 'bad-token', removed: true });
    expect(friend.closed).toBe(true);
    expect(host.last('room')!.room.seats[1]).toMatchObject({ name: 'Ravi', kind: 'bot', bot: 'medium', connected: true, removed: true });

    // A last message still on its way does nothing.
    friend.got = [];
    room.handle(1, { type: 'leave' });
    room.handle(1, { type: 'act', clientSeq: 1, action: { type: 'drop', player: 1 } });
    room.disconnect(1, friend);
    expect(room.info().seats[1]).toMatchObject({ connected: true, left: false });

    // The game goes on without waiting for them, and the host can't hand the seat back.
    playSome(room, [host], runBots, 8);
    expect(host.got.some((m) => m.type === 'update' && 'player' in m.entry.action && m.entry.action.player === 1)).toBe(true);
    expect(friend.got).toEqual([]);
    room.handle(0, { type: 'handToBot', seat: 1, level: null });
    expect(room.info().seats[1]!.kind).toBe('bot');

    room.close();
    const { meta, moves } = store.loadAll()[0]!;
    const restored = new Room(meta, moves, deps);
    const back = new FakeConn();
    expect(restored.hello(back, hello({ token: 'token-2' }))).toBeNull();
    expect(back.last('error')?.removed).toBe(true);
    expect(restored.hello(back, hello({ name: 'Ravi' }))).toBeNull();
    expect(back.last('error')?.code).toBe('room-full');
  });

  it('keeps the bot on a seat whose player never left', () => {
    const { room, friend } = startedRoom();
    room.handle(0, { type: 'handToBot', seat: 1, level: 'easy' });
    room.hello(new FakeConn(), hello({ token: 'token-2', lastSeq: 0 }));
    expect(friend.closed).toBe(true);
    expect(room.info().seats[1]!.bot).toBe('easy');
  });

  it('is rebuilt from its stored moves after a restart, with resends still recognised', () => {
    const { room, store, deps, host, friend, runBots } = startedRoom();
    playSome(room, [host, friend], runBots, 10);
    room.close();
    const { meta, moves } = store.loadAll()[0]!;
    const again = new Room(meta, moves, deps);
    const conn = new FakeConn();
    again.hello(conn, hello({ token: 'token-1', lastSeq: 0 }));
    const welcome = conn.last('welcome')!;
    expect(welcome.log.length).toBe(host.last('update')!.entry.seq);
    expect(welcome.view).toEqual(host.got.filter((m) => m.type === 'update').at(-1)!.view);
    // Asha's last move, resent after the restart, is answered from memory, not applied again.
    const lastOwn = moves.filter((m) => m.seat === 0).at(-1)!;
    again.handle(0, { type: 'act', clientSeq: lastOwn.clientSeq!, action: lastOwn.action });
    expect(conn.last('ack')?.clientSeq).toBe(lastOwn.clientSeq);
    expect(conn.got.filter((m) => m.type === 'update')).toHaveLength(0);
  });

  it('plays a whole game to the end: people (driven by a bot over the protocol) and a server bot', () => {
    const { room, host, friend, runBots } = startedRoom();
    playSome(room, [host, friend], runBots, 100_000);
    const final = host.got.filter((m) => m.type === 'update').at(-1)!.view;
    expect(final.status).toBe('finished');
    expect(final.winners?.length).toBeGreaterThan(0);
  });
});

/**
 * Plays up to `steps` moves: the people's moves are chosen by mediumBot from the views they
 * received (exactly what a browser would know), bots run on the server's timers.
 */
function playSome(room: Room, people: FakeConn[], runBots: () => void, steps: number) {
  const seq = new Map<number, number>();
  for (let i = 0; i < steps; i++) {
    runBots();
    let moved = false;
    for (const conn of people) {
      const latest = conn.got.filter((m) => m.type === 'update' || m.type === 'started' || m.type === 'welcome').at(-1);
      const view = latest && 'view' in latest ? latest.view : null;
      if (!view || view.status === 'finished') continue;
      const action: GameAction | null = view.status === 'between-deals' ? { type: 'nextDeal' } : mediumBot.choose(view);
      if (!action) continue;
      const clientSeq = (seq.get(view.seat) ?? 100) + 1;
      seq.set(view.seat, clientSeq);
      const before = conn.got.length;
      room.handle(view.seat, { type: 'act', clientSeq, action });
      if (conn.got.slice(before).some((m) => m.type === 'ack')) {
        moved = true;
        break;
      }
    }
    if (!moved && !people.some((c) => c.got.some((m) => m.type === 'update'))) runBots();
    const any = people[0]!.got.filter((m) => m.type === 'update').at(-1);
    if (any?.type === 'update' && any.view.status === 'finished') return;
  }
}
