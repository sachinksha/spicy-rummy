import { cardLabel, DEFAULT_HOUSE_RULES, newGame, parseCards, viewFor, type PlayerView } from '@my-rummy/engine';
import { describe, expect, it } from 'vitest';
import { declareStatus, labelGroup, moveCards, moveToGroup, orderGroup, reconcile, removeFromGroups } from './handLayout.ts';

/** A view where seat 0 holds `hand` and is in `phase` on their own turn. */
function viewWith(hand: string, phase: 'draw' | 'discard' = 'discard'): PlayerView {
  const g = newGame({ players: 2, deals: 2, rules: DEFAULT_HOUSE_RULES }, 'layout');
  const cards = parseCards(hand, 500);
  return viewFor({ ...g, deal: { ...g.deal, hands: [cards, g.deal.hands[1]!], turn: 0, phase } }, 0);
}

describe('reconcile', () => {
  it('drops cards that left the hand and puts new cards in the ungrouped row', () => {
    const hand = parseCards('2S 3S 4S 9H', 1);
    const layout = reconcile([[1, 2, 3, 99]], hand);
    expect(layout).toEqual({ groups: [[1, 2, 3]], ungrouped: [4] });
  });
});

describe('moveToGroup', () => {
  it('moves cards into a new group, removing them from others and dropping empty groups', () => {
    expect(moveToGroup([[1, 2], [3]], [3], 2)).toEqual([[1, 2], [3]]);
    expect(moveToGroup([[1, 2], [3]], [3, 1], 2)).toEqual([[2], [3, 1]]);
    expect(moveToGroup([[1, 2], [3]], [3], 0)).toEqual([[1, 2, 3]]);
  });
});

describe('P1 group labels', () => {
  it('labels groups with the meld they form', () => {
    const view = viewWith('3H 4H 5H 9C JK JC 7S 7D 7C 2D QS QH QD KD');
    const ids = view.hand.map((c) => c.id);
    expect(labelGroup(ids.slice(0, 3), view)).toBe('pure');
    expect(labelGroup(ids.slice(3, 6), view)).toBe('impure');
    expect(labelGroup(ids.slice(6, 9), view)).toBe('set');
    expect(labelGroup([ids[9]!, ids[10]!, ids[11]!], view)).toBe('invalid');
  });
});

describe('P2 declaration check', () => {
  const HAND = '3H 4H 5H 6H 9C JK JC 7S 7D 7C QS QH QD 2D';
  const groupsOf = (view: PlayerView) => {
    const ids = view.hand.map((c) => c.id);
    return [ids.slice(0, 4), ids.slice(4, 7), ids.slice(7, 10), ids.slice(10, 13)];
  };

  it('is ready when 13 cards form a valid declaration and one card is left for the finish slot', () => {
    const view = viewWith(HAND);
    const status = declareStatus(view, reconcile(groupsOf(view), view.hand));
    expect(status).toMatchObject({ ready: true, finish: view.hand[13]!.id });
  });

  it('is not ready before drawing', () => {
    const view = viewWith(HAND, 'draw');
    expect(declareStatus(view, reconcile(groupsOf(view), view.hand)).ready).toBe(false);
  });

  it('explains why a layout is not a valid declaration (R22)', () => {
    const view = viewWith('3H 4H 5H 6H 9C JK 9S 7S 7D 7C QS QH QD 2D');
    const status = declareStatus(view, reconcile(groupsOf(view), view.hand));
    expect(status.ready).toBe(false);
    expect(status.message).toMatch(/two sequences/);
  });

  it('needs exactly one ungrouped card', () => {
    const view = viewWith(HAND);
    expect(declareStatus(view, reconcile(groupsOf(view).slice(0, 3), view.hand)).ready).toBe(false);
  });
});

describe('orderGroup (sorted groups)', () => {
  const show = (hand: string, wildRank: number | null = null) =>
    orderGroup(parseCards(hand), { wildRank: wildRank as never, knowsWild: wildRank !== null }).map((c) => (c.kind === 'joker' ? 'JK' : cardLabel(c)));

  it('sorts a run low to high', () => expect(show('7H 5H 6H')).toEqual(['5♥', '6♥', '7♥']));
  it('puts a joker in the gap', () => expect(show('8S JK 6S')).toEqual(['6♠', 'JK', '8♠']));
  it('puts the ace after the king in Q-K-A', () => expect(show('AD KD QD')).toEqual(['Q♦', 'K♦', 'A♦']));
  it('keeps a wild card as itself when it fits a pure run', () => expect(show('4C 6C 5C', 5)).toEqual(['4♣', '5♣', '6♣']));
  it('uses a wild card as a joker in the gap otherwise', () => expect(show('9H 5C 7H', 5)).toEqual(['7♥', '5♣', '9♥']));
  it('sorts a set by suit with jokers last', () => expect(show('JK 7D 7S 7H')).toEqual(['7♠', '7♥', '7♦', 'JK']));
});

describe('removeFromGroups', () => {
  it('takes one card out and drops empty groups', () => {
    expect(removeFromGroups([[1, 2, 3], [4]], [2, 4])).toEqual([[1, 3]]);
  });
});

describe('moveCards (drag and drop)', () => {
  const groups = [[1, 2, 3], [4, 5]];
  it('re-arranges within a group', () => expect(moveCards(groups, [3], { kind: 'group', index: 0, position: 0 })).toEqual([[3, 1, 2], [4, 5]]));
  it('moves to a position in another group', () => expect(moveCards(groups, [1], { kind: 'group', index: 1, position: 1 })).toEqual([[2, 3], [4, 1, 5]]));
  it('appends and re-orders when dropped on the group itself', () =>
    expect(moveCards(groups, [1], { kind: 'group', index: 1 }, (ids) => [...ids].sort((a, b) => a - b))).toEqual([[2, 3], [1, 4, 5]]));
  it('moves back to the ungrouped row', () => expect(moveCards(groups, [4, 5], { kind: 'ungrouped' })).toEqual([[1, 2, 3]]));
  it('starts a new group', () => expect(moveCards(groups, [2, 6], { kind: 'new' })).toEqual([[1, 3], [4, 5], [2, 6]]));
  it('moves several selected cards together', () => expect(moveCards(groups, [1, 4], { kind: 'group', index: 1, position: 2 })).toEqual([[2, 3], [5, 1, 4]]));
});
