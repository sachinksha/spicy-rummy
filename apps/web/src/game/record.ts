// A game record: everything needed to rebuild a game exactly (architecture doc: "Action log").
// Setup + seed + the accepted actions in order; the engine is deterministic, so replaying the
// actions reproduces every deal, every hand and every score. Used for save/resume and for the
// "Copy game record" button.
//
// The seed reveals every hidden card, which is fine offline. Online, the server keeps the seed
// and clients only ever get their PlayerView.

import { BOTS, type BotLevel } from '@spicy-rummy/bots';
import type { GameAction, GameSetup, Seat } from '@spicy-rummy/engine';

export const RECORD_VERSION = 1;

export type GameRecord = {
  /** 'my-rummy' in records saved before the game was renamed; both are read. */
  readonly app: 'spicy-rummy' | 'my-rummy';
  readonly version: typeof RECORD_VERSION;
  readonly setup: GameSetup;
  readonly seed: string;
  readonly humanSeat: Seat;
  /** Bot level per seat; null for the human. */
  readonly bots: readonly (BotLevel | null)[];
  readonly startedAt: number;
  readonly actions: readonly { readonly at: number; readonly action: GameAction }[];
};

/** Checks a parsed value is a record this version can replay. Replaying it checks every move. */
export function parseRecord(text: string): { ok: true; record: GameRecord } | { ok: false; message: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, message: 'That is not valid JSON.' };
  }
  const r = value as Partial<GameRecord> | null;
  if (!r || (r.app !== 'spicy-rummy' && r.app !== 'my-rummy')) return { ok: false, message: 'That is not a Spicy Rummy game record.' };
  if (r.version !== RECORD_VERSION) return { ok: false, message: `This record is version ${String(r.version)}; this app reads version ${RECORD_VERSION}.` };
  if (!r.setup || typeof r.seed !== 'string' || !Array.isArray(r.actions) || !Array.isArray(r.bots) || typeof r.humanSeat !== 'number') {
    return { ok: false, message: 'The record is missing parts.' };
  }
  if (r.bots.some((b, seat) => (seat === r.humanSeat ? b !== null : !(typeof b === 'string' && b in BOTS)))) {
    return { ok: false, message: 'The record names an unknown bot.' };
  }
  return { ok: true, record: r as GameRecord };
}
