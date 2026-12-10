import { describe, expect, it } from 'vitest';
import { parseCards, type Card, type CardId, type NormalCard } from './cards.ts';
import { startDeal, type DealState } from './deal.ts';
import { DEFAULT_HOUSE_RULES, type HouseRules } from './rules.ts';
import { applyDealAction, legalDealActions, type DealAction, type Result } from './turn.ts';

/**
 * A 3-player deal where seat 1 holds `hand` (14 cards, already drawn) and is to discard or declare.
 * Seats 0 and 2 hold `others`. Cards are rigged, so card conservation doesn't hold here.
 */
function rigged(hand: string, opts: { others?: string; rules?: Partial<HouseRules>; wild?: string; phase?: 'draw' | 'discard' } = {}): DealState {
  const base = startDeal({ players: 3, deals: 3, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds: false, ...opts.rules } }, 'declare-tests', 1, 0);
  const others = opts.others ?? '2C 4D 6S 8H 10C QD KS 3H 5C 7D 9S JH AC';
  return {
    ...base,
    hands: [parseCards(others, 100), parseCards(hand, 200), parseCards(others, 300)],
    phase: opts.phase ?? 'discard',
    turn: 1,
    wildJoker: opts.wild ? (parseCards(opts.wild, 900)[0] as NormalCard) : null,
  };
}

/** Card ids from seat 1's hand, by label order in the hand string. */
const ids = (deal: DealState, seat: number, ...indexes: number[]): CardId[] => indexes.map((i) => deal.hands[seat]![i]!.id);
const handOf = (deal: DealState, seat: number): readonly Card[] => deal.hands[seat]!;

function must(result: Result<DealState>): DealState {
  if (!result.ok) throw new Error(`${result.error.rule}: ${result.error.message}`);
  return result.value;
}
const ruleOf = (result: Result<DealState>) => (result.ok ? 'ok' : result.error.rule);

// 3H 4H 5H 6H | 9C JK JC | 7S 7D 7C | QS QH QD | finish: 2D
const WINNING = '3H 4H 5H 6H 9C JK JC 7S 7D 7C QS QH QD 2D';
const winningGroups = (deal: DealState) => [ids(deal, 1, 0, 1, 2, 3), ids(deal, 1, 4, 5, 6), ids(deal, 1, 7, 8, 9), ids(deal, 1, 10, 11, 12)];
const declareWinning = (deal: DealState): DealAction => ({ type: 'declare', player: 1, finish: ids(deal, 1, 13)[0]!, groups: winningGroups(deal) });

describe('R21 how to declare', () => {
  it('puts the 14th card on the finish slot and moves to showing hands', () => {
    const deal = rigged(WINNING);
    const after = must(applyDealAction(deal, declareWinning(deal)));
    expect(after.phase).toBe('showing');
    expect(after.finishSlot?.id).toBe(ids(deal, 1, 13)[0]);
    expect(after.hands[1]).toHaveLength(13);
    expect(after.declaration?.seat).toBe(1);
  });

  it('is only possible after drawing', () => {
    const deal = rigged(WINNING, { phase: 'draw' });
    expect(ruleOf(applyDealAction(deal, declareWinning(deal)))).toBe('R21');
  });

  it('requires all 13 remaining cards to be in melds', () => {
    const deal = rigged(WINNING);
    const groups = winningGroups(deal).slice(0, 3);
    expect(ruleOf(applyDealAction(deal, { type: 'declare', player: 1, finish: ids(deal, 1, 13)[0]!, groups }))).toBe('R21');
  });

  it('blocks an invalid declaration when classic declarations is off (P2)', () => {
    // No pure sequence: 3H JK 5H 6H is impure.
    const deal = rigged('3H JK 5H 6H 9C JK JC 7S 7D 7C QS QH QD 2D', { rules: { classicDeclarations: false } });
    expect(ruleOf(applyDealAction(deal, declareWinning(deal)))).toBe('R22');
    expect(deal.phase).toBe('discard');
  });

  it('allows the card just taken from the open pile as the finish card', () => {
    const deal = { ...rigged(WINNING), takenFromOpen: ids(rigged(WINNING), 1, 13)[0]! };
    expect(ruleOf(applyDealAction(deal, declareWinning(deal)))).toBe('ok');
  });
});

describe('R15 one meld per card', () => {
  it('rejects a card used in two groups', () => {
    const deal = rigged(WINNING);
    const groups = winningGroups(deal);
    groups[3] = [...groups[3]!.slice(0, 2), groups[0]![0]!];
    expect(ruleOf(applyDealAction(deal, { type: 'declare', player: 1, finish: ids(deal, 1, 13)[0]!, groups }))).toBe('R15');
  });
});

describe('R23 wrong declaration (classic mode)', () => {
  it('ends the deal with a wrong-declaration outcome instead of blocking', () => {
    const deal = rigged('3H JK 5H 6H 9C JK JC 7S 7D 7C QS QH QD 2D'); // classic declarations is the default
    const after = must(applyDealAction(deal, declareWinning(deal)));
    expect(after.phase).toBe('over');
    expect(after.outcome).toEqual({ kind: 'wrong-declaration', seat: 1 });
  });
});

describe('R24 after a valid declaration', () => {
  const declared = () => {
    const deal = rigged(WINNING);
    return must(applyDealAction(deal, declareWinning(deal)));
  };

  it('lets each other player show their groups, then ends the deal', () => {
    let deal = declared();
    expect(legalDealActions(deal, 0)).toEqual([]);
    deal = must(applyDealAction(deal, { type: 'showHand', player: 0, groups: [] }));
    expect(deal.phase).toBe('showing');
    deal = must(applyDealAction(deal, { type: 'showHand', player: 2, groups: [] }));
    expect(deal.phase).toBe('over');
    expect(deal.outcome).toEqual({ kind: 'declared', winner: 1 });
  });

  it('accepts partial groups; unmelded cards are counted later', () => {
    const deal = declared();
    const hand = handOf(deal, 0);
    expect(ruleOf(applyDealAction(deal, { type: 'showHand', player: 0, groups: [[hand[0]!.id, hand[1]!.id, hand[2]!.id]] }))).toBe('ok');
  });

  it('lets each player show only once, and only their own cards', () => {
    let deal = declared();
    expect(ruleOf(applyDealAction(deal, { type: 'showHand', player: 0, groups: [[handOf(deal, 2)[0]!.id]] }))).toBe('R21');
    deal = must(applyDealAction(deal, { type: 'showHand', player: 0, groups: [] }));
    expect(ruleOf(applyDealAction(deal, { type: 'showHand', player: 0, groups: [] }))).toBe('R24');
  });

  it('is not allowed before a declaration', () => {
    expect(ruleOf(applyDealAction(rigged(WINNING), { type: 'showHand', player: 0, groups: [] }))).toBe('R24');
  });
});

describe('R8 seeing the wild joker', () => {
  // Pure sequence 2S 3S 4S; 9H 5C JH is an impure sequence only if 5s are wild and seen.
  const HAND = '2S 3S 4S 9H 5C JH 7S 7D 7C QS QH QD QC 2D';
  const groups = (deal: DealState) => [ids(deal, 1, 0, 1, 2), ids(deal, 1, 3, 4, 5), ids(deal, 1, 6, 7, 8), ids(deal, 1, 9, 10, 11, 12)];

  it('is offered on your turn when you hold a pure sequence', () => {
    const deal = rigged(HAND, { wild: '5D' });
    expect(legalDealActions(deal, 1)).toContainEqual({ type: 'seeWildJoker', player: 1 });
    expect(legalDealActions(deal, 2)).not.toContainEqual({ type: 'seeWildJoker', player: 2 });
  });

  it('needs a pure sequence or a London', () => {
    const deal = rigged('2S 3S JK 9H 5C JH 7S 7D 7C QS QH QD KD 2D', { wild: '5D' });
    expect(ruleOf(applyDealAction(deal, { type: 'seeWildJoker', player: 1 }))).toBe('R8');
  });

  it('is not possible in a deal without a wild joker (R7)', () => {
    expect(ruleOf(applyDealAction(rigged(HAND), { type: 'seeWildJoker', player: 1 }))).toBe('R7');
  });

  it('turns wild-joker cards into jokers for that player only (R14)', () => {
    const deal = rigged(HAND, { wild: '5D', rules: { classicDeclarations: false } });
    const finish = ids(deal, 1, 13)[0]!;
    // Before looking, 5C is a plain card, so 9H 5C JH is invalid.
    expect(ruleOf(applyDealAction(deal, { type: 'declare', player: 1, finish, groups: groups(deal) }))).toBe('R21');

    const seen = must(applyDealAction(deal, { type: 'seeWildJoker', player: 1 }));
    expect(seen.sawWildJoker).toEqual([false, true, false]);
    expect(ruleOf(applyDealAction(seen, { type: 'declare', player: 1, finish, groups: groups(seen) }))).toBe('ok');
  });

  it('can only be done once', () => {
    const seen = must(applyDealAction(rigged(HAND, { wild: '5D' }), { type: 'seeWildJoker', player: 1 }));
    expect(ruleOf(applyDealAction(seen, { type: 'seeWildJoker', player: 1 }))).toBe('R8');
    expect(legalDealActions(seen, 1)).not.toContainEqual({ type: 'seeWildJoker', player: 1 });
  });
});
