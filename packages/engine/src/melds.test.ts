import { describe, expect, it } from 'vitest';
import { parseCards } from './cards.ts';
import { checkDeclaration } from './declaration.ts';
import { classifyGroup, hasPureMeld, NO_WILD, type MeldContext } from './melds.ts';

const kind = (text: string, ctx: MeldContext = NO_WILD) => classifyGroup(parseCards(text), ctx);
const fivesWild: MeldContext = { wildRank: 5, knowsWild: true };
const fivesWildUnseen: MeldContext = { wildRank: 5, knowsWild: false };

describe('R5 ace low or high', () => {
  it.each([
    ['AH 2H 3H', 'pure'],
    ['QD KD AD', 'pure'],
    ['KC AC 2C', 'invalid'],
  ])('%s is %s', (cards, expected) => expect(kind(cards)).toBe(expected));
});

describe('R10 pure sequence', () => {
  it.each([
    ['5H 6H 7H', 'pure'],
    ['4S 5S 6S 7S', 'pure'],
    ['7H 5H 6H', 'pure'], // order in the group doesn't matter
    ['5H 6H 8H', 'invalid'],
    ['5H 6H 7S', 'invalid'],
    ['5H 6H', 'invalid'],
  ])('%s is %s', (cards, expected) => expect(kind(cards)).toBe(expected));
});

describe('R11 impure sequence', () => {
  it.each([
    ['9H JK JH', 'impure'],
    ['5H JK JK', 'impure'], // jokers can extend a run
    ['9C JK JK JK 10C', 'impure'],
  ])('%s is %s', (cards, expected) => expect(kind(cards)).toBe(expected));

  it('treats a seen wild-joker card as a joker', () => {
    expect(kind('9H 5S JH', fivesWild)).toBe('impure');
  });
});

describe('R12 set', () => {
  it.each([
    ['8S 8H 8D 8C', 'set'],
    ['9C JK 9S', 'set'],
    ['3C 3C 3D', 'invalid'], // a suit repeats
    ['6D 6S 6H 6C JK', 'invalid'], // at most 4 cards
  ])('%s is %s', (cards, expected) => expect(kind(cards)).toBe(expected));
});

describe('R13 London', () => {
  it('is three identical cards', () => {
    expect(kind('7H 7H 7H')).toBe('london');
  });

  it("can't use a printed joker", () => {
    expect(kind('7H 7H JK')).not.toBe('london');
  });

  it('counts as a pure sequence for declaring', () => {
    const groups = ['7H 7H 7H', '2S 3S 4S 5S', '9C JK 9S', 'KD KS KH'].map((g) => parseCards(g));
    expect(checkDeclaration(groups, NO_WILD).valid).toBe(true);
  });

  it('with an impure sequence meets the declaration minimum', () => {
    const groups = ['7H 7H 7H', '9C JK JC', '2S 2D 2H', 'KD KS KH QC'].map((g) => parseCards(g));
    expect(checkDeclaration(groups, NO_WILD).valid).toBe(false); // KD KS KH QC is not a meld
    const fixed = ['7H 7H 7H', '9C JK JC', '2S 2D 2H', 'KD KS KH JK'].map((g) => parseCards(g));
    expect(checkDeclaration(fixed, NO_WILD).valid).toBe(true);
  });
});

describe('R14 jokers', () => {
  it('never lets a printed joker count toward a pure sequence', () => {
    expect(kind('5H JK 7H')).toBe('impure');
  });

  it('keeps a sequence pure when a wild-joker card is in its natural place', () => {
    expect(kind('4H 5H 6H', fivesWild)).toBe('pure');
  });

  it('treats wild-joker cards as plain cards for a player who has not seen it (R8)', () => {
    expect(kind('9H 5S JH', fivesWildUnseen)).toBe('invalid');
    expect(kind('4H 5H 6H', fivesWildUnseen)).toBe('pure');
  });

  it('needs at least one natural card in a group', () => {
    expect(kind('JK JK JK')).toBe('invalid');
  });
});

describe('R22 valid declaration', () => {
  it('accepts two sequences with one pure', () => {
    const groups = ['3H 4H 5H 6H', '9C JK JC', '7S 7D 7C', 'QS QH QD'].map((g) => parseCards(g));
    expect(checkDeclaration(groups, NO_WILD)).toMatchObject({ valid: true });
  });

  it('accepts two pure sequences', () => {
    const groups = ['3H 4H 5H 6H', '9C 10C JC', '7S 7D 7C', 'QS QH QD'].map((g) => parseCards(g));
    expect(checkDeclaration(groups, NO_WILD)).toMatchObject({ valid: true });
  });

  it('rejects a single pure sequence with only sets', () => {
    const groups = ['3H 4H 5H 6H', '9C JK 9S', '7S 7D 7C', 'QS QH QD'].map((g) => parseCards(g));
    expect(checkDeclaration(groups, NO_WILD)).toMatchObject({ valid: false, rule: 'R22' });
  });

  it('rejects two impure sequences with no pure one', () => {
    const groups = ['3H JK 5H 6H', '9C JK JC', '7S 7D 7C', 'QS QH QD'].map((g) => parseCards(g));
    expect(checkDeclaration(groups, NO_WILD)).toMatchObject({ valid: false, rule: 'R22' });
  });

  it('rejects any invalid group', () => {
    const groups = ['3H 4H 5H 6H', '9C 2D 9S', '7S 7D 7C', 'QS QH QD'].map((g) => parseCards(g));
    expect(checkDeclaration(groups, NO_WILD)).toMatchObject({ valid: false, rule: 'R21' });
  });
});

describe('hasPureMeld (R8 eligibility)', () => {
  it.each([
    ['2S 3S 4S 9H KD', true],
    ['QH KH AH 2C', true],
    ['7D 7D 7D 2C', true],
    ['2S 3S JK 9H', false],
    ['KC AC 2C', false],
  ])('%s → %s', (cards, expected) => expect(hasPureMeld(parseCards(cards))).toBe(expected));
});
