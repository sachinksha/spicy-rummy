import { DEFAULT_HOUSE_RULES } from '@spicy-rummy/engine';
import { describe, expect, it } from 'vitest';
import { dealPlan, scoringNotes } from './DealPlan.tsx';

describe('dealPlan', () => {
  it('makes the first and last deals joker-free and double by default (R7, R28)', () => {
    expect(dealPlan({ deals: 5, rules: DEFAULT_HOUSE_RULES })).toEqual([
      { number: 1, joker: 'none', double: true },
      { number: 2, joker: 'hidden', double: false },
      { number: 3, joker: 'hidden', double: false },
      { number: 4, joker: 'hidden', double: false },
      { number: 5, joker: 'none', double: true },
    ]);
    expect(scoringNotes({ players: 3, deals: 5, rules: DEFAULT_HOUSE_RULES })).toContain('Deals 1 and 5 score double.');
  });

  it('has a wild joker in every deal when joker-free ends is off', () => {
    const plan = dealPlan({ deals: 3, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds: false } });
    expect(plan.every((d) => d.joker === 'hidden' && !d.double)).toBe(true);
  });

  it('shows a one-deal game its wild joker face up, with no unseen-joker doubling (R8, R28)', () => {
    const setup = { players: 2, deals: 1 as const, rules: DEFAULT_HOUSE_RULES };
    expect(dealPlan(setup)).toEqual([{ number: 1, joker: 'face-up', double: false }]);
    expect(scoringNotes(setup).join(' ')).not.toMatch(/never looked/);
    expect(dealPlan({ deals: 1, rules: { ...DEFAULT_HOUSE_RULES, jokerFaceUp: false } })[0]!.joker).toBe('hidden');
  });

  it('describes drops, the cap and wrong declarations', () => {
    const notes = scoringNotes({ players: 4, deals: 3, rules: DEFAULT_HOUSE_RULES });
    expect(notes).toContain('Dropping costs 20 before your first draw, 40 after.');
    expect(notes).toContain('Losers pay their card points, at most 80 a deal.');
    expect(notes).toContain('A wrong declaration costs 80.');
  });
});
