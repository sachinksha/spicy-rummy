// Cards, decks and the shoe. Rulebook: R4 (decks), R5 (rank).

export const SUITS = ['S', 'H', 'D', 'C'] as const;
export type Suit = (typeof SUITS)[number];

/** 1 = ace, 11 = jack, 12 = queen, 13 = king. The ace can play low or high (R5). */
export type Rank = 1 | 2 | 3 | 4 | 5 | 6 | 7 | 8 | 9 | 10 | 11 | 12 | 13;
export const RANKS: readonly Rank[] = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13];

/** Unique across the whole shoe, so two 7♥ from different decks can be told apart (R13, R16). */
export type CardId = number;

export type NormalCard = { readonly id: CardId; readonly kind: 'normal'; readonly rank: Rank; readonly suit: Suit; readonly deck: number };
export type PrintedJoker = { readonly id: CardId; readonly kind: 'joker'; readonly deck: number };
export type Card = NormalCard | PrintedJoker;

export const isPrintedJoker = (card: Card): card is PrintedJoker => card.kind === 'joker';

/** Same rank and suit, ignoring which deck it came from. Used for Londons (R13) and doubles (R16). */
export const sameFace = (a: Card, b: Card): boolean =>
  a.kind === 'normal' && b.kind === 'normal' && a.rank === b.rank && a.suit === b.suit;

export type DeckCount = 1 | 2 | 3;

function checkPlayers(players: number): void {
  if (!Number.isInteger(players) || players < 2 || players > 6) {
    throw new RangeError(`R3: players must be 2 to 6, got ${players}`);
  }
}

/** R4: 2 players use 1 deck, 3–6 players use 3. */
export function decksFor(players: number): 1 | 3 {
  checkPlayers(players);
  return players === 2 ? 1 : 3;
}

/**
 * The deck counts before December 2026: 2 decks for 2–3 players, 3 for 4–6. Games saved
 * then have no `decks` in their setup, and must replay with the shoe they were dealt from.
 */
export function legacyDecksFor(players: number): 2 | 3 {
  checkPlayers(players);
  return players <= 3 ? 2 : 3;
}

/** R4: standard 52-card decks, each with 2 printed jokers, in a fixed (unshuffled) order. */
export function buildShoe(decks: number): Card[] {
  const shoe: Card[] = [];
  let id = 0;
  for (let deck = 0; deck < decks; deck++) {
    for (const suit of SUITS) {
      for (const rank of RANKS) shoe.push({ id: id++, kind: 'normal', rank, suit, deck });
    }
    shoe.push({ id: id++, kind: 'joker', deck }, { id: id++, kind: 'joker', deck });
  }
  return shoe;
}

const RANK_LABEL: Record<Rank, string> = {
  1: 'A', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K',
};
const SUIT_SYMBOL: Record<Suit, string> = { S: '♠', H: '♥', D: '♦', C: '♣' };

/** Short label for logs and tests: "7♥", "10♠", "🃏". */
export function cardLabel(card: Card): string {
  return card.kind === 'joker' ? '🃏' : `${RANK_LABEL[card.rank]}${SUIT_SYMBOL[card.suit]}`;
}

const LABEL_RANK: Record<string, Rank> = Object.fromEntries(
  Object.entries(RANK_LABEL).map(([rank, label]) => [label, Number(rank) as Rank]),
);

/**
 * Parses a test-friendly hand string such as "3H 4H 5H 10S QD JK".
 * "JK" is a printed joker. Ids are assigned in order from `firstId`; deck is 0
 * unless a card repeats, in which case each repeat goes to the next deck.
 */
export function parseCards(text: string, firstId = 1000): Card[] {
  const seen = new Map<string, number>();
  return text.trim().split(/\s+/).filter(Boolean).map((token, i) => {
    const id = firstId + i;
    const deck = seen.get(token) ?? 0;
    seen.set(token, deck + 1);
    if (token === 'JK') return { id, kind: 'joker', deck };
    const rank = LABEL_RANK[token.slice(0, -1)];
    const suit = token.slice(-1) as Suit;
    if (rank === undefined || !SUITS.includes(suit)) throw new Error(`Can't parse card "${token}"`);
    return { id, kind: 'normal', rank, suit, deck };
  });
}
