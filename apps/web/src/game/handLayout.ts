// How the player has grouped their hand (P1). This is UI state, not game state:
// rearranging cards isn't a move, so it never enters the log. Groups are sent only
// with declare or showHand, where the engine checks them again.

import { actsAsJoker, checkDeclaration, classifyGroup, countLoserHand, type Card, type CardId, type GroupKind, type MeldContext, type NormalCard, type PlayerView } from '@my-rummy/engine';

export type Layout = { readonly groups: readonly (readonly CardId[])[]; readonly ungrouped: readonly CardId[] };

const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 } as const; // alternating colours

/** Sorts by suit, then rank; printed jokers last. */
export function sortCards(cards: readonly Card[]): Card[] {
  return [...cards].sort((a, b) => {
    if (a.kind === 'joker' || b.kind === 'joker') return (a.kind === 'joker' ? 1 : 0) - (b.kind === 'joker' ? 1 : 0);
    return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || a.rank - b.rank;
  });
}

/** Drops cards no longer in hand and puts the rest (including a card just drawn) in a sorted ungrouped row. */
export function reconcile(groups: readonly (readonly CardId[])[], hand: readonly Card[]): Layout {
  const inHand = new Set(hand.map((c) => c.id));
  const kept = groups.map((g) => g.filter((id) => inHand.has(id))).filter((g) => g.length > 0);
  const grouped = new Set(kept.flat());
  return { groups: kept, ungrouped: sortCards(hand.filter((c) => !grouped.has(c.id))).map((c) => c.id) };
}

/**
 * Puts a group's cards in the order a player would lay them down (point 1 of the
 * table feedback): runs low to high with jokers in the gaps, sets by suit. Order is
 * only for display; the engine checks melds as unordered sets.
 */
export function orderGroup(cards: readonly Card[], ctx: MeldContext): Card[] {
  const asRun = (naturals: readonly NormalCard[], jokers: readonly Card[]): Card[] | null => {
    if (naturals.length === 0 || naturals.some((c) => c.suit !== naturals[0]!.suit)) return null;
    // Ace is high (after K) when the run reaches Q or K and has no 2 or 3.
    const aceHigh = naturals.some((c) => c.rank >= 12) && !naturals.some((c) => c.rank === 2 || c.rank === 3);
    const rankOf = (c: NormalCard) => (c.rank === 1 && aceHigh ? 14 : c.rank);
    const sorted = [...naturals].sort((a, b) => rankOf(a) - rankOf(b));
    if (sorted.some((c, i) => i > 0 && rankOf(c) === rankOf(sorted[i - 1]!))) return null; // a repeated rank isn't a run
    const spare = [...jokers];
    const out: Card[] = [sorted[0]!];
    for (let i = 1; i < sorted.length; i++) {
      for (let gap = rankOf(sorted[i]!) - rankOf(sorted[i - 1]!) - 1; gap > 0 && spare.length > 0; gap--) out.push(spare.shift()!);
      out.push(sorted[i]!);
    }
    // Leftover jokers extend the run upward, or downward once it reaches the ace.
    return rankOf(sorted.at(-1)!) >= 14 ? [...spare, ...out] : [...out, ...spare];
  };

  const normals = cards.filter((c): c is NormalCard => c.kind === 'normal');
  const printed = cards.filter((c) => c.kind === 'joker');
  // First read wild cards as themselves (a pure run may use them); then as jokers.
  const run =
    asRun(normals, printed) ??
    asRun(
      normals.filter((c) => !actsAsJoker(c, ctx)),
      [...cards.filter((c) => actsAsJoker(c, ctx) && c.kind === 'normal'), ...printed],
    );
  return run ?? sortCards(cards.filter((c) => !actsAsJoker(c, ctx))).concat(cards.filter((c) => actsAsJoker(c, ctx)));
}

/** Moves `ids` into a new group (index = groups.length) or an existing one. */
export function moveToGroup(groups: readonly (readonly CardId[])[], ids: readonly CardId[], target: number, order?: (ids: CardId[]) => CardId[]): CardId[][] {
  const moving = new Set(ids);
  const stripped = groups.map((g) => g.filter((id) => !moving.has(id)));
  const next = target >= stripped.length ? [...stripped, [...ids]] : stripped.map((g, i) => (i === target ? [...g, ...ids] : g));
  const changed = target >= stripped.length ? next.length - 1 : target;
  return next.map((g, i) => (i === changed && order ? order(g) : g)).filter((g) => g.length > 0);
}

export type DropTarget =
  | { readonly kind: 'group'; readonly index: number; /** Insert before this position; omitted = append and re-order. */ readonly position?: number }
  | { readonly kind: 'ungrouped' }
  | { readonly kind: 'new' };

/**
 * Point 3: drag and drop. Moves `ids` to a group (at a position, or appended and re-ordered
 * with `order`), back to the ungrouped row, or into a new group. Moving within one group
 * just re-arranges it.
 */
export function moveCards(
  groups: readonly (readonly CardId[])[],
  ids: readonly CardId[],
  target: DropTarget,
  order: (ids: CardId[]) => CardId[] = (x) => x,
): CardId[][] {
  const moving = new Set(ids);
  if (target.kind === 'ungrouped') return removeFromGroups(groups, ids);
  if (target.kind === 'new') return [...removeFromGroups(groups, ids), order([...ids])];

  const dest = groups[target.index];
  if (!dest) return [...removeFromGroups(groups, ids), order([...ids])];
  // Position counted among the destination's cards that aren't moving.
  const kept = dest.filter((id) => !moving.has(id));
  let position = target.position;
  if (position !== undefined) {
    const before = dest.slice(0, position).filter((id) => !moving.has(id)).length;
    position = before;
  }
  const placed = position === undefined ? order([...kept, ...ids]) : [...kept.slice(0, position), ...ids, ...kept.slice(position)];
  return groups
    .map((g, i) => (i === target.index ? placed : g.filter((id) => !moving.has(id))))
    .filter((g) => g.length > 0);
}

/** Takes cards out of their groups; they go back to the ungrouped row. */
export function removeFromGroups(groups: readonly (readonly CardId[])[], ids: readonly CardId[]): CardId[][] {
  const out = new Set(ids);
  return groups.map((g) => g.filter((id) => !out.has(id))).filter((g) => g.length > 0);
}

export const GROUP_LABEL: Record<GroupKind, string> = {
  pure: 'Pure sequence',
  london: 'London',
  impure: 'Impure sequence',
  set: 'Set',
  invalid: 'Not a meld',
};

export function cardsOf(ids: readonly CardId[], hand: readonly Card[]): Card[] {
  const byId = new Map(hand.map((c) => [c.id, c]));
  return ids.map((id) => byId.get(id)).filter((c): c is Card => c !== undefined);
}

/** P1: live label for a group, using only what this player knows about the wild joker. */
export function labelGroup(ids: readonly CardId[], view: PlayerView): GroupKind {
  return classifyGroup(cardsOf(ids, view.hand), view.meldContext);
}

export type DeclareStatus = { readonly ready: boolean; readonly finish: CardId | null; readonly message: string };

/**
 * P2: is the current layout a valid declaration? The single ungrouped card goes on the
 * finish slot (R21). In classic mode (R23) Declare is allowed without the check.
 */
export function declareStatus(view: PlayerView, layout: Layout): DeclareStatus {
  const myTurnToDiscard = view.turn === view.seat && view.phase === 'discard';
  if (!myTurnToDiscard) return { ready: false, finish: null, message: 'You can declare after drawing on your turn' };
  if (layout.ungrouped.length !== 1) {
    return { ready: false, finish: null, message: 'Group 13 cards and leave exactly 1 card ungrouped for the finish slot' };
  }
  const finish = layout.ungrouped[0]!;
  if (view.setup.rules.classicDeclarations) return { ready: true, finish, message: 'Classic mode: the game will not check your declaration' };

  const check = checkDeclaration(layout.groups.map((g) => cardsOf(g, view.hand)), view.meldContext);
  return check.valid
    ? { ready: true, finish, message: 'Ready to declare' }
    : { ready: false, finish, message: check.reason };
}

/** Preview of what a loser's hand would cost with the current groups (R26), before the cap. */
export function previewPoints(view: PlayerView, layout: Layout): number {
  return countLoserHand(view.hand, layout.groups, view.meldContext);
}
