// What a group of cards is. Rulebook: R5 (ace low or high), R10 (pure sequence),
// R11 (impure sequence), R12 (set), R13 (London), R14 (jokers), R8 (unseen wild joker).

import { isPrintedJoker, sameFace, type Card, type NormalCard, type Rank } from './cards.ts';

export type GroupKind = 'pure' | 'london' | 'impure' | 'set' | 'invalid';

/** What one player knows about jokers in this deal. Built per player, so no aid leaks the wild joker (R8). */
export type MeldContext = {
  /** Rank of the wild joker this deal, or null when there is none (R7). */
  readonly wildRank: Rank | null;
  /** R8: until a player has seen the wild joker, its cards are plain cards for them (R14). */
  readonly knowsWild: boolean;
};

export const NO_WILD: MeldContext = { wildRank: null, knowsWild: false };

/** Pure sequences and Londons both count as a pure sequence (R13). */
export const countsAsPure = (kind: GroupKind) => kind === 'pure' || kind === 'london';
export const isSequence = (kind: GroupKind) => kind === 'pure' || kind === 'london' || kind === 'impure';

/** Can this card act as a joker for this player? Printed jokers always; wild-joker cards once seen. */
export const actsAsJoker = (card: Card, ctx: MeldContext): boolean =>
  isPrintedJoker(card) || (ctx.knowsWild && ctx.wildRank !== null && card.rank === ctx.wildRank);

const RANK_ORDER: Record<GroupKind, number> = { pure: 4, london: 3, impure: 2, set: 1, invalid: 0 };

/**
 * Classifies a group. When a group could be read several ways, the reading that helps a
 * declaration most wins: pure > London > impure > set. A wild-joker card may stand in for
 * another card or play as itself in its natural place (R14); both readings are tried.
 */
export function classifyGroup(cards: readonly Card[], ctx: MeldContext): GroupKind {
  if (cards.length < 3) return 'invalid';

  const flexible = cards.filter((c) => !isPrintedJoker(c) && actsAsJoker(c, ctx)) as NormalCard[];
  const fixed = cards.filter((c) => !flexible.includes(c as NormalCard));
  // A handful of wild cards at most, so trying every natural/joker split is cheap (2^k).
  let best: GroupKind = 'invalid';
  for (let mask = 0; mask < 1 << flexible.length; mask++) {
    const asNaturals = flexible.filter((_, i) => !(mask & (1 << i)));
    const naturals = [...fixed.filter((c): c is NormalCard => !isPrintedJoker(c)), ...asNaturals];
    const jokers = cards.length - naturals.length;
    const kind = classifySplit(naturals, jokers);
    if (RANK_ORDER[kind] > RANK_ORDER[best]) best = kind;
    if (best === 'pure') break;
  }
  return best;
}

/** Classifies a group already split into natural cards and cards standing in as jokers. */
function classifySplit(naturals: readonly NormalCard[], jokers: number): GroupKind {
  const size = naturals.length + jokers;
  if (naturals.length === 0) return 'invalid'; // a group needs at least one natural card to have a suit or rank
  if (jokers === 0 && fitsSequence(naturals, size)) return 'pure'; // R10
  if (jokers === 0 && size === 3 && naturals.every((c) => sameFace(c, naturals[0]!))) return 'london'; // R13
  if (jokers > 0 && fitsSequence(naturals, size)) return 'impure'; // R11
  if (isSet(naturals, size)) return 'set'; // R12
  return 'invalid';
}

/**
 * R5, R10, R11: can these natural cards, plus (size − naturals) jokers, form one run of
 * `size` consecutive cards in one suit? The ace plays low (A-2-3) or high (Q-K-A), never both,
 * so runs don't wrap (K-A-2 is not a sequence).
 */
function fitsSequence(naturals: readonly NormalCard[], size: number): boolean {
  if (size > 13) return false;
  const suit = naturals[0]!.suit;
  if (naturals.some((c) => c.suit !== suit)) return false;

  const tryRanks = (ranks: number[]) => {
    if (new Set(ranks).size !== ranks.length) return false;
    const span = Math.max(...ranks) - Math.min(...ranks) + 1;
    return span <= size; // jokers fill the gaps and extend the ends
  };
  const low = naturals.map((c) => c.rank as number);
  const high = naturals.map((c) => (c.rank === 1 ? 14 : c.rank));
  return tryRanks(low) || tryRanks(high);
}

/** R12: 3 or 4 cards of one rank, every natural card a different suit; jokers fill the rest. */
function isSet(naturals: readonly NormalCard[], size: number): boolean {
  if (size < 3 || size > 4) return false;
  const rank = naturals[0]!.rank;
  if (naturals.some((c) => c.rank !== rank)) return false;
  return new Set(naturals.map((c) => c.suit)).size === naturals.length;
}

/**
 * R8: does this hand contain a pure sequence or a London anywhere? Used to allow
 * looking at the wild joker. Wild-joker cards count as themselves here.
 */
export function hasPureMeld(hand: readonly Card[]): boolean {
  const naturals = hand.filter((c): c is NormalCard => !isPrintedJoker(c));

  const faces = new Map<string, number>();
  for (const c of naturals) {
    const key = `${c.rank}${c.suit}`;
    const count = (faces.get(key) ?? 0) + 1;
    if (count >= 3) return true; // R13 London
    faces.set(key, count);
  }

  for (const suit of ['S', 'H', 'D', 'C'] as const) {
    const ranks = new Set(naturals.filter((c) => c.suit === suit).map((c) => c.rank as number));
    if (ranks.has(1)) ranks.add(14); // ace high for Q-K-A
    for (let start = 1; start <= 12; start++) {
      if (ranks.has(start) && ranks.has(start + 1) && ranks.has(start + 2)) return true; // R10
    }
  }
  return false;
}
