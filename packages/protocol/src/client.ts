// The interface the UI talks to. The offline GameService (state in the browser, bots on
// timers) and the online RemoteGameService (state on the server, over a WebSocket) both
// implement it, so screens don't know or care which one they have.

import type { GameAction, PlayerView, Result, Seat } from '@spicy-rummy/engine';
import type { LogEntry } from './describe.ts';

export interface GameClient {
  /** The seat this client plays. */
  readonly seat: Seat;
  /** When the game started (ms since epoch), for the log's clock. */
  readonly startedAt: number;
  /** React subscribes through useSyncExternalStore. */
  subscribe(listener: () => void): () => void;
  /** This seat's view; the same object until something changes. */
  getView(): PlayerView;
  getLog(): readonly LogEntry[];
  /** Each seat's name as shown at the table ("You", "Bot 2", or a player's name). */
  nameOf(seat: Seat): string;
  /** A bot level label per seat ("Hard"), or null for people. */
  botLabel(seat: Seat): string | null;
  /** Online, the answer arrives from the server, so this may be a promise. */
  dispatch(action: GameAction): Result<void> | Promise<Result<void>>;
  /** The full game record as text. Offline only: online it would reveal the seed, so the remote client leaves it out. */
  recordText?: () => string;
  /** Offline only: once this seat is out of the deal, play the bots' remaining moves at once. Online, people may still be playing. */
  finishDeal?: () => void;
  dispose(): void;
}
