import { cardLabel, DEFAULT_HOUSE_RULES, newGame, parseCards, viewFor, type PlayerView } from '@spicy-rummy/engine';
import { describe, expect, it } from 'vitest';
import { calledOffLayout, declareStatus, discardWarning, labelGroup, openCardHint, sortGroups, moveCards, moveToGroup, orderGroup, reconcile, removeFromGroups, sameGrouping } from './handLayout.ts';

/** A view where seat 0 holds `hand` and is in `phase` on their own turn. */
function viewWith(hand: string, phase: 'draw' | 'discard' = 'discard', open?: string, hints = true): PlayerView {
  const g = newGame({ players: 3, deals: 3, rules: { ...DEFAULT_HOUSE_RULES, hints } }, 'layout'); // deal 1 of 3: no wild joker
  const cards = parseCards(hand, 500);
  const openPile = open ? parseCards(open, 900) : g.deal.openPile;
  return viewFor({ ...g, setup: { ...g.setup, rules: { ...g.setup.rules, hints } }, deal: { ...g.deal, hands: [cards, g.deal.hands[1]!, g.deal.hands[2]!], turn: 0, phase, openPile } }, 0);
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

  it('does not check the melds: a wrong declaration is the player\'s risk (R23)', () => {
    const view = viewWith('3H 4H 5H 6H 9C JK 9S 7S 7D 7C QS QH QD 2D'); // only one sequence
    const status = declareStatus(view, reconcile(groupsOf(view), view.hand));
    expect(status.ready).toBe(true);
    expect(status.message).toMatch(/costs 80/);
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
  it('puts a same-suit wild card in the gap, not at its own rank', () => expect(show('6D 8D KD', 13)).toEqual(['6♦', 'K♦', '8♦']));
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

describe('P3 turn hints', () => {
  const HAND = '3H 4H 9C 9D KS 2C 6D JS QH 5S 8C 10D AH';

  it('points out an open card that completes a meld', () => {
    expect(openCardHint(viewWith(HAND, 'draw', '5H'))).toMatch(/completes a meld with 3♥ 4♥/);
  });
  it('points out an open card that goes with a loose card', () => {
    expect(openCardHint(viewWith(HAND, 'draw', '7S'))).toMatch(/goes with your 5♠/);
  });
  it('says nothing about an unrelated card, or with hints off', () => {
    expect(openCardHint(viewWith(HAND, 'draw', '7H'))).toBeNull(); // no 7s, and no hearts near 7
    expect(openCardHint(viewWith(HAND, 'draw', '5H', false))).toBeNull();
  });
  const warnFor = (view: PlayerView, label: string) => discardWarning(view, reconcile([], view.hand), view.hand.find((c) => cardLabel(c) === label)!.id);

  it('asks before breaking a pure sequence', () => {
    const view = viewWith('3H 4H 5H 9C 9D KS 2C 6D JS QH 5S 8C 10D AH');
    expect(warnFor(view, '4♥')).toBe('4♥ is in your pure sequence with 3♥ 5♥. Without it, that pure sequence breaks');
  });

  it('stays quiet when the pure sequence survives: an end card off a run of 4 or more', () => {
    const view = viewWith('3H 4H 5H 6H 9C 9D KS 2C 6D JS QH 5S 8C 10D');
    expect(warnFor(view, '6♥')).toBeNull();
    expect(warnFor(view, '3♥')).toBeNull();
    expect(warnFor(view, '4♥')).toMatch(/pure sequence breaks/); // 3♥ alone is left behind
  });

  it('never asks about loose cards, sets or impure sequences', () => {
    const view = viewWith('6H 8H 9H 10H 2S 2D 2C QD 5C 7S 3D 9C JS AD');
    expect(warnFor(view, '6♥')).toBeNull(); // loose, even with outs
    expect(warnFor(view, '2♠')).toBeNull(); // in a set
    const impure = viewWith('3H 4H JK 9C 9D KS 2C 6D JS QH 5S 8C 10D AH');
    expect(warnFor(impure, '3♥')).toBeNull(); // in an impure sequence
  });

  it('asks before throwing a printed joker', () => {
    const view = viewWith('3H 4H 5H JK 9D KS 2C 6D JS QH 5S 8C 10D AH');
    const joker = view.hand.find((c) => c.kind === 'joker')!.id;
    expect(discardWarning(view, reconcile([], view.hand), joker)).toMatch(/is a printed joker/);
  });

  it('asks before breaking a London', () => {
    const view = viewWith('7H 7H 7H 9C 9D KS 2C 6D JS QH 5S 8C 10D AH');
    expect(warnFor(view, '7♥')).toBe('7♥ is in your London with 7♥ 7♥. Without it, that London breaks');
  });

  it('asks before throwing the wild joker once seen, and not before', () => {
    const hidden = viewWith('3H 4H 5H 9C 9D KS 2C 6D JS QH 5S 8C 10D AH');
    expect(warnFor(hidden, 'K♠')).toBeNull(); // K is just a loose card until you've seen the wild joker
    const seen = { ...hidden, meldContext: { ...hidden.meldContext, wildRank: 13, knowsWild: true } } as PlayerView;
    expect(warnFor(seen, 'K♠')).toMatch(/K♠ is the wild joker for you/);
  });

  it('says nothing with hints off', () => {
    const off = viewWith('3H 4H 5H 9C 9D KS 2C 6D JS QH 5S 8C 10D AH', 'discard', undefined, false);
    expect(warnFor(off, '4♥')).toBeNull();
  });
});

describe('sortGroups (default group order)', () => {
  it('puts pure sequences and Londons first, then impure, then sets, then non-melds; higher cards first', () => {
    const hand = parseCards('7S 7D 7C 4H 5H 6H JK 9C 10C 2S 2H 9D 10D JD QS QS QS KC');
    const id = (i: number) => hand[i]!.id;
    const set = [id(0), id(1), id(2)];
    const lowPure = [id(3), id(4), id(5)];
    const impure = [id(6), id(7), id(8)];
    const junk = [id(9), id(10)];
    const highPure = [id(11), id(12), id(13)];
    const london = [id(14), id(15), id(16)];
    const ctx = { wildRank: null, knowsWild: false };
    const sorted = sortGroups([set, lowPure, junk, impure, london, highPure], hand, ctx);
    expect(sorted).toEqual([london, highPure, lowPure, impure, set, junk]);
  });
});

describe('calledOffLayout (R16 redeal, R20 void)', () => {
  const ctx = { wildRank: null, knowsWild: false };
  it('groups the doubles behind a redeal, then the melds the rest already made', () => {
    const hand = parseCards('5H 5H 8C 8C KD KD 2S 3S 4S 9D JH QC 7D', 1);
    const { groups, rest } = calledOffLayout(hand, ctx, true);
    expect(groups.map((g) => [g.label, g.cards.map(cardLabel).join(' ')])).toEqual([
      ['Double', '5♥ 5♥'],
      ['Double', '8♣ 8♣'],
      ['Double', 'K♦ K♦'],
      ['Pure sequence, lost to the redeal', '2♠ 3♠ 4♠'],
    ]);
    expect(rest.map(cardLabel).sort()).toEqual(['7♦', '9♦', 'J♥', 'Q♣'].sort());
  });

  it('shows the melds in other hands too, without doubles, and never counts a London as a double', () => {
    const hand = parseCards('6H 6H 6H 7C 8C 9C 2D 5S QS KD AH 3C 10D', 1);
    const { groups } = calledOffLayout(hand, ctx, true);
    expect(groups.some((g) => g.label === 'Double')).toBe(false);
    expect(groups.map((g) => g.label)).toEqual(expect.arrayContaining(['Pure sequence, lost to the redeal']));
    expect(calledOffLayout(parseCards('5H 5H 8C 8C KD KD 2S 3S 4S 9D JH QC 7D', 1), ctx, false).groups.every((g) => g.label !== 'Double')).toBe(true);
  });
});

describe('sameGrouping', () => {
  it('ignores the order of groups and of cards within them', () => {
    expect(sameGrouping([[1, 2, 3], [4, 5, 6]], [[6, 5, 4], [3, 1, 2]])).toBe(true);
    expect(sameGrouping([[1, 2, 3], [4, 5, 6]], [[1, 2, 3, 4], [5, 6]])).toBe(false);
    expect(sameGrouping([[1, 2, 3]], [[1, 2, 3], [4, 5, 6]])).toBe(false);
  });
});
