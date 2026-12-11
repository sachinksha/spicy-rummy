// What each deal of the chosen game will be like: its wild joker and how it scores.
// Shown before the game starts (offline setup, online lobby); follows the engine's rules
// (isSpecialDeal, wildJokerUpfront) so it can't drift from what actually happens.

import { isSpecialDeal, wildJokerUpfront, type GameSetup } from '@spicy-rummy/engine';

export type PlannedDeal = {
  /** 1-based. */
  readonly number: number;
  /** none: printed jokers only (R7). hidden: each player unlocks it (R8). face-up: everyone sees it (R8). */
  readonly joker: 'none' | 'hidden' | 'face-up';
  /** R28: card points count double for every loser. */
  readonly double: boolean;
};

export function dealPlan(setup: Pick<GameSetup, 'deals' | 'rules'>): PlannedDeal[] {
  return Array.from({ length: setup.deals }, (_, i) => {
    const special = isSpecialDeal(setup, i);
    return { number: i + 1, joker: special ? 'none' : wildJokerUpfront(setup) ? 'face-up' : 'hidden', double: special };
  });
}

const JOKER_TEXT: Record<PlannedDeal['joker'], string> = {
  none: 'No wild joker',
  hidden: 'Hidden wild joker',
  'face-up': 'Wild joker face up',
};

/** The scoring that applies to every deal, one short sentence each. */
export function scoringNotes(setup: GameSetup): string[] {
  const plan = dealPlan(setup);
  const notes = [setup.rules.noCap ? 'Losers pay their full card points (no cap).' : 'Losers pay their card points, at most 80 a deal.'];
  if (plan.some((d) => d.double)) notes.push(`Deals ${plan.filter((d) => d.double).map((d) => d.number).join(' and ')} score double.`);
  // R28: the unseen-joker doubling never applies in a one-deal game.
  if (setup.deals > 1 && plan.some((d) => d.joker === 'hidden')) notes.push('With a hidden wild joker, losers pay double if the winner never looked at it.');
  notes.push('A loser who never got a turn pays half.');
  if (setup.rules.classicDeclarations) notes.push('A wrong declaration costs 80.');
  if (setup.rules.drops) notes.push('Dropping costs 20 before your first draw, 40 after.');
  notes.push(`Lowest total after ${setup.deals === 1 ? 'the deal' : `${setup.deals} deals`} wins.`);
  return notes;
}

export function DealPlan({ setup }: { setup: GameSetup }) {
  const plan = dealPlan(setup);
  return (
    <section className="deal-plan" aria-labelledby="deal-plan-title">
      <h2 id="deal-plan-title">How the game will go</h2>
      <ol className="deal-plan-deals">
        {plan.map((d) => (
          <li key={d.number} className={`deal-plan-deal joker-${d.joker}${d.double ? ' is-double' : ''}`}>
            <span className="deal-plan-number">Deal {d.number}</span>
            <span className="deal-plan-joker">{JOKER_TEXT[d.joker]}</span>
            <span className="deal-plan-points">{d.double ? '×2 points' : 'Normal points'}</span>
          </li>
        ))}
      </ol>
      <ul className="deal-plan-notes">
        {scoringNotes(setup).map((note) => (
          <li key={note}>{note}</li>
        ))}
      </ul>
    </section>
  );
}
