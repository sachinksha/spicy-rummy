// Exact hand arrangement. Finds the grouping of a hand that leaves the fewest points
// under R26, and whether a 14-card hand can declare under R22.
//
// 1. Enumerate every valid meld in the hand. Subsets are built card by card and pruned
//    as soon as the natural cards can't share a suit (sequence) or a rank (set/London).
// 2. Search disjoint combinations of melds, processing cards in order: the lowest
//    undecided card is either left unmelded or placed in a meld whose lowest card it is.
//    A branch is cut when even melding every remaining card couldn't beat the best so far.

import { actsAsJoker, cardPoints, classifyGroup, countsAsPure, isSequence, type Card, type CardId, type GroupKind, type MeldContext } from '@spicy-rummy/engine';

type Meld = { readonly mask: number; readonly cards: Card[]; readonly kind: GroupKind; readonly points: number };

export type Solution = {
  readonly groups: Card[][];
  readonly leftover: Card[];
  /** Card points that would count against this hand under R26, before the cap. */
  readonly points: number;
};

/** Every valid meld among `cards`, as bitmasks over their indexes. */
function enumerateMelds(cards: readonly Card[], ctx: MeldContext): Meld[] {
  const melds: Meld[] = [];
  const n = cards.length;
  const flexible = cards.map((c) => actsAsJoker(c, ctx));
  const points = cards.map((c) => cardPoints(c, ctx));

  // suit/rank: the common suit/rank of the fixed natural cards so far (undefined = none yet, null = mixed).
  const extend = (start: number, mask: number, size: number, suit: string | null | undefined, rank: number | null | undefined, pts: number) => {
    if (size >= 3) {
      const subset = cards.filter((_, i) => mask & (1 << i));
      const kind = classifyGroup(subset, ctx);
      if (kind !== 'invalid') melds.push({ mask, cards: subset, kind, points: pts });
    }
    for (let i = start; i < n; i++) {
      const card = cards[i]!;
      let nextSuit = suit;
      let nextRank = rank;
      // A wild card may also play as itself, so only printed jokers are ignored for pruning;
      // wild cards are tracked but can't break compatibility on their own.
      if (card.kind === 'normal' && !flexible[i]) {
        nextSuit = suit === undefined ? card.suit : suit === card.suit ? suit : null;
        nextRank = rank === undefined ? card.rank : rank === card.rank ? rank : null;
      }
      if (nextSuit === null && nextRank === null) continue; // can't be a sequence, set or London
      if (nextSuit === null && size + 1 > 4) continue; // sets have at most 4 cards
      if (size + 1 > 13) continue;
      extend(i + 1, mask | (1 << i), size + 1, nextSuit, nextRank, pts + points[i]!);
    }
  };
  extend(0, 0, 0, undefined, undefined, 0);
  return melds;
}

/**
 * Searches disjoint meld combinations. With `requireAll`, every card must be melded
 * (for declaring); otherwise cards may be left over. Returns the combination that
 * protects the most points while meeting R22 (a pure sequence and a second sequence).
 */
function searchCovers(cards: readonly Card[], melds: readonly Meld[], points: readonly number[], requireAll: boolean, needR22 = true): Meld[] | null {
  const n = cards.length;
  const byLowest: Meld[][] = Array.from({ length: n }, () => []);
  for (const m of melds) byLowest[31 - Math.clz32(m.mask & -m.mask)]!.push(m);
  // Try bigger, higher-value melds first so good answers are found early and prune more.
  for (const list of byLowest) list.sort((a, b) => b.points - a.points || b.cards.length - a.cards.length);

  let best: Meld[] | null = null;
  let bestCovered = -1;
  const chosen: Meld[] = [];

  const dfs = (i: number, used: number, covered: number, pure: number, sequences: number) => {
    while (i < n && used & (1 << i)) i++;
    if (i === n) {
      if ((!needR22 || (pure >= 1 && sequences >= 2)) && covered > bestCovered) {
        best = [...chosen];
        bestCovered = covered;
      }
      return;
    }
    // Bound: even melding every unused card from i on can't beat the best so far.
    let remaining = 0;
    for (let j = i; j < n; j++) if (!(used & (1 << j))) remaining += points[j]!;
    if (covered + remaining <= bestCovered && !(requireAll && best === null)) return;

    for (const m of byLowest[i]!) {
      if (m.mask & used) continue;
      chosen.push(m);
      dfs(i + 1, used | m.mask, covered + m.points, pure + (countsAsPure(m.kind) ? 1 : 0), sequences + (isSequence(m.kind) ? 1 : 0));
      chosen.pop();
      if (requireAll && best !== null) return; // any full cover will do for a declaration
    }
    if (!requireAll) dfs(i + 1, used | (1 << i), covered, pure, sequences); // leave card i unmelded
  };
  dfs(0, 0, 0, 0, 0);
  return best;
}

/** The grouping of `hand` with the fewest points under R26 (before the cap). */
export function bestArrangement(hand: readonly Card[], ctx: MeldContext): Solution {
  const cards = [...hand];
  const points = cards.map((c) => cardPoints(c, ctx));
  const total = points.reduce((a, b) => a + b, 0);
  const melds = enumerateMelds(cards, ctx);

  // Case 1: a pure sequence and a second sequence; every melded card is protected.
  const full = searchCovers(cards, melds, points, false);
  const fullProtected = full ? full.reduce((s, m) => s + m.points, 0) : -1;

  // Case 2: a pure sequence alone protects only itself (R26).
  const pureOnly = melds.filter((m) => countsAsPure(m.kind)).sort((a, b) => b.points - a.points)[0];
  const pureProtected = pureOnly ? pureOnly.points : -1;

  let groups: Meld[] = [];
  if (full && fullProtected >= pureProtected) groups = full;
  else if (pureOnly) groups = [pureOnly];

  // With no pure sequence every card counts, so groups don't matter (case 3).
  const covered = groups.reduce((m, g) => m | g.mask, 0);
  const protectedPoints = Math.max(fullProtected, pureProtected, 0);
  return {
    groups: groups.map((g) => g.cards),
    leftover: cards.filter((_, i) => !(covered & (1 << i))),
    points: total - protectedPoints,
  };
}

/**
 * Looks for a winning declaration in a 14-card hand: some card on the finish slot and
 * the other 13 all in melds that pass R22. Exact: returns null only if none exists.
 * Prefers putting the highest-value card on the finish slot.
 */
export function solveDeclaration(hand: readonly Card[], ctx: MeldContext): { finish: CardId; groups: CardId[][] } | null {
  const cards = [...hand];
  const melds = enumerateMelds(cards, ctx);
  const order = cards.map((c, i) => ({ c, i })).sort((a, b) => cardPoints(b.c, ctx) - cardPoints(a.c, ctx));

  for (const { c: finish, i: finishIndex } of order) {
    const rest = cards.filter((_, i) => i !== finishIndex);
    // Re-index melds that avoid the finish card onto the 13 remaining cards.
    const remap = (mask: number) => {
      let out = 0;
      for (let i = 0, j = 0; i < cards.length; i++) {
        if (i === finishIndex) continue;
        if (mask & (1 << i)) out |= 1 << j;
        j++;
      }
      return out;
    };
    const restMelds = melds.filter((m) => !(m.mask & (1 << finishIndex))).map((m) => ({ ...m, mask: remap(m.mask) }));
    const cover = searchCovers(rest, restMelds, rest.map((r) => cardPoints(r, ctx)), true);
    if (cover) return { finish: finish.id, groups: cover.map((m) => m.cards.map((card) => card.id)) };
  }
  return null;
}

/**
 * The melds already formed in a hand, whether or not they protect points yet (bots use this
 * to judge a hand's shape mid-deal). Leaves out the R22/R26 conditions and keeps the most
 * points in melds.
 */
export function formedMelds(hand: readonly Card[], ctx: MeldContext): { groups: Card[][]; leftover: Card[]; kinds: GroupKind[] } {
  const cards = [...hand];
  const points = cards.map((c) => cardPoints(c, ctx));
  const cover = searchCovers(cards, enumerateMelds(cards, ctx), points, false, false) ?? [];
  const covered = cover.reduce((m, g) => m | g.mask, 0);
  return { groups: cover.map((m) => m.cards), leftover: cards.filter((_, i) => !(covered & (1 << i))), kinds: cover.map((m) => m.kind) };
}
