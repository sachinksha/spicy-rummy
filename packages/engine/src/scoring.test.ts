import { describe, expect, it } from 'vitest';
import { parseCards, type Card, type NormalCard } from './cards.ts';
import { startDeal, type DealOutcome, type DealState } from './deal.ts';
import { NO_WILD } from './melds.ts';
import { DEFAULT_HOUSE_RULES, type DealCount, type HouseRules } from './rules.ts';
import { cardPoints, countLoserHand, scoreDeal } from './scoring.ts';

const one = (text: string): Card => parseCards(text)[0]!;
const groupsOf = (hand: readonly Card[], ...sizes: number[]) => {
  let i = 0;
  return sizes.map((n) => hand.slice(i, (i += n)).map((c) => c.id));
};

describe('R25 card values', () => {
  it.each([
    ['AS', 10],
    ['KH', 10],
    ['QD', 10],
    ['JC', 10],
    ['10S', 10],
    ['7H', 7],
    ['2D', 2],
    ['JK', 0],
  ])('%s is worth %i', (card, points) => expect(cardPoints(one(card), NO_WILD)).toBe(points));

  it('counts a wild-joker card as 0 only for a player who has seen it (R8, R14)', () => {
    expect(cardPoints(one('5S'), { wildRank: 5, knowsWild: true })).toBe(0);
    expect(cardPoints(one('5S'), { wildRank: 5, knowsWild: false })).toBe(5);
  });
});

describe('R26 counting a loser hand', () => {
  // Pure 2S 3S 4S | impure 9H JK JH | set 7S 7D 7C | unmelded KD QC 8H 6C
  const hand = parseCards('2S 3S 4S 9H JK JH 7S 7D 7C KD QC 8H 6C');
  const all = groupsOf(hand, 3, 3, 3);

  it('counts only unmelded cards with a pure and a second sequence', () => {
    expect(countLoserHand(hand, all, NO_WILD)).toBe(10 + 10 + 8 + 6);
  });

  it('counts everything except the pure sequence when there is no second sequence', () => {
    expect(countLoserHand(hand, [all[0]!, all[2]!], NO_WILD)).toBe(9 + 0 + 10 + 7 * 3 + 34);
  });

  it('counts all 13 cards with no pure sequence', () => {
    expect(countLoserHand(hand, [all[1]!, all[2]!], NO_WILD)).toBe(2 + 3 + 4 + 9 + 10 + 21 + 34);
  });

  it("doesn't let an invalid group protect its cards", () => {
    const groups = [all[0]!, [hand[9]!.id, hand[10]!.id, hand[11]!.id]]; // KD QC 8H is not a meld
    expect(countLoserHand(hand, groups, NO_WILD)).toBe(9 + 10 + 21 + 34);
  });
});

/** A finished 3-player deal: seat 1 declared and won; seats 0 and 2 show `loserGroups` of `loser`. */
function finishedDeal(opts: {
  loser: string;
  loserGroups?: number[];
  deals?: DealCount;
  dealIndex?: number;
  rules?: Partial<HouseRules>;
  wild?: string;
  winnerSaw?: boolean;
  hadTurn?: boolean[];
  outcome?: DealOutcome;
}): { deal: DealState; setup: { deals: DealCount; rules: HouseRules } } {
  const rules = { ...DEFAULT_HOUSE_RULES, ...opts.rules };
  const deals = opts.deals ?? 3; // deal 2 of 3 by default: not a special deal
  const base = startDeal({ players: 3, deals, rules }, 'scoring', opts.dealIndex ?? 1, 0);
  const loserHand = (first: number) => parseCards(opts.loser, first);
  const hands = [loserHand(100), parseCards('2C 3C 4C 5C 6C 7C 8C 9C 10C JC QC KC AC', 200), loserHand(300)];
  const shown = hands.map((h, seat) => (seat === 1 ? [] : groupsOf(h, ...(opts.loserGroups ?? []))));
  return {
    setup: { deals, rules },
    deal: {
      ...base,
      dealIndex: opts.dealIndex ?? 1,
      hands,
      shown,
      phase: 'over',
      outcome: opts.outcome ?? { kind: 'declared', winner: 1 },
      wildJoker: opts.wild ? (parseCards(opts.wild, 900)[0] as NormalCard) : null,
      sawWildJoker: [false, opts.winnerSaw ?? true, false],
      hadTurn: opts.hadTurn ?? [true, true, true],
    },
  };
}

const pointsOf = (opts: Parameters<typeof finishedDeal>[0]) => {
  const { deal, setup } = finishedDeal(opts);
  return scoreDeal(deal, setup).seats.map((s) => s.points);
};

// 55 points, no melds: K Q 9 8 7 6 5 in mixed suits plus six printed jokers.
const FIFTY_FIVE = 'KS QH 9D 8C 7S 6H 5D JK JK JK JK JK JK';
// 13 high cards, no melds: 130 points.
const ONE_THIRTY = 'KS KH QD QC JS JH 10D 10C AS AH KD QS JD';

describe('R27 80-point cap', () => {
  it('caps a loser at 80', () => {
    expect(pointsOf({ loser: ONE_THIRTY })).toEqual([80, 0, 80]);
  });

  it('is removed by the no cap house rule', () => {
    expect(pointsOf({ loser: ONE_THIRTY, rules: { noCap: true } })).toEqual([130, 0, 130]);
  });
});

describe('R28 point multipliers', () => {
  it('doubles points in the first and last deals of a game of 3 or more deals', () => {
    expect(pointsOf({ loser: FIFTY_FIVE, deals: 5, dealIndex: 0 })).toEqual([110, 0, 110]);
    expect(pointsOf({ loser: FIFTY_FIVE, deals: 5, dealIndex: 4 })).toEqual([110, 0, 110]);
    expect(pointsOf({ loser: FIFTY_FIVE, deals: 5, dealIndex: 2 })).toEqual([55, 0, 55]);
  });

  it('doubles points when the winner never saw the wild joker', () => {
    expect(pointsOf({ loser: FIFTY_FIVE, wild: '4D', winnerSaw: false })).toEqual([110, 0, 110]);
    expect(pointsOf({ loser: FIFTY_FIVE, wild: '4D', winnerSaw: true })).toEqual([55, 0, 55]);
  });

  it('halves points, rounding up, for a loser who never got a turn', () => {
    expect(pointsOf({ loser: FIFTY_FIVE, hadTurn: [true, true, false] })).toEqual([55, 0, 28]);
  });

  it('combines multipliers: first deal and never got a turn cancel out (rulebook example)', () => {
    expect(pointsOf({ loser: FIFTY_FIVE, deals: 5, dealIndex: 0, hadTurn: [true, true, false] })).toEqual([110, 0, 55]);
  });

  it('applies after the cap, so the most a loser can take is 160', () => {
    expect(pointsOf({ loser: ONE_THIRTY, deals: 3, dealIndex: 0 })).toEqual([160, 0, 160]);
  });

  it('lists the multipliers applied, for the deal result screen', () => {
    const { deal, setup } = finishedDeal({ loser: FIFTY_FIVE, deals: 5, dealIndex: 0, hadTurn: [true, true, false] });
    expect(scoreDeal(deal, setup).seats[2]!.multipliers.map((m) => m.reason)).toEqual(['special-deal', 'never-had-turn']);
  });
});

describe('R23 wrong declaration penalty', () => {
  it('gives the declarer 80 and everyone else 0, never multiplied', () => {
    expect(pointsOf({ loser: FIFTY_FIVE, deals: 5, dealIndex: 0, outcome: { kind: 'wrong-declaration', seat: 2 } })).toEqual([0, 0, 80]);
  });
});

describe('R29 settling up', () => {
  it('scores 0 for the winner', () => {
    const { deal, setup } = finishedDeal({ loser: FIFTY_FIVE });
    expect(scoreDeal(deal, setup).seats[1]).toMatchObject({ role: 'winner', points: 0 });
  });

  it('scores 0 for everyone in a void deal', () => {
    expect(pointsOf({ loser: FIFTY_FIVE, outcome: { kind: 'void', rule: 'R20' } })).toEqual([0, 0, 0]);
  });

  it('protects melds the loser showed (R24, R26)', () => {
    // 2S 3S 4S is a pure sequence, so only KS QH 9D count (jokers are 0): 29.
    expect(pointsOf({ loser: '2S 3S 4S KS QH 9D JK JK JK JK JK JK JK', loserGroups: [3] })).toEqual([29, 0, 29]);
  });
});

describe('R17 drop penalties', () => {
  const dropped = (drops: DealState['dropped'], outcome?: DealOutcome) => {
    const { deal, setup } = finishedDeal({ loser: FIFTY_FIVE, dealIndex: 0, deals: 3, winnerSaw: false, wild: '7H', rules: { drops: true }, ...(outcome ? { outcome } : {}) });
    return scoreDeal({ ...deal, dropped: drops }, setup).seats;
  };

  it('charges 20 for a first drop and 40 for a middle drop, never multiplied', () => {
    // First deal of three (x2) and a winner who never saw the joker (x2) would multiply card points, not drops.
    const seats = dropped(['first', null, 'middle']);
    expect(seats.map((s) => s.points)).toEqual([20, 0, 40]);
    expect(seats[0]).toMatchObject({ role: 'dropped', multipliers: [] });
  });

  it('scores the others normally', () => {
    const seats = dropped(['first', null, null]);
    expect(seats[0]!.points).toBe(20);
    expect(seats[2]!.role).toBe('loser');
    expect(seats[2]!.points).toBeGreaterThan(20);
  });

  it('gives the last player standing the deal at 0', () => {
    const seats = dropped(['first', null, 'middle'], { kind: 'others-dropped', winner: 1 });
    expect(seats.map((s) => s.points)).toEqual([20, 0, 40]);
    expect(seats[1]!.role).toBe('winner');
  });

  it('still charges drops when someone else declares wrongly (R23)', () => {
    const seats = dropped(['first', null, null], { kind: 'wrong-declaration', seat: 2 });
    expect(seats.map((s) => s.points)).toEqual([20, 0, 80]);
  });
});
