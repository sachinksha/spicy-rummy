import { cardLabel, DEFAULT_HOUSE_RULES, newGame, parseCards, viewFor, type PlayerView } from '@spicy-rummy/engine';
import { describe, expect, it } from 'vitest';
import { calledOffLayout, declareStatus, discardAdvice, labelGroup, openCardHint, sortGroups, moveCards, moveToGroup, orderGroup, reconcile, removeFromGroups } from './handLayout.ts';

/** A view where seat 0 holds `hand` and is in `phase` on their own turn. */
function viewWith(hand: string, phase: 'draw' | 'discard' = 'discard', open?: string, hints = true): PlayerView {
  const g = newGame({ players: 2, deals: 3, decks: 2, rules: { ...DEFAULT_HOUSE_RULES, classicDeclarations: false, hints } }, 'layout'); // two decks, as these hands were written for // P2 check on // deal 1 of 3: no wild joker
  const cards = parseCards(hand, 500);
  const openPile = open ? parseCards(open, 900) : g.deal.openPile;
  return viewFor({ ...g, setup: { ...g.setup, rules: { ...g.setup.rules, hints } }, deal: { ...g.deal, hands: [cards, g.deal.hands[1]!], turn: 0, phase, openPile, rules: { ...g.deal.rules, hints } } }, 0);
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
  it('asks before breaking a meld when a card in no meld is available, and says which', () => {
    const view = viewWith('3H 4H 5H 9C 9D KS 2C 6D JS QH 5S 8C 10D AH');
    const id = (label: string) => view.hand.find((c) => cardLabel(c) === label)!.id;
    const advice = discardAdvice(view, reconcile([], view.hand), id('4♥'));
    expect(advice.confirm).toMatch(/4♥ is in your pure sequence with 3♥ 5♥\. .+ is in no meld/);
    expect(advice.note).toBeNull();
  });

  it('never blocks throwing a loose card; a note appears only when it clearly has more outs than another', () => {
    // 6♥ beside the run 8♥ 9♥ 10♥ waits for a 7♥ or a joker; K♣ waits for nothing.
    const view = viewWith('6H 8H 9H 10H 2S 2D KC QD 5C 7S 3D 9C JS AD');
    const id = (label: string) => view.hand.find((c) => cardLabel(c) === label)!.id;
    const six = discardAdvice(view, reconcile([], view.hand), id('6♥'));
    expect(six.confirm).toBeNull();
    expect(six.note).toMatch(/^6♥: \d+ unseen cards would put it in a meld \(7♥.*a joker\)\. .+: no single card would put it in a meld$/);
    // Throwing the K♣ (no outs) gets no note at all.
    expect(discardAdvice(view, reconcile([], view.hand), id('K♣'))).toEqual({ confirm: null, note: null });
  });

  it('asks before throwing a joker', () => {
    const view = viewWith('3H 4H 5H JK 9D KS 2C 6D JS QH 5S 8C 10D AH');
    const joker = view.hand.find((c) => c.kind === 'joker')!.id;
    expect(discardAdvice(view, reconcile([], view.hand), joker).confirm).toMatch(/is a joker for you/);
  });

  it('stays quiet when every card is in a meld, or with hints off', () => {
    const full = viewWith('3H 4H 5H 6H 7S 8S 9S 2C 2D 2H KS KD KC QD');
    // 3♥–6♥, 7♠–9♠, 2♣ 2♦ 2♥, K♠ K♦ K♣ are all melds; only Q♦ is loose, so breaking a meld names it.
    const four = full.hand.find((c) => cardLabel(c) === '4♥')!;
    expect(discardAdvice(full, reconcile([], full.hand), four.id).confirm).toMatch(/Q♦ is in no meld/);
    const allMelded = viewWith('3H 4H 5H 6H 7H 7S 8S 9S 2C 2D 2H KS KD KC');
    expect(discardAdvice(allMelded, reconcile([], allMelded.hand), allMelded.hand[1]!.id).confirm).toBeNull();
    const off = viewWith('3H 4H 5H 9C 9D KS 2C 6D JS QH 5S 8C 10D AH', 'discard', undefined, false);
    expect(discardAdvice(off, reconcile([], off.hand), off.hand[1]!.id)).toEqual({ confirm: null, note: null });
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
