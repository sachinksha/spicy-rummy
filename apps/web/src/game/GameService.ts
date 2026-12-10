// The game service: holds the game, the action log, and the seat controllers.
// React reads it through useSyncExternalStore; later the same interface can wrap a
// WebSocket connection to a server (architecture doc: "Online play later").

import { mediumBot, type Bot } from '@my-rummy/bots';
import {
  applyGameAction,
  newGame,
  pendingShows,
  viewFor,
  type GameAction,
  type GameSetup,
  type GameState,
  type PlayerView,
  type Result,
  type Seat,
} from '@my-rummy/engine';
import { describeAction } from './describe.ts';

export type LogEntry = {
  readonly seq: number;
  /** ms since epoch, stamped when the action was accepted (P5). The engine never reads the clock. */
  readonly at: number;
  readonly action: GameAction;
  readonly text: string;
};

export type GameServiceOptions = {
  readonly setup: GameSetup;
  readonly seed: string;
  /** Start from an existing game state instead of a new game (tests, and replays later). */
  readonly game?: GameState;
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

export class GameService {
  readonly humanSeat: Seat;
  readonly startedAt: number;
  /** Each seat's bot label (Easy, Medium, Hard); null for the human. */
  readonly botLabels: readonly (string | null)[];
  #game: GameState;
  #log: LogEntry[] = [];
  #version = 0;
  #views = new Map<Seat, { version: number; view: PlayerView }>();
  #listeners = new Set<() => void>();
  #timer: unknown = null;
  #disposed = false;
  readonly #opts: Required<Omit<GameServiceOptions, 'setup' | 'seed' | 'game'>>;

  constructor({ setup, seed, game, ...options }: GameServiceOptions) {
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
    this.#game = game ?? newGame(setup, seed);
    this.botLabels = Array.from({ length: this.#game.setup.players }, (_, s) => (s === this.humanSeat ? null : this.#botFor(s).label));
    this.startedAt = this.#opts.now();
    this.#scheduleBots();
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Stable between changes, as useSyncExternalStore requires. */
  getView = (seat: Seat): PlayerView => {
    const cached = this.#views.get(seat);
    if (cached?.version === this.#version) return cached.view;
    const view = viewFor(this.#game, seat);
    this.#views.set(seat, { version: this.#version, view });
    return view;
  };

  getLog = (): readonly LogEntry[] => this.#log;

  /** A human move. Bot moves go through the same path. */
  dispatch(action: GameAction): Result<void> {
    const before = this.#game;
    const result = applyGameAction(before, action);
    if (!result.ok) return result;

    this.#game = result.value;
    this.#log = [...this.#log, { seq: this.#log.length + 1, at: this.#opts.now(), action, text: describeAction(before, action, result.value) }];
    this.#version += 1;
    for (const listener of this.#listeners) listener();
    this.#scheduleBots();
    return { ok: true, value: undefined };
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
      const view = this.getView(seat);
      const choice = this.#botFor(seat).choose(view);
      const result = choice ? this.dispatch(choice) : null;
      if (!result?.ok) {
        // A bot bug must never stall the table: fall back to the first legal move.
        console.error('Bot move rejected', choice, result && !result.ok ? result.error : 'no move');
        const fallback = view.legal.find((a) => a.type === 'draw' || a.type === 'discard') ?? (view.phase === 'showing' ? { type: 'showHand' as const, player: seat, groups: [] } : null);
        if (fallback) this.dispatch(fallback);
      }
    }, delay);
  }
}
