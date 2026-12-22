// The offline game client: holds the game, the action log, and the bots, all in the
// browser. RemoteGameService implements the same GameClient interface over a WebSocket.

import { BOTS, mediumBot, type Bot, type BotLevel } from '@spicy-rummy/bots';
import {
  applyGameAction,
  newGame,
  pendingShows,
  redealAsker,
  viewFor,
  type GameAction,
  type GameSetup,
  type GameState,
  type PlayerView,
  type Result,
  type Seat,
} from '@spicy-rummy/engine';
import { describeAction, seatName, type GameClient, type LogEntry } from '@spicy-rummy/protocol';
import { pickBotNames } from './names.ts';
import { RECORD_VERSION, type GameRecord } from './record.ts';
import { track } from '../telemetry/index.ts';

export type { LogEntry };

export type GameServiceOptions = {
  readonly setup: GameSetup;
  readonly seed: string;
  /** Start from an existing game state instead of a new game (tests). */
  readonly game?: GameState;
  /** Resume: actions to replay after the game is created from setup and seed. */
  readonly replay?: GameRecord['actions'];
  readonly startedAt?: number;
  readonly humanSeat?: Seat;
  /** One bot for every other seat, or a bot per seat (the human's entry is ignored). */
  readonly bot?: Bot | readonly Bot[];
  readonly now?: () => number;
  readonly schedule?: (fn: () => void, ms: number) => unknown;
  readonly cancel?: (handle: unknown) => void;
  /** Pause before a bot moves. */
  readonly botDelayMs?: number;
  /** P4: bots wait this long after a human discard, leaving room to undo it. */
  readonly undoWindowMs?: number;
};

export class GameService implements GameClient {
  readonly humanSeat: Seat;
  readonly seed: string;
  readonly startedAt: number;
  /** Each seat's bot label (Easy, Medium, Hard); null for the human. */
  readonly botLabels: readonly (string | null)[];
  /** Each bot's name (packages/bots/src/botNames.ts), picked from the seed; null for the human. */
  readonly botNames: readonly (string | null)[];
  #game: GameState;
  #log: LogEntry[] = [];
  #version = 0;
  #views = new Map<Seat, { version: number; view: PlayerView }>();
  #listeners = new Set<() => void>();
  #timer: unknown = null;
  #disposed = false;
  readonly #opts: Required<Omit<GameServiceOptions, 'setup' | 'seed' | 'game' | 'replay' | 'startedAt'>>;

  constructor({ setup, seed, game, replay, startedAt, ...options }: GameServiceOptions) {
    this.#opts = {
      humanSeat: 0,
      bot: mediumBot,
      now: Date.now,
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      botDelayMs: 700,
      undoWindowMs: 3000,
      ...options,
    };
    this.humanSeat = this.#opts.humanSeat;
    this.seed = seed;
    this.#game = game ?? newGame(setup, seed);
    this.startedAt = startedAt ?? this.#opts.now();
    this.botLabels = Array.from({ length: this.#game.setup.players }, (_, s) => (s === this.humanSeat ? null : this.#botFor(s).label));
    this.botNames = pickBotNames(this.#botLevels(), seed);

    // Resume: replay a saved log through the engine. Every move is checked again.
    for (const [i, { at, action }] of (replay ?? []).entries()) {
      const before = this.#game;
      const result = applyGameAction(before, action);
      if (!result.ok) throw new Error(`Move ${i + 1} in the record is not legal: ${result.error.message} (${result.error.rule})`);
      this.#game = result.value;
      this.#log.push({ seq: i + 1, at, action, text: describeAction(before, action, result.value, this.nameOf) });
    }
    this.#scheduleBots();
  }

  /** Rebuilds a game from a record (resume, or a pasted record). Throws if a move doesn't replay. */
  static fromRecord(record: GameRecord, options: Omit<GameServiceOptions, 'setup' | 'seed' | 'replay' | 'startedAt' | 'humanSeat' | 'bot'> = {}): GameService {
    return new GameService({
      ...options,
      setup: record.setup,
      seed: record.seed,
      humanSeat: record.humanSeat,
      startedAt: record.startedAt,
      bot: record.bots.map((level) => BOTS[level ?? 'medium']),
      replay: record.actions,
    });
  }

  /** Everything needed to rebuild this game exactly (save/resume, "Copy game record"). */
  toRecord(): GameRecord {
    return {
      app: 'spicy-rummy',
      version: RECORD_VERSION,
      setup: this.#game.setup,
      seed: this.seed,
      humanSeat: this.humanSeat,
      bots: this.#botLevels(),
      startedAt: this.startedAt,
      actions: this.#log.map(({ at, action }) => ({ at, action })),
    };
  }

  get seat(): Seat {
    return this.humanSeat;
  }

  nameOf = (seat: Seat): string => this.botNames[seat] ?? seatName(seat, this.humanSeat);

  #botLevels(): (BotLevel | null)[] {
    return Array.from({ length: this.#game.setup.players }, (_, s) => (s === this.humanSeat ? null : (this.#botFor(s).id as BotLevel)));
  }

  botLabel = (seat: Seat): string | null => this.botLabels[seat] ?? null;

  /** The record as JSON; "Copy game record" turns it into a short code (recordCode.ts). */
  recordText = (): string => JSON.stringify(this.toRecord());

  /** Current game status, for deciding whether a saved game can be resumed. */
  get status(): GameState['status'] {
    return this.#game.status;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Stable between changes, as useSyncExternalStore requires. */
  getView = (seat: Seat = this.humanSeat): PlayerView => {
    const cached = this.#views.get(seat);
    if (cached?.version === this.#version) return cached.view;
    const view = viewFor(this.#game, seat);
    this.#views.set(seat, { version: this.#version, view });
    return view;
  };

  getLog = (): readonly LogEntry[] => this.#log;

  /** A human move. Bot moves go through the same path. */
  dispatch(action: GameAction): Result<void> {
    const result = this.#apply(action);
    if (!result.ok) return result;
    this.#notify();
    this.#scheduleBots();
    return result;
  }

  /**
   * Offline, once the human has nothing left to do this deal (dropped, or shown their hand):
   * plays the bots' remaining moves at once instead of one every botDelayMs, then tells the
   * screen once, so the player goes straight to the result.
   */
  finishDeal = (): void => {
    if (this.#disposed || !this.#humanIsDone()) return;
    if (this.#timer !== null) this.#opts.cancel(this.#timer);
    this.#timer = null;
    // A deal always ends (the stock running out twice voids it, R20); the cap is only a guard.
    for (let moves = 0; moves < 5000; moves++) {
      const seat = this.#nextBotSeat();
      if (seat === null) break;
      this.#botMove(seat, false);
    }
    this.#notify();
    this.#scheduleBots();
  };

  /** True while a deal is on but the human can't act in it again: they dropped, or have shown their hand. */
  #humanIsDone(): boolean {
    const game = this.#game;
    if (game.status !== 'playing') return false;
    const view = this.getView(this.humanSeat);
    return view.seats[this.humanSeat]?.dropped != null || (view.phase === 'showing' && view.seats[this.humanSeat]?.shownGroups != null);
  }

  #apply(action: GameAction): Result<void> {
    const before = this.#game;
    const result = applyGameAction(before, action);
    if (!result.ok) return result;
    this.#game = result.value;
    this.#log = [...this.#log, { seq: this.#log.length + 1, at: this.#opts.now(), action, text: describeAction(before, action, result.value, this.nameOf) }];
    this.#version += 1;
    return { ok: true, value: undefined };
  }

  #notify(): void {
    for (const listener of this.#listeners) listener();
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#timer !== null) this.#opts.cancel(this.#timer);
    this.#listeners.clear();
  }

  #botFor(seat: Seat): Bot {
    const { bot } = this.#opts;
    return Array.isArray(bot) ? (bot as readonly Bot[])[seat]! : (bot as Bot);
  }

  /** Which bot seat should act next, if any. The human starts each deal with "Next deal". */
  #nextBotSeat(): Seat | null {
    const game = this.#game;
    if (game.status !== 'playing') return null;
    if (game.deal.phase === 'showing') return pendingShows(game).find((s) => s !== this.humanSeat) ?? null;
    // R16: a bot with three doubles asks for the redeal at once, not when its turn comes round.
    const asker = redealAsker(game, (s) => s !== this.humanSeat);
    if (asker !== null) return asker;
    return game.deal.turn !== this.humanSeat ? game.deal.turn : null;
  }

  #scheduleBots(): void {
    if (this.#disposed) return;
    if (this.#timer !== null) this.#opts.cancel(this.#timer);
    this.#timer = null;
    const seat = this.#nextBotSeat();
    if (seat === null) return;

    const last = this.#log.at(-1)?.action;
    const humanJustDiscarded = last?.type === 'discard' && last.player === this.humanSeat;
    const delay = humanJustDiscarded ? this.#opts.undoWindowMs : this.#opts.botDelayMs;

    this.#timer = this.#opts.schedule(() => {
      this.#timer = null;
      if (this.#disposed || this.#nextBotSeat() !== seat) return;
      this.#botMove(seat, true);
    }, delay);
  }

  /** One move for a bot seat. `live` moves tell the screen and schedule the next bot; finishDeal does that once at the end. */
  #botMove(seat: Seat, live: boolean): void {
    const play = (action: GameAction) => (live ? this.dispatch(action) : this.#apply(action));
    const view = this.getView(seat);
    const choice = this.#botFor(seat).choose(view);
    const result = choice ? play(choice) : null;
    if (!result?.ok) {
      // A bot bug must never stall the table: fall back to the first legal move.
      console.error('Bot move rejected', choice, result && !result.ok ? result.error : 'no move');
      track('bot_error', {
        bot: this.#botFor(seat).id,
        phase: view.phase,
        action: choice?.type ?? null,
        rule: result && !result.ok ? result.error.rule : null,
        message: result && !result.ok ? result.error.message : 'no move',
      });
      const fallback = view.legal.find((a) => a.type === 'draw' || a.type === 'discard') ?? (view.phase === 'showing' ? { type: 'showHand' as const, player: seat, groups: [] } : null);
      if (fallback) play(fallback);
    }
  }
}
