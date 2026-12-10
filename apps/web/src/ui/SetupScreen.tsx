import { DEFAULT_HOUSE_RULES, type DealCount, type GameSetup, type HouseRules } from '@my-rummy/engine';
import { useState } from 'react';

const RULE_OPTIONS: { key: keyof HouseRules; label: string; hint: string }[] = [
  { key: 'hints', label: 'Hints', hint: 'P3: suggests the lowest-points grouping after a declaration' },
  { key: 'classicDeclarations', label: 'Classic declarations', hint: 'R23: no declaration check; a wrong one costs 80' },
  { key: 'noCap', label: 'No 80-point cap', hint: 'R27: losers pay full hand value' },
  { key: 'drops', label: 'Drops', hint: 'R17, not built yet' },
];

export function SetupScreen({ onStart }: { onStart: (setup: GameSetup) => void }) {
  const [players, setPlayers] = useState(3);
  const [deals, setDeals] = useState<DealCount>(3);
  const [rules, setRules] = useState<HouseRules>(DEFAULT_HOUSE_RULES);

  return (
    <form
      className="setup"
      onSubmit={(e) => {
        e.preventDefault();
        onStart({ players, deals, rules });
      }}
    >
      <h1>My Rummy</h1>
      <fieldset>
        <legend>Players (you plus bots, R3)</legend>
        <div className="choices">
          {[2, 3, 4, 5, 6].map((n) => (
            <label key={n} className="choice">
              <input type="radio" name="players" checked={players === n} onChange={() => setPlayers(n)} />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Number of deals (R2)</legend>
        <div className="choices">
          {([2, 3, 5, 7] as const).map((n) => (
            <label key={n} className="choice">
              <input type="radio" name="deals" checked={deals === n} onChange={() => setDeals(n)} />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>House rules</legend>
        {RULE_OPTIONS.map(({ key, label, hint }) => (
          <label key={key} className="toggle">
            <input type="checkbox" checked={rules[key]} disabled={key === 'drops'} onChange={(e) => setRules({ ...rules, [key]: e.target.checked })} />
            <span>
              {label} <small>{hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <button type="submit" className="primary">
        Start game
      </button>
    </form>
  );
}
