// How the player has grouped their hand (P1). This is UI state, not game state:
// rearranging cards isn't a move, so it never enters the log. Groups are sent only
// with declare or showHand, where the engine checks them again.

import { formedMelds, looseCardOuts, type CardOuts } from '@spicy-rummy/bots';
import { actsAsJoker, cardLabel, cardPoints, checkDeclaration, classifyGroup, countLoserHand, type Card, type CardId, type GroupKind, type MeldContext, type NormalCard, type PlayerView } from '@spicy-rummy/engine';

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

const KIND_ORDER: Record<GroupKind, number> = { pure: 0, london: 0, impure: 1, set: 2, invalid: 3 };

/** A group's highest card for ordering: ace counts high in sets and in runs that reach Q or K. */
function topRank(cards: readonly Card[], ctx: MeldContext): number {
  const normals = cards.filter((c): c is NormalCard => c.kind === 'normal');
  const naturals = normals.filter((c) => !actsAsJoker(c, ctx));
  const ranks = (naturals.length > 0 ? naturals : normals).map((c) => c.rank);
  if (ranks.length === 0) return 0;
  const allSame = ranks.every((r) => r === ranks[0]);
  const aceHigh = allSame || (ranks.some((r) => r >= 12) && !ranks.some((r) => r === 2 || r === 3));
  return Math.max(...ranks.map((r) => (r === 1 && aceHigh ? 14 : r)));
}

/**
 * Default order of groups: pure sequences and Londons first (equal rank), then impure
 * sequences, then sets, then anything that isn't a meld yet. Within a kind, higher cards
 * first. Ties keep the player's order.
 */
export function sortGroups(groups: readonly (readonly CardId[])[], hand: readonly Card[], ctx: MeldContext): CardId[][] {
  return groups
    .map((ids, index) => {
      const cards = cardsOf(ids, hand);
      return { ids: [...ids], index, kind: KIND_ORDER[classifyGroup(cards, ctx)], top: topRank(cards, ctx) };
    })
    .sort((a, b) => a.kind - b.kind || b.top - a.top || a.index - b.index)
    .map((g) => g.ids);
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

// P3 hints during your turn. "Near" means two cards that a third could turn into a meld:
// same rank, or same suit within two ranks. Only used when the Hints house rule is on.

const isNear = (a: Card, b: Card) =>
  a.kind === 'normal' && b.kind === 'normal' && a.id !== b.id && (a.rank === b.rank || (a.suit === b.suit && Math.abs(a.rank - b.rank) <= 2));

/** Why the top open-pile card would help, or null. Uses only what this player can see. */
export function openCardHint(view: PlayerView): string | null {
  const top = view.openPile.at(-1);
  if (!view.setup.rules.hints || !top || view.turn !== view.seat || view.phase !== 'draw') return null;
  if (!view.legal.some((a) => a.type === 'draw' && a.from === 'open')) return null;
  const ctx = view.meldContext;
  if (actsAsJoker(top, ctx)) return 'It is a joker for you.';
  const before = formedMelds(view.hand, ctx);
  const withTop = formedMelds([...view.hand, top], ctx);
  const meld = withTop.groups.find((g) => g.includes(top));
  // It helps if it lands in a meld and more of the hand ends up melded than before.
  if (meld && withTop.groups.flat().length > before.groups.flat().length + 1) {
    return `It completes a meld with ${meld.filter((c) => c !== top).map(cardLabel).join(' ')}.`;
  }
  const partner = before.leftover.find((c) => isNear(c, top));
  return partner ? `It goes with your ${cardLabel(partner)}.` : null;
}

export type DiscardAdvice = {
  /** A near-certain mistake: ask before discarding. */
  readonly confirm: string | null;
  /** Worth knowing, never blocking: shown while the card is selected. */
  readonly note: string | null;
};

const NO_ADVICE: DiscardAdvice = { confirm: null, note: null };
/** How many more outs the selected card needs than your weakest loose card before a note appears. */
const NOTE_MARGIN = 4;

/**
 * P3 discard hint. The game can't know your plan (holding a card to deny the next player,
 * waiting on a joker), so it only stops you for near-certain mistakes and otherwise shows
 * the numbers:
 *
 * - confirm: throwing a joker, or breaking a meld while a card that is in no meld is
 *   available. The message states facts, not a verdict.
 * - note: the card you picked could still join a meld in clearly more ways than your weakest
 *   loose card. Outs count unseen cards that would put a card into a meld, including run
 *   extensions, rearrangements and jokers (looseCardOuts, shared with the hard bot).
 */
export function discardAdvice(view: PlayerView, layout: Layout, cardId: CardId): DiscardAdvice {
  if (!view.setup.rules.hints) return NO_ADVICE;
  const card = view.hand.find((c) => c.id === cardId);
  if (!card) return NO_ADVICE;
  const ctx = view.meldContext;
  const outs = looseCardOuts(view);
  const legal = view.hand.filter((c) => c.id !== view.takenFromOpen && c.id !== cardId);
  // Cards in no meld that aren't jokers: the natural things to throw.
  const loose = legal.filter((c) => outs.has(c.id) && !actsAsJoker(c, ctx));
  // The weakest of them: fewest outs, then most points (it costs most if someone declares).
  const weakest = [...loose].sort((x, y) => outs.get(x.id)!.outs - outs.get(y.id)!.outs || cardPoints(y, ctx) - cardPoints(x, ctx))[0];

  if (actsAsJoker(card, ctx)) {
    return { confirm: `${cardLabel(card)} is a joker for you: it can stand in for any card in a sequence or set`, note: null };
  }

  if (!outs.has(card.id)) {
    // In a meld: yours if you grouped it validly, otherwise the one the solver sees.
    if (!weakest) return NO_ADVICE; // every card is in a meld: something has to go
    const own = layout.groups.find((g) => g.includes(card.id));
    const ownKind = own ? labelGroup(own, view) : 'invalid';
    const meld = ownKind !== 'invalid' ? cardsOf(own!, view.hand) : formedMelds(view.hand, ctx).groups.find((g) => g.includes(card));
    if (!meld) return NO_ADVICE;
    const kind = ownKind !== 'invalid' ? ownKind : classifyGroup(meld, ctx);
    const others = orderGroup(meld, ctx).filter((c) => c !== card).map(cardLabel).join(' ');
    const w = outs.get(weakest.id)!;
    return {
      confirm: `${cardLabel(card)} is in your ${GROUP_LABEL[kind].toLowerCase()} with ${others}. ${cardLabel(weakest)} is in no meld (${describeOuts(w)})`,
      note: null,
    };
  }

  const mine = outs.get(card.id)!;
  if (!weakest || mine.outs - outs.get(weakest.id)!.outs < NOTE_MARGIN) return NO_ADVICE;
  return { confirm: null, note: `${cardLabel(card)}: ${describeOuts(mine)}. ${cardLabel(weakest)}: ${describeOuts(outs.get(weakest.id)!)}` };
}

/** "8 unseen cards would put it in a meld: 7♥, 5♥ or a joker", or "nothing unseen would put it in a meld". */
function describeOuts({ outs, helpers }: CardOuts): string {
  if (outs === 0) return 'no single card would put it in a meld';
  const names = helpers.filter((h) => h.kind === 'normal').map(cardLabel);
  if (helpers.some((h) => h.kind === 'joker')) names.push('a joker');
  const shown = names.length > 4 ? [...names.slice(0, 4), '…'] : names;
  return `${outs} unseen card${outs === 1 ? '' : 's'} would put it in a meld (${shown.join(', ')})`;
}

export type ShownGroup = { readonly label: string; readonly cards: readonly Card[] };

/**
 * How to lay out a hand from a deal that was called off (R16 redeal, R20 void), so players see
 * what they had: the doubles behind a redeal grouped together, then any melds the rest of the
 * hand already formed (the ones you might regret losing), then the leftover cards.
 */
export function calledOffLayout(hand: readonly Card[], ctx: MeldContext, showDoubles: boolean): { groups: ShownGroup[]; rest: Card[] } {
  const groups: ShownGroup[] = [];
  let remaining = [...hand];
  if (showDoubles) {
    const byFace = new Map<string, Card[]>();
    for (const c of remaining) if (c.kind === 'normal') byFace.set(`${c.rank}${c.suit}`, [...(byFace.get(`${c.rank}${c.suit}`) ?? []), c]);
    const doubles = [...byFace.values()].filter((cards) => cards.length === 2); // a London (three) isn't a double (R16)
    const order = sortCards(doubles.map((pair) => pair[0]!));
    doubles.sort((a, b) => order.indexOf(a[0]!) - order.indexOf(b[0]!));
    for (const pair of doubles) groups.push({ label: 'Double', cards: pair });
    const used = new Set(doubles.flat().map((c) => c.id));
    remaining = remaining.filter((c) => !used.has(c.id));
  }
  const formed = formedMelds(remaining, ctx);
  formed.groups.forEach((g, i) => groups.push({ label: `${GROUP_LABEL[formed.kinds[i]!]}, lost to the redeal`, cards: orderGroup(g, ctx) }));
  return { groups, rest: sortCards(formed.leftover) };
}
