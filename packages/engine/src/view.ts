// What one player is allowed to see. Architecture doc: "Hidden information".
// The UI and bots only ever receive a PlayerView, never GameState, so moving the
// engine to a server later changes where this runs, not what clients do.

import type { Card, CardId, NormalCard } from './cards.ts';
import { meldContextFor, type DealOutcome, type DealState, type Seat } from './deal.ts';
import { legalGameActions, type DealRecord, type GameAction, type GameState } from './game.ts';
import type { MeldContext } from './melds.ts';
import type { GameSetup } from './rules.ts';

export type WildJokerView =
  | { readonly state: 'none' } // R7: no wild joker this deal
  | { readonly state: 'hidden' } // R8: face down, and this player hasn't looked
  | { readonly state: 'visible'; readonly card: NormalCard; readonly faceUp: boolean }; // seen by this player; faceUp once everyone has

export type SeatView = {
  readonly seat: Seat;
  readonly cardCount: number;
  readonly sawWildJoker: boolean;
  readonly hadTurn: boolean;
  /** R17: dropped out of this deal ('first' or 'middle'), or null. */
  readonly dropped: DealState['dropped'][number];
  /** Visible only when the rules reveal this hand: after a declaration (R24) or to everyone on a redeal (R16). */
  readonly revealedHand: readonly Card[] | null;
  /** Groups this player showed after a declaration, once shown (R24). */
  readonly shownGroups: readonly (readonly CardId[])[] | null;
};

export type PlayerView = {
  readonly seat: Seat;
  readonly setup: GameSetup;
  readonly status: GameState['status'];
  readonly dealIndex: number;
  readonly dealer: Seat;
  readonly turn: Seat;
  readonly phase: DealState['phase'];
  readonly hand: readonly Card[];
  readonly seats: readonly SeatView[];
  readonly stockCount: number;
  /** The whole open pile is public, as at a real table; the top card is the last element. */
  readonly openPile: readonly Card[];
  readonly wildJoker: WildJokerView;
  /** R8, R14: what this player knows about jokers. Meld labels and hints must use this. */
  readonly meldContext: MeldContext;
  /** R30: every discard this deal with who threw it and who took it. Public, like the open pile. */
  readonly discards: DealState['discards'];
  /** Which open-pile cards each player picked up this deal (public at a real table). */
  readonly openPickups: DealState['openPickups'];
  /** R19: the card this player just took from the open pile. */
  readonly takenFromOpen: CardId | null;
  readonly declaration: { readonly seat: Seat; readonly groups: readonly (readonly CardId[])[]; readonly finish: Card | null } | null;
  readonly outcome: DealOutcome | null;
  readonly totals: readonly number[];
  readonly dealsWon: readonly number[];
  readonly history: readonly DealRecord[];
  readonly winners: readonly Seat[] | null;
  /** Everything this player may do right now (declare and showHand are free-form and validated on apply). */
  readonly legal: readonly GameAction[];
};

export function viewFor(game: GameState, seat: Seat): PlayerView {
  const { deal } = game;
  const over = deal.phase === 'over';
  const everyoneSaw = deal.sawWildJoker.every(Boolean);

  const wildJoker: WildJokerView =
    deal.wildJoker === null
      ? { state: 'none' }
      : deal.sawWildJoker[seat] || everyoneSaw || over
        ? { state: 'visible', card: deal.wildJoker, faceUp: everyoneSaw || over }
        : { state: 'hidden' };

  // A dropped hand is out of play and never shown to others (R17).
  const isRevealed = (s: Seat): boolean =>
    s === seat ||
    (deal.dropped[s] === null &&
      (over ||
        (deal.phase === 'showing' && (deal.declaration?.seat === s || deal.shown[s] !== null)) ||
        (deal.outcome?.kind === 'void' && deal.outcome.rule === 'R16' && deal.outcome.seat === s)));

  return {
    seat,
    setup: game.setup,
    status: game.status,
    dealIndex: game.dealIndex,
    dealer: game.dealer,
    turn: deal.turn,
    phase: deal.phase,
    hand: deal.hands[seat] ?? [],
    seats: deal.hands.map((hand, s) => ({
      seat: s,
      cardCount: hand.length,
      sawWildJoker: deal.sawWildJoker[s] ?? false,
      hadTurn: deal.hadTurn[s] ?? false,
      dropped: deal.dropped[s] ?? null,
      revealedHand: s !== seat && isRevealed(s) ? hand : null,
      shownGroups: deal.shown[s] ?? null,
    })),
    stockCount: deal.stock.length,
    openPile: deal.openPile,
    wildJoker,
    // Never send the wild rank to a player who hasn't seen it, even inside the context (R8).
    meldContext: deal.sawWildJoker[seat] ? meldContextFor(deal, seat) : { wildRank: null, knowsWild: false },
    openPickups: deal.openPickups,
    discards: deal.discards,
    takenFromOpen: deal.turn === seat ? deal.takenFromOpen : null,
    declaration: deal.declaration
      ? { ...deal.declaration, finish: deal.phase === 'showing' || over ? deal.finishSlot : null }
      : null,
    outcome: deal.outcome,
    totals: game.totals,
    dealsWon: game.dealsWon,
    history: game.history,
    winners: game.winners,
    legal: legalGameActions(game, seat),
  };
}

/** Seats that still have to act in the 'showing' phase (R24). */
export function pendingShows(game: GameState): Seat[] {
  if (game.deal.phase !== 'showing') return [];
  return game.deal.shown.flatMap((s, seat) => (s === null ? [seat] : []));
}

/**
 * R16: the first seat (from the player to move, round the table) that may ask for a redeal now and
 * that `asks` covers. Bot drivers use it to let a bot with three doubles void the deal at once.
 */
export function redealAsker(game: GameState, asks: (seat: Seat) => boolean): Seat | null {
  if (game.status !== 'playing') return null;
  const players = game.deal.hands.length;
  for (let i = 0; i < players; i++) {
    const seat = (game.deal.turn + i) % players;
    if (asks(seat) && legalGameActions(game, seat).some((a) => a.type === 'requestRedeal')) return seat;
  }
  return null;
}
