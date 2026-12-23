// One room: a lobby, then one game. The room is the only writer of its game state:
// every move, from a person or a bot, goes through `#apply`, one at a time, so there
// are no races between players. Architecture doc: "Milestone 8 plan", ADR 0004.
//
// The room knows nothing about sockets. It talks to a `Connection` per seat and writes
// to a `RoomStore`, so tests can drive it directly and the server stays thin.

import { createHash } from 'node:crypto';
import { BOTS, botNameFor, type BotLevel } from '@spicy-rummy/bots';
import { applyGameAction, newGame, pendingShows, redealAsker, viewFor, type GameAction, type GameSetup, type GameState, type Seat } from '@spicy-rummy/engine';
import { describeAction, type ClientMessage, type LogEntry, type RoomInfo, type SeatInfo, type ServerMessage } from '@spicy-rummy/protocol';

export type SeatState = {
  readonly name: string | null;
  readonly kind: 'human' | 'bot' | 'empty';
  /** A bot's level; for a person, set while a bot plays for them (host's "hand to bot"). */
  readonly bot: BotLevel | null;
  /** sha256 of the seat token. The token itself is only ever held by its player. */
  readonly tokenHash: string | null;
  readonly host: boolean;
  /** They left on purpose, and haven't come back. Missing means no (rooms stored before 1.9.0 don't have it). */
  readonly left?: boolean;
  /** Removed by the host during the game: a bot's seat now, under the player's name (scores and the log keep making sense). */
  readonly removed?: boolean;
};

/** Everything about a room except its moves; rewritten on each change. */
export type RoomMeta = {
  readonly version: 1;
  readonly code: string;
  readonly createdAt: number;
  readonly phase: 'lobby' | 'playing';
  readonly setup: GameSetup;
  readonly seats: readonly SeatState[];
  /** Made on the server when the game starts and never sent to a browser. */
  readonly seed: string | null;
  readonly startedAt: number | null;
  /** Token hashes of people the host removed, so they are told so if they come back. Missing in rooms stored before 1.11.0. */
  readonly removed?: readonly string[];
};

/** One accepted move, appended to the room's log on disk. */
export type StoredMove = { readonly at: number; readonly seat: Seat | null; readonly clientSeq: number | null; readonly action: GameAction };

export interface RoomStore {
  saveMeta(meta: RoomMeta): void;
  appendMove(code: string, move: StoredMove): void;
}

export interface Connection {
  send(message: ServerMessage): void;
  close(): void;
  /** This person's seat number changed (the lobby shrank): whoever holds the socket must use the new one from now on. */
  moved(seat: Seat): void;
}

export type RoomDeps = {
  readonly store: RoomStore;
  readonly now: () => number;
  readonly newSeed: () => string;
  readonly newToken: () => string;
  readonly schedule: (fn: () => void, ms: number) => unknown;
  readonly cancel: (handle: unknown) => void;
  readonly botDelayMs: number;
  /** P4: after a person discards, bots wait this long so the discard can be undone. */
  readonly undoWindowMs: number;
};

type Answer = Extract<ServerMessage, { type: 'ack' | 'reject' }>;
/** A log entry with its text for every seat ("You discarded…" for the mover, "Asha discarded…" for others). */
type Entry = StoredMove & { readonly seq: number; readonly texts: readonly string[] };

const hashToken = (token: string) => createHash('sha256').update(token).digest('hex');
const EMPTY: SeatState = { name: null, kind: 'empty', bot: null, tokenHash: null, host: false };
/** How many answers to remember per seat for resends. A client only resends its unanswered moves. */
const ANSWER_MEMORY = 64;
/** How many removed players to remember in a room, so removing people over and over can't grow it without end. */
const REMOVED_MEMORY = 20;

export class Room {
  #meta: RoomMeta;
  #game: GameState | null = null;
  #log: Entry[] = [];
  #conns = new Map<Seat, Connection>();
  #answers = new Map<Seat, Map<number, Answer>>();
  #lastClientSeq = new Map<Seat, number>();
  #timer: unknown = null;
  #closed = false;
  /** True while the constructor replays stored moves: nothing is stored or sent again. */
  #restoring = false;
  /** Last time anything happened here: a move, someone arriving or leaving. Drives cleanup. */
  #lastActive: number;
  readonly #deps: RoomDeps;

  constructor(stored: RoomMeta, moves: readonly StoredMove[], deps: RoomDeps) {
    const meta = stored;
    this.#meta = meta;
    this.#deps = deps;
    this.#lastActive = Math.max(meta.createdAt, meta.startedAt ?? 0, moves.at(-1)?.at ?? 0);
    if (meta.phase === 'playing') {
      // Rebuild after a restart by replaying the log through the engine (ADR 0003).
      this.#game = newGame(meta.setup, meta.seed!);
      this.#restoring = true;
      for (const move of moves) {
        const result = this.#apply(move);
        if (!result.ok) throw new Error(`Room ${meta.code}: stored move ${this.#log.length + 1} does not replay: ${result.error.message}`);
      }
      this.#restoring = false;
      this.#scheduleBots();
    }
  }

  static create(code: string, deps: RoomDeps, setup: GameSetup): Room {
    const meta: RoomMeta = { version: 1, code, createdAt: deps.now(), phase: 'lobby', setup, seats: Array.from({ length: setup.players }, () => EMPTY), seed: null, startedAt: null };
    deps.store.saveMeta(meta);
    return new Room(meta, [], deps);
  }

  get code(): string {
    return this.#meta.code;
  }

  get meta(): RoomMeta {
    return this.#meta;
  }

  // ---- connections ----

  /** A browser said hello: join a free seat by name, or come back to a seat by token. Returns the seat, or null if refused. */
  hello(conn: Connection, message: Extract<ClientMessage, { type: 'hello' }>): Seat | null {
    let seat: Seat;
    let token = message.token;
    if (token !== undefined) {
      const hash = hashToken(token);
      if (this.#meta.removed?.includes(hash)) return this.#tellRemoved(conn);
      const found = this.#meta.seats.findIndex((s) => s.tokenHash === hash);
      if (found < 0) return this.#refuse(conn, 'bad-token', 'That seat link is not valid for this room.');
      seat = found;
      // Back after being away, to a seat the host handed to a bot meanwhile: the seat is theirs
      // again, with the cards where the bot left them. Someone still connected keeps the bot
      // until the host gives the seat back (the host may have handed it over for being slow).
      const held = this.#meta.seats[seat]!;
      const back = this.#away(seat) && this.#meta.phase === 'playing';
      if (held.left || (held.bot !== null && back)) this.#setSeat(seat, { ...held, bot: back ? null : held.bot, left: false });
    } else {
      if (!message.name) return this.#refuse(conn, 'bad-request', 'Give a name to join.');
      if (this.#meta.phase !== 'lobby') return this.#refuse(conn, 'room-full', 'This game has already started.');
      // The same name again (another browser, cleared storage) takes back that person's seat
      // instead of a second one, if they're not here. Only in the lobby, where a seat holds no cards.
      const name = message.name.trim();
      const same = this.#meta.seats.findIndex((s) => s.kind === 'human' && s.name?.toLowerCase() === name.toLowerCase());
      if (same >= 0 && this.#conns.has(same)) return this.#refuse(conn, 'name-taken', `Someone called ${this.#meta.seats[same]!.name} is already here. Pick another name.`);
      const free = same >= 0 ? same : this.#meta.seats.findIndex((s) => s.kind === 'empty');
      if (free < 0) return this.#refuse(conn, 'room-full', 'Every seat is taken.');
      seat = free;
      token = this.#deps.newToken();
      const host = same >= 0 ? this.#meta.seats[same]!.host : !this.#meta.seats.some((s) => s.host);
      this.#setSeat(seat, { name, kind: 'human', bot: null, tokenHash: hashToken(token), host });
    }
    this.#lastActive = this.#deps.now();

    // One live connection per seat: a newer tab or a reconnect replaces the old one.
    const old = this.#conns.get(seat);
    if (old && old !== conn) old.close();
    this.#conns.set(seat, conn);

    conn.send({
      type: 'welcome',
      seat,
      token,
      room: this.info(),
      view: this.#game ? viewFor(this.#game, seat) : null,
      log: this.#log.filter((e) => e.seq > message.lastSeq).map((e) => this.#entryFor(e, seat)),
      startedAt: this.#meta.startedAt,
      lastClientSeq: this.#lastClientSeq.get(seat) ?? 0,
    });
    this.#broadcastRoom();
    return seat;
  }

  disconnect(seat: Seat, conn: Connection): void {
    if (this.#conns.get(seat) !== conn) return; // already replaced by a newer connection
    this.#conns.delete(seat);
    this.#lastActive = this.#deps.now();
    this.#broadcastRoom();
  }

  /**
   * Put back a connection that was already open when this room was rebuilt from storage (on
   * Cloudflare, a Durable Object that slept and woke up again). The player already has the room and
   * their view, so nothing is sent.
   */
  reattach(seat: Seat, conn: Connection): void {
    if (this.#meta.seats[seat]?.kind === 'human') this.#conns.set(seat, conn);
  }

  /** Everything but hello, from a seat that has already said hello. */
  handle(seat: Seat, message: Exclude<ClientMessage, { type: 'hello' | 'ping' }>): void {
    const conn = this.#conns.get(seat);
    const fail = (code: Extract<ServerMessage, { type: 'error' }>['code'], text: string) => conn?.send({ type: 'error', code, message: text });
    const isHost = this.#meta.seats[seat]?.host === true;
    // A last message from someone just removed, sent before their socket closed.
    if (this.#meta.seats[seat]?.kind !== 'human') return;

    switch (message.type) {
      case 'act':
        return this.#act(seat, message.action, message.clientSeq);

      case 'configure': {
        if (!isHost) return fail('not-host', 'Only the host can change the setup.');
        if (this.#meta.phase !== 'lobby') return fail('not-in-lobby', 'The game has started.');
        const seats = resizeSeats(this.#meta.seats, message.setup.players);
        if (!seats) return fail('bad-request', 'More people have joined than that many seats.');
        this.#remapConnections(seats.moved);
        this.#saveMeta({ ...this.#meta, setup: message.setup, seats: seats.seats });
        return this.#broadcastRoom();
      }

      case 'setBot': {
        if (!isHost) return fail('not-host', 'Only the host can seat bots.');
        if (this.#meta.phase !== 'lobby') return fail('not-in-lobby', 'The game has started.');
        const target = this.#meta.seats[message.seat];
        if (!target || target.kind === 'human') return fail('bad-request', 'That seat has a person in it.');
        // A spice name from the bot's level list, not one already at the table; the room code
        // varies the pick from room to room.
        const taken = this.#meta.seats.filter((_, i) => i !== message.seat).map((s) => s.name).filter((n): n is string => Boolean(n));
        const name = message.level ? botNameFor(message.level, message.seat, taken, this.#meta.code) : '';
        this.#setSeat(message.seat, message.level ? { ...EMPTY, kind: 'bot', bot: message.level, name } : EMPTY);
        return this.#broadcastRoom();
      }

      case 'start': {
        if (!isHost) return fail('not-host', 'Only the host can start.');
        if (this.#meta.phase !== 'lobby') return fail('not-in-lobby', 'The game has started.');
        if (this.#meta.seats.some((s) => s.kind === 'empty')) return fail('bad-request', 'Fill every seat with a person or a bot first.');
        const seed = this.#deps.newSeed();
        const startedAt = this.#deps.now();
        this.#game = newGame(this.#meta.setup, seed);
        this.#saveMeta({ ...this.#meta, phase: 'playing', seed, startedAt });
        for (const [s, c] of this.#conns) c.send({ type: 'started', view: viewFor(this.#game, s), startedAt });
        this.#broadcastRoom();
        return this.#scheduleBots();
      }

      case 'handToBot': {
        if (this.#meta.phase !== 'playing') return fail('bad-request', 'The game has not started.');
        // While the host is away, the others keep the table going: they may cover anyone who is
        // away, the host too. Otherwise a host who left on their turn would stop the game for good.
        const standIn = this.#away(this.#meta.seats.findIndex((s) => s.host)) && message.level !== null && this.#away(message.seat);
        if (!isHost && !standIn) return fail('not-host', 'Only the host can do that while they are here.');
        const target = this.#meta.seats[message.seat];
        if (!target || target.kind !== 'human') return fail('bad-request', 'Only a person’s seat can be handed to a bot.');
        this.#setSeat(message.seat, { ...target, bot: message.level });
        this.#broadcastRoom();
        return this.#scheduleBots();
      }

      case 'remove': {
        if (!isHost) return fail('not-host', 'Only the host can remove a player.');
        const target = this.#meta.seats[message.seat];
        if (!target || target.kind !== 'human' || target.host) return fail('bad-request', 'Only another person can be removed.');
        const lobby = this.#meta.phase === 'lobby';
        const level = target.bot ?? 'medium';
        const taken = this.#meta.seats.map((s) => s.name).filter((n): n is string => Boolean(n));
        // In the lobby it becomes an ordinary bot, which the host can clear again. During a game it keeps the name.
        const bot: SeatState = lobby ? { ...EMPTY, kind: 'bot', bot: level, name: botNameFor(level, message.seat, taken, this.#meta.code) } : { ...EMPTY, kind: 'bot', bot: level, name: target.name, removed: true };
        const removed = [...(this.#meta.removed ?? []), ...(target.tokenHash ? [target.tokenHash] : [])].slice(-REMOVED_MEMORY);
        this.#saveMeta({ ...this.#meta, removed, seats: this.#meta.seats.map((s, i) => (i === message.seat ? bot : s)) });
        const gone = this.#conns.get(message.seat);
        this.#conns.delete(message.seat);
        // Whoever takes this seat next in the lobby starts afresh.
        this.#answers.delete(message.seat);
        this.#lastClientSeq.delete(message.seat);
        if (gone) {
          this.#tellRemoved(gone);
          gone.close();
        }
        this.#broadcastRoom();
        return this.#scheduleBots();
      }

      case 'leave': {
        // The socket closes right after this; saying so first lets the others see "left", not "lost connection".
        if (this.#meta.phase !== 'playing') return;
        this.#setSeat(seat, { ...this.#meta.seats[seat]!, left: true });
        return this.#broadcastRoom();
      }
    }
  }

  /** Nobody is playing from this seat right now: they left, or their connection is gone. */
  #away(seat: Seat): boolean {
    const s = this.#meta.seats[seat];
    return s?.kind === 'human' && (s.left === true || !this.#conns.has(seat));
  }

  info(): RoomInfo {
    return {
      code: this.#meta.code,
      phase: this.#meta.phase,
      setup: this.#meta.setup,
      seats: this.#meta.seats.map((s, seat): SeatInfo => ({
        seat,
        name: s.name,
        kind: s.kind,
        bot: s.bot,
        connected: s.kind === 'bot' || (s.kind === 'human' && !this.#away(seat)),
        host: s.host,
        left: s.left === true,
        ...(s.removed ? { removed: true } : {}),
      })),
    };
  }

  /** When the room went quiet: null while anyone is connected. */
  idleSince(): number | null {
    return this.#conns.size > 0 ? null : this.#lastActive;
  }

  get finished(): boolean {
    return this.#game?.status === 'finished';
  }

  /** Stop timers (server shutdown, tests). */
  close(): void {
    this.#closed = true;
    if (this.#timer !== null) this.#deps.cancel(this.#timer);
    this.#timer = null;
  }

  // ---- moves ----

  #act(seat: Seat, action: GameAction, clientSeq: number): void {
    const conn = this.#conns.get(seat);
    const answers = this.#answers.get(seat) ?? new Map<number, Answer>();
    this.#answers.set(seat, answers);

    // A resend after a reconnect gets the answer it got the first time.
    const earlier = answers.get(clientSeq);
    if (earlier) return conn?.send(earlier);
    const answer = (a: Answer) => {
      answers.set(clientSeq, a);
      answers.delete(clientSeq - ANSWER_MEMORY);
      this.#lastClientSeq.set(seat, Math.max(this.#lastClientSeq.get(seat) ?? 0, clientSeq));
      conn?.send(a);
    };
    const reject = (rule: string, message: string) => answer({ type: 'reject', clientSeq, error: { rule, message } });

    if (clientSeq <= (this.#lastClientSeq.get(seat) ?? 0)) return reject('P0', 'That move was already handled.');
    if (!this.#game) return reject('P0', 'The game has not started.');
    // You may only move for your own seat. "Next deal" belongs to the table, so any person may press it.
    if (action.type === 'nextDeal' ? this.#meta.seats[seat]?.kind !== 'human' : action.player !== seat) return reject('P0', 'That is not your seat.');
    if (this.#botControls(seat) && action.type !== 'nextDeal') return reject('P0', 'A bot is playing this seat. Ask the host to give it back.');

    const result = this.#apply({ at: this.#deps.now(), seat, clientSeq, action });
    if (!result.ok) return reject(result.error.rule, result.error.message);
    answer({ type: 'ack', clientSeq, seq: result.seq });
  }

  /** The one place game state changes: apply, log, store, tell everyone, wake the bots. */
  #apply(move: StoredMove): { ok: true; seq: number } | { ok: false; error: { rule: string; message: string } } {
    const before = this.#game!;
    const result = applyGameAction(before, move.action);
    if (!result.ok) return result;
    const after = result.value;
    this.#game = after;

    const names = this.#meta.seats.map((s, i) => s.name ?? `Seat ${i + 1}`);
    const texts = names.map((_, viewer) => describeAction(before, move.action, after, (s) => (s === viewer ? 'You' : names[s]!)));
    const entry: Entry = { ...move, seq: this.#log.length + 1, texts };
    this.#log.push(entry);
    if (move.seat !== null && move.clientSeq !== null) {
      // Rebuild the answer memory too, so a resend after a server restart is still recognised.
      this.#lastClientSeq.set(move.seat, Math.max(this.#lastClientSeq.get(move.seat) ?? 0, move.clientSeq));
      const answers = this.#answers.get(move.seat) ?? new Map<number, Answer>();
      answers.set(move.clientSeq, { type: 'ack', clientSeq: move.clientSeq, seq: entry.seq });
      this.#answers.set(move.seat, answers);
    }

    if (!this.#restoring) {
      this.#lastActive = move.at;
      this.#deps.store.appendMove(this.#meta.code, move);
      for (const [s, c] of this.#conns) c.send({ type: 'update', entry: this.#entryFor(entry, s), view: viewFor(after, s) });
      this.#scheduleBots();
    }
    return { ok: true, seq: entry.seq };
  }

  // ---- bots ----

  #botControls(seat: Seat): boolean {
    const s = this.#meta.seats[seat];
    return s !== undefined && (s.kind === 'bot' || s.bot !== null);
  }

  /** Which bot-controlled seat should act next. People start each deal with "Next deal". */
  #nextBotSeat(): Seat | null {
    const game = this.#game;
    if (!game || game.status !== 'playing') return null;
    if (game.deal.phase === 'showing') return pendingShows(game).find((s) => this.#botControls(s)) ?? null;
    // R16: a bot with three doubles asks for the redeal at once, not when its turn comes round.
    const asker = redealAsker(game, (s) => this.#botControls(s));
    if (asker !== null) return asker;
    return this.#botControls(game.deal.turn) ? game.deal.turn : null;
  }

  #scheduleBots(): void {
    if (this.#closed) return;
    if (this.#timer !== null) this.#deps.cancel(this.#timer);
    this.#timer = null;
    const seat = this.#nextBotSeat();
    if (seat === null) return;

    const last = this.#log.at(-1);
    const personDiscarded = last?.action.type === 'discard' && last.seat !== null && !this.#botControls(last.seat);
    this.#timer = this.#deps.schedule(() => {
      this.#timer = null;
      if (this.#closed || this.#nextBotSeat() !== seat) return;
      const level = this.#meta.seats[seat]!.bot ?? 'medium';
      const view = viewFor(this.#game!, seat);
      const choice = BOTS[level].choose(view);
      const result = choice ? this.#apply({ at: this.#deps.now(), seat: null, clientSeq: null, action: choice }) : null;
      if (!result?.ok) {
        // A bot bug must never stall the table: fall back to the first legal move.
        console.error(`Room ${this.code}: bot move rejected`, choice, result && !result.ok ? result.error : 'no move');
        const fallback = view.legal.find((a) => a.type === 'draw' || a.type === 'discard') ?? (view.phase === 'showing' ? { type: 'showHand' as const, player: seat, groups: [] } : null);
        if (fallback) this.#apply({ at: this.#deps.now(), seat: null, clientSeq: null, action: fallback });
      }
    }, personDiscarded ? this.#deps.undoWindowMs : this.#deps.botDelayMs);
  }

  // ---- helpers ----

  #entryFor(entry: Entry, seat: Seat): LogEntry {
    return { seq: entry.seq, at: entry.at, action: entry.action, text: entry.texts[seat] ?? '' };
  }

  #setSeat(seat: Seat, state: SeatState): void {
    this.#saveMeta({ ...this.#meta, seats: this.#meta.seats.map((s, i) => (i === seat ? state : s)) });
  }

  #saveMeta(meta: RoomMeta): void {
    this.#meta = meta;
    this.#deps.store.saveMeta(meta);
  }

  #broadcastRoom(): void {
    const room = this.info();
    for (const [seat, c] of this.#conns) c.send({ type: 'room', room, seat });
  }

  #remapConnections(moved: ReadonlyMap<Seat, Seat>): void {
    if (moved.size === 0) return;
    const next = new Map<Seat, Connection>();
    for (const [seat, conn] of this.#conns) next.set(moved.get(seat) ?? seat, conn);
    this.#conns = next;
    for (const to of moved.values()) next.get(to)?.moved(to);
    // Each 'room' message carries the recipient's seat, so a person who moved learns it there.
  }

  #tellRemoved(conn: Connection): null {
    conn.send({ type: 'error', code: 'bad-token', message: 'The host removed you from this game.', removed: true });
    return null;
  }

  #refuse(conn: Connection, code: Extract<ServerMessage, { type: 'error' }>['code'], message: string): null {
    conn.send({ type: 'error', code, message });
    return null;
  }
}

/**
 * Lobby: change the number of seats. Bots and empty seats are removed from the end first;
 * people are never removed, so this fails if more people have joined than `players`.
 * Returns the new seats and which people moved to a different seat number.
 */
export function resizeSeats(seats: readonly SeatState[], players: number): { seats: SeatState[]; moved: Map<Seat, Seat> } | null {
  const indexed = seats.map((s, i) => ({ s, i }));
  while (indexed.length > players) {
    let drop = -1;
    for (let k = indexed.length - 1; k >= 0; k--) {
      if (indexed[k]!.s.kind !== 'human') {
        drop = k;
        break;
      }
    }
    if (drop < 0) return null;
    indexed.splice(drop, 1);
  }
  while (indexed.length < players) indexed.push({ s: EMPTY, i: -1 });
  const moved = new Map<Seat, Seat>();
  indexed.forEach(({ s, i }, to) => {
    if (s.kind === 'human' && i !== to) moved.set(i, to);
  });
  return { seats: indexed.map(({ s }) => s), moved };
}
