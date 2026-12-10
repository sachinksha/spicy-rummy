import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildShoe, cardLabel, decksFor, isPrintedJoker, parseCards } from './cards.ts';
import { allCards, HAND_SIZE, startDeal } from './deal.ts';
import { DEFAULT_HOUSE_RULES, setupFromSave, type DealCount, type GameSetup } from './rules.ts';
import { newGame } from './game.ts';

const setup = (players: number, deals: DealCount = 5): GameSetup => ({ players, deals, rules: DEFAULT_HOUSE_RULES });

describe('R3 players', () => {
  it('rejects fewer than 2 or more than 6 players', () => {
    expect(() => decksFor(1)).toThrow(/R3/);
    expect(() => decksFor(7)).toThrow(/R3/);
  });
});

describe('R4 decks', () => {
  it.each([
    [2, 54, 2],
    [3, 162, 6],
    [4, 162, 6],
    [6, 162, 6],
  ])('%i players use %i cards with %i printed jokers', (players, total, jokers) => {
    const shoe = buildShoe(decksFor(players));
    expect(shoe).toHaveLength(total);
    expect(shoe.filter(isPrintedJoker)).toHaveLength(jokers);
    expect(new Set(shoe.map((c) => c.id)).size).toBe(total);
  });

  it('a game keeps its deck count in the setup, and saves from before it replay with the old counts', () => {
    expect(newGame(setup(2), 'decks').setup.decks).toBe(1);
    expect(newGame(setup(3), 'decks').setup.decks).toBe(3);
    expect(setupFromSave(setup(3)).decks).toBe(2); // saved before December 2026: 2 decks for 2–3 players
    expect(setupFromSave(setup(2)).decks).toBe(2);
    expect(setupFromSave(setup(5)).decks).toBe(3);
    expect(setupFromSave({ ...setup(3), decks: 3 }).decks).toBe(3);
    expect(newGame(setupFromSave(setup(3)), 'decks').deal.decks).toBe(2);
  });

  it('deals a 2-player game from one deck', () => {
    const deal = startDeal(setup(2), 'one-deck', 1, 0);
    const all = [...deal.hands.flat(), ...deal.stock, ...deal.openPile, ...(deal.wildJoker ? [deal.wildJoker] : [])];
    expect(all).toHaveLength(54);
    expect(deal.hands.every((h) => h.length === HAND_SIZE)).toBe(true);
  });
});

describe('R6 dealing', () => {
  it('gives every player 13 cards', () => {
    const deal = startDeal(setup(4), 'seed', 1, 0);
    for (const hand of deal.hands) expect(hand).toHaveLength(HAND_SIZE);
  });
});

describe('R7 wild joker', () => {
  it('is never a printed joker', () => {
    for (let i = 0; i < 200; i++) {
      const deal = startDeal(setup(6), `seed-${i}`, 1, 0);
      expect(deal.wildJoker).not.toBeNull();
      expect(deal.wildJoker?.kind).toBe('normal');
    }
  });

  it('is absent in the first and last deals of a game of 3 or more deals', () => {
    expect(startDeal(setup(3, 5), 's', 0, 0).wildJoker).toBeNull();
    expect(startDeal(setup(3, 5), 's', 4, 0).wildJoker).toBeNull();
    expect(startDeal(setup(3, 5), 's', 2, 0).wildJoker).not.toBeNull();
  });

  it('is present in every deal of a 2-deal game', () => {
    expect(startDeal(setup(3, 2), 's', 0, 0).wildJoker).not.toBeNull();
    expect(startDeal(setup(3, 2), 's', 1, 0).wildJoker).not.toBeNull();
  });
});

describe('R8 wild joker starts hidden', () => {
  it('has been seen by nobody at the start of a deal', () => {
    expect(startDeal(setup(4), 's', 1, 0).sawWildJoker).toEqual([false, false, false, false]);
  });
});

describe('R9 stock and open pile', () => {
  it('starts the open pile with one card', () => {
    expect(startDeal(setup(2), 's', 1, 0).openPile).toHaveLength(1);
  });
});

describe('invariants', () => {
  it('conserves every card of the shoe, each exactly once', () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 6 }), fc.string(), fc.integer({ min: 0, max: 6 }), (players, seed, dealIndex) => {
        const deal = startDeal(setup(players, 7), seed, dealIndex, dealIndex % players);
        const ids = allCards(deal).map((c) => c.id).sort((a, b) => a - b);
        expect(ids).toEqual(buildShoe(decksFor(players)).map((c) => c.id));
      }),
    );
  });

  it('deals the same cards for the same seed', () => {
    const a = startDeal(setup(4), 'same', 1, 2);
    const b = startDeal(setup(4), 'same', 1, 2);
    expect(a).toEqual(b);
  });
});

describe('parseCards test helper', () => {
  it('parses ranks, suits and printed jokers, giving repeats a new deck', () => {
    const cards = parseCards('AS 10H KD JK 7H 7H');
    expect(cards.map(cardLabel)).toEqual(['A♠', '10♥', 'K♦', '🃏', '7♥', '7♥']);
    expect(cards[5]).toMatchObject({ deck: 1 });
  });
});
