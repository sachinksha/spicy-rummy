// Actions within one deal. Rulebook: R8 (seeing the wild joker), R18 (draw), R19 (discard),
// R20 (stock runs out), R21–R24 (declaring and showing), P4 (undo discard).
//
// Two pure functions:
//   legalDealActions(deal, seat) → what that seat may do now
//   applyDealAction(deal, action) → the next deal state, or the rule that blocks the move
// R16 (redeal for three doubles), R17 (drops).

import type { Card, CardId } from './cards.ts';
import { checkDeclaration } from './declaration.ts';
import { hasPureMeld } from './melds.ts';
import { meldContextFor, nextActiveSeat, type DealState, type Seat } from './deal.ts';
import { createRng, shuffle } from './rng.ts';

export type DealAction =
  | { readonly type: 'draw'; readonly player: Seat; readonly from: 'stock' | 'open' } // R18
  | { readonly type: 'discard'; readonly player: Seat; readonly card: CardId } // R19
  | { readonly type: 'undoDiscard'; readonly player: Seat } // P4
  | { readonly type: 'seeWildJoker'; readonly player: Seat } // R8
  | { readonly type: 'requestRedeal'; readonly player: Seat } // R16
  | { readonly type: 'drop'; readonly player: Seat } // R17
  | { readonly type: 'declare'; readonly player: Seat; readonly finish: CardId; readonly groups: readonly (readonly CardId[])[] } // R21
  | { readonly type: 'showHand'; readonly player: Seat; readonly groups: readonly (readonly CardId[])[] }; // R24

export type RuleError = { readonly rule: string; readonly message: string };

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: RuleError };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (rule: string, message: string): Result<never> => ({ ok: false, error: { rule, message } });

const replaceAt = <T>(items: readonly T[], index: number, value: T): T[] => items.map((v, i) => (i === index ? value : v));

/**
 * Every enumerable action `seat` may take right now. The UI enables buttons from this; bots choose from it.
 * `declare` and `showHand` take free-form groups, so they aren't listed; `applyDealAction` validates them.
 */
export function legalDealActions(deal: DealState, seat: Seat): DealAction[] {
  if (deal.phase === 'over' || deal.phase === 'showing') return [];
  const actions: DealAction[] = [];

  if (deal.undoable?.seat === seat) actions.push({ type: 'undoDiscard', player: seat });
  // R16 needn't wait for the player's turn: only for their first draw.
  if (canRequestRedeal(deal, seat)) actions.push({ type: 'requestRedeal', player: seat });
  if (deal.turn !== seat) return actions;
  if (canSeeWildJoker(deal, seat)) actions.push({ type: 'seeWildJoker', player: seat });

  if (deal.phase === 'draw') {
    actions.push({ type: 'drop', player: seat });
    actions.push({ type: 'draw', player: seat, from: 'stock' });
    if (deal.openPile.length > 0) actions.push({ type: 'draw', player: seat, from: 'open' });
  } else {
    for (const card of deal.hands[seat] ?? []) {
      if (card.id !== deal.takenFromOpen) actions.push({ type: 'discard', player: seat, card: card.id });
    }
  }
  return actions;
}

export function applyDealAction(deal: DealState, action: DealAction): Result<DealState> {
  if (deal.phase === 'over') return fail('deal-over', 'The deal has ended');
  if (action.player < 0 || action.player >= deal.hands.length) return fail('R3', `No player in seat ${action.player}`);

  switch (action.type) {
    case 'draw':
      return draw(deal, action.player, action.from);
    case 'discard':
      return discard(deal, action.player, action.card);
    case 'undoDiscard':
      return undoDiscard(deal, action.player);
    case 'seeWildJoker':
      return seeWildJoker(deal, action.player);
    case 'requestRedeal':
      return requestRedeal(deal, action.player);
    case 'drop':
      return drop(deal, action.player);
    case 'declare':
      return declare(deal, action.player, action.finish, action.groups);
    case 'showHand':
      return showHand(deal, action.player, action.groups);
  }
}

function draw(deal: DealState, seat: Seat, from: 'stock' | 'open'): Result<DealState> {
  if (deal.turn !== seat) return fail('R6', `It's seat ${deal.turn}'s turn`);
  if (deal.phase !== 'draw') return fail('R18', 'You have already drawn this turn; discard a card');

  let { stock, openPile, reshuffles, discards } = deal;
  let taken: Card | undefined;

  if (from === 'stock') {
    if (stock.length === 0) {
      // R20: rebuild the stock once per deal from the open pile, keeping its top card.
      // A second run-out makes the deal void.
      const top = openPile.at(-1);
      const rest = openPile.slice(0, -1);
      if (reshuffles >= 1 || rest.length === 0 || top === undefined) {
        return ok({ ...deal, phase: 'over', undoable: null, outcome: { kind: 'void', rule: 'R20' } });
      }
      stock = shuffle(rest, createRng(`${deal.seed}/reshuffle:${reshuffles}`));
      const back = new Set(rest.map((c) => c.id));
      discards = discards.map((d) => (back.has(d.card.id) && d.takenBy === null ? { ...d, reshuffled: true } : d));
      openPile = [top];
      reshuffles += 1;
    }
    taken = stock.at(-1);
    stock = stock.slice(0, -1);
  } else {
    taken = openPile.at(-1);
    if (!taken) return fail('R18', 'The open pile is empty');
    openPile = openPile.slice(0, -1);
    const index = discards.findLastIndex((d) => d.card.id === taken!.id && d.takenBy === null && !d.reshuffled);
    if (index >= 0) discards = discards.map((d, i) => (i === index ? { ...d, takenBy: seat } : d));
  }
  if (!taken) return fail('R18', 'There is no card to draw');

  return ok({
    ...deal,
    stock,
    openPile,
    reshuffles,
    discards,
    hands: replaceAt(deal.hands, seat, [...(deal.hands[seat] ?? []), taken]),
    phase: 'discard',
    takenFromOpen: from === 'open' ? taken.id : null,
    undoable: null, // P4: the previous player's undo window closes once this player acts
    hadTurn: replaceAt(deal.hadTurn, seat, true),
    openPickups: from === 'open' ? [...deal.openPickups, { seat, card: taken }] : deal.openPickups,
  });
}

function discard(deal: DealState, seat: Seat, cardId: CardId): Result<DealState> {
  if (deal.turn !== seat) return fail('R6', `It's seat ${deal.turn}'s turn`);
  if (deal.phase !== 'discard') return fail('R18', 'Draw a card before discarding');
  if (cardId === deal.takenFromOpen) return fail('R19', "You can't discard the card you just took from the open pile");

  const hand = deal.hands[seat] ?? [];
  const card = hand.find((c) => c.id === cardId);
  if (!card) return fail('R19', "That card isn't in your hand");

  return ok({
    ...deal,
    hands: replaceAt(deal.hands, seat, hand.filter((c) => c.id !== cardId)),
    openPile: [...deal.openPile, card],
    discards: [...deal.discards, { card, seat, takenBy: null, sawWildJoker: deal.sawWildJoker[seat] ?? false, reshuffled: false }],
    turn: nextActiveSeat(deal, seat),
    phase: 'draw',
    takenFromOpen: null,
    undoable: { seat, card: cardId, takenFromOpen: deal.takenFromOpen },
  });
}

function undoDiscard(deal: DealState, seat: Seat): Result<DealState> {
  const undo = deal.undoable;
  if (!undo || undo.seat !== seat) return fail('P4', 'There is no discard of yours to undo');

  const card = deal.openPile.at(-1);
  if (!card || card.id !== undo.card) return fail('P4', 'The discarded card is no longer on top of the open pile');

  return ok({
    ...deal,
    hands: replaceAt(deal.hands, seat, [...(deal.hands[seat] ?? []), card]),
    openPile: deal.openPile.slice(0, -1),
    discards: deal.discards.slice(0, -1),
    turn: seat,
    phase: 'discard',
    takenFromOpen: undo.takenFromOpen, // R19 still applies after an undo
    undoable: null,
  });
}

/** R8: on their turn, a player holding a pure sequence or a London may look at the hidden wild joker. */
function canSeeWildJoker(deal: DealState, seat: Seat): boolean {
  return (
    deal.turn === seat &&
    (deal.phase === 'draw' || deal.phase === 'discard') &&
    deal.wildJoker !== null &&
    !deal.sawWildJoker[seat] &&
    hasPureMeld(deal.hands[seat] ?? [])
  );
}

function seeWildJoker(deal: DealState, seat: Seat): Result<DealState> {
  if (deal.turn !== seat) return fail('R8', 'You can only look at the wild joker on your turn');
  if (deal.phase !== 'draw' && deal.phase !== 'discard') return fail('R8', 'The wild joker can only be seen during play');
  if (deal.wildJoker === null) return fail('R7', 'There is no wild joker this deal');
  if (deal.sawWildJoker[seat]) return fail('R8', 'You have already seen the wild joker');
  if (!hasPureMeld(deal.hands[seat] ?? [])) return fail('R8', 'You need a pure sequence or a London to look at the wild joker');
  // Looking is an action, so it closes the previous player's undo window (P4).
  return ok({ ...deal, sawWildJoker: replaceAt(deal.sawWildJoker, seat, true), undoable: null });
}

/**
 * Checks that `groups` use only cards from `hand`, each at most once (R15).
 * Returns the cards per group, or the error.
 */
function resolveGroups(hand: readonly Card[], groups: readonly (readonly CardId[])[]): Result<Card[][]> {
  const byId = new Map(hand.map((c) => [c.id, c]));
  const used = new Set<CardId>();
  const resolved: Card[][] = [];
  for (const group of groups) {
    const cards: Card[] = [];
    for (const id of group) {
      const card = byId.get(id);
      if (!card) return fail('R21', `Card ${id} isn't in your hand`);
      if (used.has(id)) return fail('R15', 'A card can only be in one meld');
      used.add(id);
      cards.push(card);
    }
    resolved.push(cards);
  }
  return ok(resolved);
}

function declare(deal: DealState, seat: Seat, finishId: CardId, groups: readonly (readonly CardId[])[]): Result<DealState> {
  if (deal.turn !== seat) return fail('R6', `It's seat ${deal.turn}'s turn`);
  if (deal.phase !== 'discard') return fail('R21', 'You can only declare after drawing');

  const hand = deal.hands[seat] ?? [];
  const finish = hand.find((c) => c.id === finishId);
  if (!finish) return fail('R21', "The finish card isn't in your hand");
  const rest = hand.filter((c) => c.id !== finishId);

  const resolved = resolveGroups(rest, groups);
  if (!resolved.ok) return resolved;
  const covered = resolved.value.reduce((n, g) => n + g.length, 0);
  if (covered !== rest.length) return fail('R21', `All ${rest.length} cards must be in melds; ${covered} are`);

  const check = checkDeclaration(resolved.value, meldContextFor(deal, seat));
  const declared = {
    ...deal,
    hands: replaceAt(deal.hands, seat, rest),
    finishSlot: finish,
    declaration: { seat, groups },
    takenFromOpen: null,
    undoable: null,
  };

  // R23: the game doesn't block a wrong declaration; it ends the deal at once.
  if (!check.valid) return ok({ ...declared, phase: 'over', outcome: { kind: 'wrong-declaration', seat } });
  // Dropped players have nothing to show (R17), so they count as shown.
  const shown = deal.shown.map((s, i) => (i === seat ? groups : deal.dropped[i] !== null ? [] : s));
  return ok({ ...declared, phase: 'showing', shown });
}

/**
 * R17: a player may leave the deal at the start of their turn, before drawing.
 * Before their first draw it is a first drop (20 points), later a middle drop (40). Their cards
 * are out of play and stay hidden. If only one player is left, that player wins the deal.
 */
function drop(deal: DealState, seat: Seat): Result<DealState> {
  if (deal.turn !== seat) return fail('R6', `It's seat ${deal.turn}'s turn`);
  if (deal.phase !== 'draw') return fail('R17', 'You can only drop at the start of your turn, before drawing');

  const dropped = replaceAt(deal.dropped, seat, deal.hadTurn[seat] ? 'middle' : 'first');
  const left = dropped.flatMap((d, s) => (d === null ? [s] : []));
  const base = { ...deal, dropped, undoable: null, takenFromOpen: null };
  if (left.length === 1) return ok({ ...base, phase: 'over', outcome: { kind: 'others-dropped', winner: left[0]! } });
  return ok({ ...base, turn: nextActiveSeat(base, seat), phase: 'draw' });
}

/** R24: after a valid declaration, every other player arranges what melds they can and shows. */
function showHand(deal: DealState, seat: Seat, groups: readonly (readonly CardId[])[]): Result<DealState> {
  if (deal.phase !== 'showing' || !deal.declaration) return fail('R24', 'Hands are shown only after a valid declaration');
  if (deal.shown[seat] !== null) return fail('R24', 'You have already shown your hand');

  const resolved = resolveGroups(deal.hands[seat] ?? [], groups);
  if (!resolved.ok) return resolved;

  const shown = replaceAt(deal.shown, seat, groups);
  const everyoneShown = shown.every((s) => s !== null);
  return ok({
    ...deal,
    shown,
    ...(everyoneShown ? { phase: 'over' as const, outcome: { kind: 'declared' as const, winner: deal.declaration.seat } } : {}),
  });
}

/**
 * R16: a double is two identical cards (same rank and suit). A London (three identical)
 * and a pair of printed jokers don't count.
 */
export function countDoubles(hand: readonly Card[]): number {
  const faces = new Map<string, number>();
  for (const c of hand) if (c.kind === 'normal') faces.set(`${c.rank}${c.suit}`, (faces.get(`${c.rank}${c.suit}`) ?? 0) + 1);
  return [...faces.values()].filter((n) => n === 2).length;
}

/**
 * R16: 3 decks only (3–6 players), with three or more doubles, any time before the player's own
 * first draw: on their turn or not, so nobody waits for a seat far round the table to void the deal.
 */
function redealBlocker(deal: DealState, seat: Seat): RuleError | null {
  if (deal.phase !== 'draw' && deal.phase !== 'discard') return { rule: 'R16', message: 'A redeal can only be asked for while the deal is being played' };
  if (deal.hadTurn[seat]) return { rule: 'R16', message: 'A redeal can only be asked for before your first draw' };
  if (deal.dropped[seat] !== null) return { rule: 'R16', message: 'You have dropped out of this deal' };
  if (deal.decks < 3) return { rule: 'R16', message: 'Redeals are only for games with 3 decks (3–6 players)' };
  if (countDoubles(deal.hands[seat] ?? []) < 3) return { rule: 'R16', message: 'A redeal needs three doubles in your starting hand' };
  return null;
}

const canRequestRedeal = (deal: DealState, seat: Seat) => redealBlocker(deal, seat) === null;

function requestRedeal(deal: DealState, seat: Seat): Result<DealState> {
  const blocker = redealBlocker(deal, seat);
  if (blocker) return { ok: false, error: blocker };
  // The deal is void (as in R20); the game layer redeals with the same dealer.
  return ok({ ...deal, phase: 'over', undoable: null, outcome: { kind: 'void', rule: 'R16', seat } });
}
