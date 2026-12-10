// Starting a deal. Rulebook: R4 (decks), R6 (dealer and direction),
// R7 (wild joker), R8 (wild joker starts hidden), R9 (stock and open pile).

import { buildShoe, decksFor, isPrintedJoker, type Card, type NormalCard } from './cards.ts';
import { createRng, shuffle } from './rng.ts';
import { isSpecialDeal, type GameSetup } from './rules.ts';

export const HAND_SIZE = 13;

export type Seat = number;

export type DealState = {
  readonly dealIndex: number;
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
};

/** R6: play and the deal both pass clockwise; seat + 1 is the next seat clockwise. */
export const nextSeat = (seat: Seat, players: number): Seat => (seat + 1) % players;

/**
 * Deals a fresh hand. Pure: the same setup, seed, deal index and dealer give the same deal.
 * The seed is combined with the deal index, so a void deal that is replayed (R16, R20)
 * should pass a new `attempt` to get a different shuffle.
 */
export function startDeal(setup: GameSetup, seed: string, dealIndex: number, dealer: Seat, attempt = 0): DealState {
  const { players } = setup;
  const rng = createRng(`${seed}/deal:${dealIndex}/attempt:${attempt}`);
  let stock = shuffle(buildShoe(decksFor(players)), rng);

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
    dealer,
    hands,
    stock,
    openPile: [first],
    wildJoker,
    sawWildJoker: Array.from({ length: players }, () => false),
  };
}

/** Every card in the deal, wherever it is. Useful for conservation checks. */
export function allCards(deal: DealState): Card[] {
  return [...deal.hands.flat(), ...deal.stock, ...deal.openPile, ...(deal.wildJoker ? [deal.wildJoker] : [])];
}
