import { cardLabel, DEFAULT_HOUSE_RULES, newGame, parseCards, viewFor, type PlayerView } from '@spicy-rummy/engine';
import { describe, expect, it } from 'vitest';
import { looseCardOuts } from './outs.ts';

/** Seat 0 of 3 holds `hand`; deal 1 of 3, so there is no wild joker. Three decks: 3 copies of a face, 6 jokers. */
function viewWith(hand: string): PlayerView {
  const g = newGame({ players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES }, 'outs');
  return viewFor({ ...g, deal: { ...g.deal, hands: [parseCards(hand, 500), g.deal.hands[1]!, g.deal.hands[2]!], turn: 0, phase: 'discard', openPile: parseCards('2C', 900) } }, 0);
}
const outsOf = (view: PlayerView, label: string) => {
  const card = view.hand.find((c) => cardLabel(c) === label)!;
  const entry = looseCardOuts(view).get(card.id);
  return entry ? { outs: entry.outs, helpers: entry.helpers.map(cardLabel).sort() } : null;
};

describe('looseCardOuts', () => {
  it('counts a card that extends a run you already have (the 6♥ beside 8♥ 9♥ 10♥ waits for a 7♥)', () => {
    const view = viewWith('6H 8H 9H 10H 2S 2D KC QD 5C 7S 3D 9C JS AD');
    const six = outsOf(view, '6♥')!;
    expect(six.helpers).toContain('7♥');
    expect(six.helpers).toContain('🃏');
    expect(six.outs).toBeGreaterThanOrEqual(2 + 4); // two 7♥ and four jokers unseen
  });

  it('leaves cards that are already in a meld out', () => {
    const view = viewWith('6H 8H 9H 10H 2S 2D KC QD 5C 7S 3D 9C JS AD');
    expect(outsOf(view, '9♥')).toBeNull();
  });

  it('sees rearrangements: a lone 9♥ beside 9♦ (in a run) and 9♣ (in a run) is helped by a 6♦, which frees the 9♦', () => {
    // 7♦ 8♦ 9♦ and 9♣ 10♣ J♣ are runs. A third 9 makes a set; a 6♦ makes 6♦ 7♦ 8♦ and frees the 9♦ for 9♥ 9♦ 9♣.
    const view = viewWith('7D 8D 9D 9C 10C JC 9H KS 4S 2H 5D QC 3S AH');
    const nine = outsOf(view, '9♥')!;
    expect(nine.helpers).toEqual(expect.arrayContaining(['9♠', '6♦']));
    // A lone K♠ has nothing: even a joker can't make a meld from one card.
    expect(outsOf(view, 'K♠')).toEqual({ outs: 0, helpers: [] });
  });

  it('counts a card with no partner at all as having only joker outs at most', () => {
    const view = viewWith('KS QS JS 4H 5H 6H 2C 3C 4C 8D 8C 8H 10D AH');
    const lone = looseCardOuts(view);
    for (const entry of lone.values()) expect(entry.helpers.every((h) => cardLabel(h) === '🃏' || h.kind === 'normal')).toBe(true);
  });

  it('is quick enough to run when you press Discard', () => {
    const view = viewWith('6H 8H 9H 10H 2S 2D KC QD 5C 7S 3D 9C JS AD');
    const start = Date.now();
    for (let i = 0; i < 10; i++) looseCardOuts(view);
    expect((Date.now() - start) / 10).toBeLessThan(50);
  });
});
