// Greedy hand arrangement: finds melds in a hand. Used by bots to decide when to
// declare and what to show (R24), and by the UI's "Auto-arrange" button.
// Greedy, not optimal: it takes pure sequences first, then Londons, sets and
// joker melds. Milestone 5 can replace it with a search.

import {
  actsAsJoker,
  checkDeclaration,
  classifyGroup,
  isPrintedJoker,
  type Card,
  type CardId,
  type MeldContext,
  type NormalCard,
} from '@my-rummy/engine';

export type Arrangement = { readonly groups: Card[][]; readonly leftover: Card[] };

const highRank = (c: NormalCard) => (c.rank === 1 ? 14 : c.rank);

export function arrangeHand(hand: readonly Card[], ctx: MeldContext): Arrangement {
  let pool = [...hand];
  const groups: Card[][] = [];
  const take = (cards: Card[]) => {
    const ids = new Set(cards.map((c) => c.id));
    pool = pool.filter((c) => !ids.has(c.id));
    groups.push(cards);
  };

  // 1. Pure sequences (R10): longest runs per suit, ace low or high. Wild cards play as themselves.
  for (;;) {
    const run = longestPureRun(pool);
    if (!run) break;
    take(run);
  }

  // 2. Londons (R13): three identical cards.
  for (;;) {
    const naturals = pool.filter((c): c is NormalCard => c.kind === 'normal');
    const triple = naturals.map((c) => naturals.filter((d) => d.rank === c.rank && d.suit === c.suit)).find((g) => g.length >= 3);
    if (!triple) break;
    take(triple.slice(0, 3));
  }

  // 3. Natural sets (R12): one of each suit, 3 or 4 cards. Keep jokers out of it.
  for (;;) {
    const set = bestNaturalSet(pool.filter((c) => !actsAsJoker(c, ctx)));
    if (!set) break;
    take(set);
  }

  // 4. Joker melds: a pair that needs one card, plus a joker (R11, R12).
  for (;;) {
    const jokers = pool.filter((c) => actsAsJoker(c, ctx));
    if (jokers.length === 0) break;
    const pair = bestJokerPair(pool.filter((c) => !actsAsJoker(c, ctx)), ctx, jokers[0]!);
    if (!pair) break;
    take([...pair, jokers[0]!]);
  }

  // 5. Leftover jokers join any meld that stays valid with them.
  for (const joker of pool.filter((c) => actsAsJoker(c, ctx))) {
    const target = groups.find((g) => classifyGroup([...g, joker], ctx) !== 'invalid' && classifyGroup(g, ctx) !== 'pure' && classifyGroup(g, ctx) !== 'london');
    if (target) {
      target.push(joker);
      pool = pool.filter((c) => c.id !== joker.id);
    }
  }

  return { groups, leftover: pool };
}

function longestPureRun(pool: readonly Card[]): NormalCard[] | null {
  let best: NormalCard[] | null = null;
  for (const suit of ['S', 'H', 'D', 'C'] as const) {
    const bySuit = pool.filter((c): c is NormalCard => c.kind === 'normal' && c.suit === suit);
    for (const value of [(c: NormalCard) => c.rank as number, highRank]) {
      const byValue = new Map<number, NormalCard>();
      for (const c of bySuit) if (!byValue.has(value(c))) byValue.set(value(c), c);
      const values = [...byValue.keys()].sort((a, b) => a - b);
      let run: NormalCard[] = [];
      for (let i = 0; i < values.length; i++) {
        if (i > 0 && values[i] !== values[i - 1]! + 1) run = [];
        run.push(byValue.get(values[i]!)!);
        if (run.length >= 3 && (!best || run.length > best.length)) best = [...run];
      }
    }
  }
  return best;
}

function bestNaturalSet(pool: readonly Card[]): NormalCard[] | null {
  const naturals = pool.filter((c): c is NormalCard => c.kind === 'normal');
  let best: NormalCard[] | null = null;
  for (let rank = 1; rank <= 13; rank++) {
    const bySuit = new Map<string, NormalCard>();
    for (const c of naturals) if (c.rank === rank && !bySuit.has(c.suit)) bySuit.set(c.suit, c);
    if (bySuit.size >= 3 && (!best || bySuit.size > best.length)) best = [...bySuit.values()];
  }
  return best;
}

/** Two natural cards that become a valid meld with one joker; prefers sequences, which help R22. */
function bestJokerPair(pool: readonly Card[], ctx: MeldContext, joker: Card): Card[] | null {
  const naturals = pool.filter((c) => !isPrintedJoker(c));
  let setPair: Card[] | null = null;
  for (let i = 0; i < naturals.length; i++) {
    for (let j = i + 1; j < naturals.length; j++) {
      const kind = classifyGroup([naturals[i]!, naturals[j]!, joker], ctx);
      if (kind === 'impure') return [naturals[i]!, naturals[j]!];
      if (kind === 'set' && !setPair) setPair = [naturals[i]!, naturals[j]!];
    }
  }
  return setPair;
}

/**
 * Looks for a winning declaration in a 14-card hand: some card on the finish slot and
 * the other 13 arranged into melds that pass R22. Returns null if greedy arrangement finds none.
 */
export function findDeclaration(hand: readonly Card[], ctx: MeldContext): { finish: CardId; groups: CardId[][] } | null {
  for (const finish of hand) {
    const rest = hand.filter((c) => c.id !== finish.id);
    const { groups, leftover } = arrangeHand(rest, ctx);
    if (leftover.length === 0 && checkDeclaration(groups, ctx).valid) {
      return { finish: finish.id, groups: groups.map((g) => g.map((c) => c.id)) };
    }
  }
  return null;
}
