// How the player has grouped their hand (P1). This is UI state, not game state:
// rearranging cards isn't a move, so it never enters the log. Groups are sent only
// with declare or showHand, where the engine checks them again.

import { checkDeclaration, classifyGroup, countLoserHand, type Card, type CardId, type GroupKind, type PlayerView } from '@my-rummy/engine';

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

/** Moves `ids` into a new group (index = groups.length) or an existing one. */
export function moveToGroup(groups: readonly (readonly CardId[])[], ids: readonly CardId[], target: number): CardId[][] {
  const moving = new Set(ids);
  const stripped = groups.map((g) => g.filter((id) => !moving.has(id)));
  const next = target >= stripped.length ? [...stripped, [...ids]] : stripped.map((g, i) => (i === target ? [...g, ...ids] : g));
  return next.filter((g) => g.length > 0);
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
