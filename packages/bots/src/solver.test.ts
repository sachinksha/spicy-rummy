import { buildShoe, checkDeclaration, countLoserHand, createRng, NO_WILD, parseCards, shuffle, type Card, type MeldContext } from '@spicy-rummy/engine';
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { bestArrangement, solveDeclaration } from './solver.ts';

const ids = (groups: Card[][]) => groups.map((g) => g.map((c) => c.id));

describe('bestArrangement (R26)', () => {
  it('finds the lowest-points grouping, not just the first one found', () => {
    // A greedy "longest pure run first" takes 5H-9H and strands 10H JH QH as unmelded (30).
    // Best: 5H 6H 7H pure, 8H 9H 10H JH QH pure → only KC 2D 3S 4C count.
    const hand = parseCards('5H 6H 7H 8H 9H 10H JH QH KC 2D 3S 4C 7C');
    const best = bestArrangement(hand, NO_WILD);
    expect(best.points).toBe(10 + 2 + 3 + 4 + 7);
  });

  it('prefers keeping high cards in melds', () => {
    // Pure KS QS JS and impure 2H JK 4H protect 30 points; the low leftovers cost little.
    const hand = parseCards('KS QS JS 2H JK 4H 9D 8C 7S 6D 5C 3D 2C');
    const best = bestArrangement(hand, NO_WILD);
    expect(best.points).toBe(9 + 8 + 7 + 6 + 5 + 3 + 2);
  });

  it('protects only the pure sequence when there is no second sequence', () => {
    const hand = parseCards('2S 3S 4S KD KH KC QD QH QC 9C 8D 7H 6S');
    expect(bestArrangement(hand, NO_WILD).points).toBe(30 + 30 + 9 + 8 + 7 + 6);
  });

  it('counts every card with no pure sequence', () => {
    const hand = parseCards('2S JK 4S KD KH KC QD QH QC 9C 8D 7H 6S');
    expect(bestArrangement(hand, NO_WILD).points).toBe(2 + 4 + 30 + 30 + 9 + 8 + 7 + 6);
  });

  it('always agrees with the scoring rules for the groups it returns', () => {
    fc.assert(
      fc.property(fc.string(), fc.boolean(), (seed, wild) => {
        const hand = shuffle(buildShoe(2), createRng(seed)).slice(0, 13);
        const ctx: MeldContext = wild ? { wildRank: 5, knowsWild: true } : NO_WILD;
        const best = bestArrangement(hand, ctx);
        expect(countLoserHand(hand, ids(best.groups), ctx)).toBe(best.points);
      }),
      { numRuns: 300 },
    );
  });
});

describe('solveDeclaration (R22)', () => {
  it('finds a declaration and puts the highest card on the finish slot', () => {
    const hand = parseCards('3H 4H 5H 6H 9C JK JC 7S 7D 7C QS QH QD KD');
    const win = solveDeclaration(hand, NO_WILD);
    expect(win?.finish).toBe(hand[13]!.id);
  });

  it('finds no declaration without a second sequence', () => {
    expect(solveDeclaration(parseCards('3H 4H 5H 6H 9C JK 9S 7S 7D 7C QS QH QD 2D'), NO_WILD)).toBeNull();
  });

  it('finds a declaration in any shuffled winning hand, and the engine accepts it', () => {
    const winning = parseCards('AS 2S 3S 4S 7H 8H JK 9D 9C 9H KC KD KS 10C');
    fc.assert(
      fc.property(fc.string(), (seed) => {
        const hand = shuffle(winning, createRng(seed));
        const win = solveDeclaration(hand, NO_WILD);
        expect(win).not.toBeNull();
        const byId = new Map(hand.map((c) => [c.id, c]));
        expect(checkDeclaration(win!.groups.map((g) => g.map((id) => byId.get(id)!)), NO_WILD).valid).toBe(true);
      }),
      { numRuns: 50 },
    );
  });
});
