// Starting a deal. Rulebook: R4 (decks), R6 (dealer and direction),
// R7 (wild joker), R8 (wild joker starts hidden), R9 (stock and open pile).

import { buildShoe, decksFor, isPrintedJoker, type DeckCount, type Card, type CardId, type NormalCard } from './cards.ts';
import { createRng, shuffle } from './rng.ts';
import type { MeldContext } from './melds.ts';
import { isSpecialDeal, wildJokerUpfront, type GameSetup, type HouseRules } from './rules.ts';

export const HAND_SIZE = 13;

export type Seat = number;

export type DealState = {
  readonly dealIndex: number;
  /** R4: decks in the shoe. Londons (R13) and redeals (R16) need 3. */
  readonly decks: DeckCount;
  readonly dealer: Seat;
  /** hands[seat] */
  readonly hands: readonly (readonly Card[])[];
  /** Top of the stock is the last element. */
  readonly stock: readonly Card[];
  /** Top of the open pile is the last element. */
  readonly openPile: readonly Card[];
  /** R7: null in the first and last deals of a 3+ deal game. Never a printed joker. */
  readonly wildJoker: NormalCard | null;
  /** R8: which seats have looked at the wild joker. Starts all false. */
  readonly sawWildJoker: readonly boolean[];

  /** Seed for randomness inside this deal (the R20 reshuffle). */
  readonly seed: string;
  /** Whose turn it is (R6). */
  readonly turn: Seat;
  /**
   * 'draw' → the player must draw (R18); 'discard' → they hold 14 and must discard or declare (R19, R21);
   * 'showing' → after a valid declaration, the others meld and show their hands (R24); 'over' → the deal has ended.
   */
  readonly phase: 'draw' | 'discard' | 'showing' | 'over';
  /** House rules for this game, fixed at setup. */
  readonly rules: HouseRules;
  /** R21: the 14th card the declarer placed face down. */
  readonly finishSlot: Card | null;
  /** R21: who declared and the melds they showed. */
  readonly declaration: { readonly seat: Seat; readonly groups: readonly (readonly CardId[])[] } | null;
  /**
   * R30: every card that reached the open pile this deal, in order, with who threw it.
   * Kept after a card is picked up or reshuffled into the stock (R20), so each player's
   * discards stay readable for the whole deal.
   */
  readonly discards: readonly DiscardRecord[];
  /** Cards taken from the open pile this deal, and by whom. Public: everyone at the table sees it. */
  readonly openPickups: readonly { readonly seat: Seat; readonly card: Card }[];
  /** R24: the groups each other player arranged before showing; null until they show. */
  readonly shown: readonly (readonly (readonly CardId[])[] | null)[];
  /** R19: the card the current player just took from the open pile, which they may not discard. */
  readonly takenFromOpen: CardId | null;
  /** R20: how many times the stock has been rebuilt this deal (at most once). */
  readonly reshuffles: number;
  /** P4: the last discard, undoable until the next player acts. */
  readonly undoable: UndoableDiscard | null;
  /** R28: whether each seat has had a turn yet (a seat that never did pays half). */
  readonly hadTurn: readonly boolean[];
  /** Why the deal ended, once it has. */
  readonly outcome: DealOutcome | null;
  /** R17: who has dropped out of this deal, and whether before their first draw ('first') or later ('middle'). */
  readonly dropped: readonly Drop[];
};

export type Drop = 'first' | 'middle' | null;

export type UndoableDiscard = { readonly seat: Seat; readonly card: CardId; readonly takenFromOpen: CardId | null };

export type DealOutcome =
  | { readonly kind: 'void'; readonly rule: 'R20' } // stock ran out twice
  | { readonly kind: 'void'; readonly rule: 'R16'; readonly seat: Seat } // redeal for three doubles; that seat's hand is shown
  | { readonly kind: 'declared'; readonly winner: Seat } // R21, R24: scored in milestone 3
  | { readonly kind: 'wrong-declaration'; readonly seat: Seat } // R23, classic mode only
  | { readonly kind: 'others-dropped'; readonly winner: Seat }; // R17: everyone else dropped, so the last player wins

/** R6: play and the deal both pass clockwise; seat + 1 is the next seat clockwise. */
export const nextSeat = (seat: Seat, players: number): Seat => (seat + 1) % players;

/** The next seat clockwise that is still in the deal (R17: dropped players are skipped). */
export function nextActiveSeat(deal: Pick<DealState, 'dropped'>, seat: Seat): Seat {
  const players = deal.dropped.length;
  for (let step = 1; step <= players; step++) {
    const candidate = (seat + step) % players;
    if (deal.dropped[candidate] === null) return candidate;
  }
  return seat;
}

/**
 * Deals a fresh hand. Pure: the same setup, seed, deal index and dealer give the same deal.
 * The seed is combined with the deal index, so a void deal that is replayed (R16, R20)
 * should pass a new `attempt` to get a different shuffle.
 */
export function startDeal(setup: GameSetup, seed: string, dealIndex: number, dealer: Seat, attempt = 0): DealState {
  const { players } = setup;
  const dealSeed = `${seed}/deal:${dealIndex}/attempt:${attempt}`;
  const rng = createRng(dealSeed);
  const decks = decksFor(players);
  let stock = shuffle(buildShoe(decks), rng);

  // R6: 13 cards each, one at a time, starting with the player after the dealer.
  const hands: Card[][] = Array.from({ length: players }, () => []);
  for (let round = 0; round < HAND_SIZE; round++) {
    for (let k = 1; k <= players; k++) {
      const card = stock.pop();
      if (!card) throw new Error('Shoe ran out while dealing');
      hands[(dealer + k) % players]!.push(card);
    }
  }

  // R7: a random stock card becomes the wild joker, placed face down (R8).
  // A printed joker is shuffled back and another card is taken.
  let wildJoker: NormalCard | null = null;
  if (!isSpecialDeal(setup, dealIndex)) {
    for (;;) {
      const index = rng.int(stock.length);
      const candidate = stock[index]!;
      if (isPrintedJoker(candidate)) {
        stock = shuffle(stock, rng);
        continue;
      }
      wildJoker = candidate;
      stock = stock.filter((_, i) => i !== index);
      break;
    }
  }

  // R9: the top stock card starts the open pile.
  const first = stock.pop();
  if (!first) throw new Error('Stock empty after dealing');

  return {
    dealIndex,
    decks,
    dealer,
    hands,
    stock,
    openPile: [first],
    wildJoker,
    // R8: hidden until each player looks, except in a one-deal game, where it starts face up.
    sawWildJoker: Array.from({ length: players }, () => wildJoker !== null && wildJokerUpfront(setup)),
    seed: dealSeed,
    turn: nextSeat(dealer, players), // R6: play starts with the player after the dealer
    phase: 'draw',
    takenFromOpen: null,
    reshuffles: 0,
    undoable: null,
    hadTurn: Array.from({ length: players }, () => false),
    outcome: null,
    rules: setup.rules,
    finishSlot: null,
    declaration: null,
    shown: Array.from({ length: players }, () => null),
    openPickups: [],
    dropped: Array.from({ length: players }, () => null),
    discards: [{ card: first, seat: null, takenBy: null, sawWildJoker: false, reshuffled: false }],
  };
}

export type DiscardRecord = {
  readonly card: Card;
  /** Who threw it; null for the card turned up at the start of the deal (R6). */
  readonly seat: Seat | null;
  /** Who picked it up from the open pile, if anyone. */
  readonly takenBy: Seat | null;
  /** Had the thrower seen the wild joker when they threw it? (R8) */
  readonly sawWildJoker: boolean;
  /** Went back into the stock when it was rebuilt (R20). */
  readonly reshuffled: boolean;
};

/** Every card in the deal, wherever it is. Useful for conservation checks. */
export function allCards(deal: DealState): Card[] {
  return [
    ...deal.hands.flat(),
    ...deal.stock,
    ...deal.openPile,
    ...(deal.wildJoker ? [deal.wildJoker] : []),
    ...(deal.finishSlot ? [deal.finishSlot] : []),
  ];
}

/** R8, R14: what `seat` knows about jokers right now. Every meld check for that player uses this. */
export function meldContextFor(deal: DealState, seat: Seat): MeldContext {
  return { wildRank: deal.wildJoker?.rank ?? null, knowsWild: deal.sawWildJoker[seat] ?? false };
}
