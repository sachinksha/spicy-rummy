// Turn actions within one deal. Rulebook: R18 (draw), R19 (discard),
// R20 (stock runs out), P4 (undo discard).
//
// Two pure functions:
//   legalDealActions(deal, seat) → what that seat may do now
//   applyDealAction(deal, action) → the next deal state, or the rule that blocks the move
// Declaring, drops, redeals and seeing the wild joker plug in here later.

import type { Card, CardId } from './cards.ts';
import { nextSeat, type DealState, type Seat } from './deal.ts';
import { createRng, shuffle } from './rng.ts';

export type DealAction =
  | { readonly type: 'draw'; readonly player: Seat; readonly from: 'stock' | 'open' } // R18
  | { readonly type: 'discard'; readonly player: Seat; readonly card: CardId } // R19
  | { readonly type: 'undoDiscard'; readonly player: Seat }; // P4

export type RuleError = { readonly rule: string; readonly message: string };

export type Result<T> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: RuleError };

const ok = <T>(value: T): Result<T> => ({ ok: true, value });
const fail = (rule: string, message: string): Result<never> => ({ ok: false, error: { rule, message } });

const replaceAt = <T>(items: readonly T[], index: number, value: T): T[] => items.map((v, i) => (i === index ? value : v));

/** Every action `seat` may take right now. The UI enables buttons from this; bots choose from it. */
export function legalDealActions(deal: DealState, seat: Seat): DealAction[] {
  if (deal.phase === 'over') return [];
  const actions: DealAction[] = [];

  if (deal.undoable?.seat === seat) actions.push({ type: 'undoDiscard', player: seat });
  if (deal.turn !== seat) return actions;

  if (deal.phase === 'draw') {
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
  }
}

function draw(deal: DealState, seat: Seat, from: 'stock' | 'open'): Result<DealState> {
  if (deal.turn !== seat) return fail('R6', `It's seat ${deal.turn}'s turn`);
  if (deal.phase !== 'draw') return fail('R18', 'You have already drawn this turn; discard a card');

  let { stock, openPile, reshuffles } = deal;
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
      openPile = [top];
      reshuffles += 1;
    }
    taken = stock.at(-1);
    stock = stock.slice(0, -1);
  } else {
    taken = openPile.at(-1);
    if (!taken) return fail('R18', 'The open pile is empty');
    openPile = openPile.slice(0, -1);
  }
  if (!taken) return fail('R18', 'There is no card to draw');

  return ok({
    ...deal,
    stock,
    openPile,
    reshuffles,
    hands: replaceAt(deal.hands, seat, [...(deal.hands[seat] ?? []), taken]),
    phase: 'discard',
    takenFromOpen: from === 'open' ? taken.id : null,
    undoable: null, // P4: the previous player's undo window closes once this player acts
    hadTurn: replaceAt(deal.hadTurn, seat, true),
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
    turn: nextSeat(seat, deal.hands.length),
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
    turn: seat,
    phase: 'discard',
    takenFromOpen: undo.takenFromOpen, // R19 still applies after an undo
    undoable: null,
  });
}
