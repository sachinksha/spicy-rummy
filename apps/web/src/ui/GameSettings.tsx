// Players, deals and house rules: used by the offline setup screen and by the host in an online lobby.

import { type DealCount, type GameSetup, type HouseRules } from '@my-rummy/engine';

export const RULE_OPTIONS: { key: keyof HouseRules; label: string; hint: string }[] = [
  { key: 'hints', label: 'Hints', hint: 'P3: suggests the lowest-points grouping after a declaration' },
  { key: 'classicDeclarations', label: 'Classic declarations', hint: 'R23: no declaration check; a wrong one costs 80' },
  { key: 'noCap', label: 'No 80-point cap', hint: 'R27: losers pay full hand value' },
  { key: 'drops', label: 'Drops', hint: 'R17: leave a deal before drawing, 20 points first, 40 later' },
];

type Props = {
  setup: GameSetup;
  onChange: (setup: GameSetup) => void;
  playersLegend: string;
  /** Lowest number of players allowed (online: how many people have joined). */
  minPlayers?: number;
  /** Radio group names must be unique on the page. */
  idPrefix?: string;
};

export function GameSettings({ setup, onChange, playersLegend, minPlayers = 2, idPrefix = 'setup' }: Props) {
  return (
    <>
      <fieldset>
        <legend>{playersLegend}</legend>
        <div className="choices">
          {[2, 3, 4, 5, 6].map((n) => (
            <label key={n} className="choice">
              <input type="radio" name={`${idPrefix}-players`} checked={setup.players === n} disabled={n < minPlayers} onChange={() => onChange({ ...setup, players: n })} />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>Number of deals (R2)</legend>
        <div className="choices">
          {([2, 3, 5, 7] as const satisfies readonly DealCount[]).map((n) => (
            <label key={n} className="choice">
              <input type="radio" name={`${idPrefix}-deals`} checked={setup.deals === n} onChange={() => onChange({ ...setup, deals: n })} />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>House rules</legend>
        {RULE_OPTIONS.map(({ key, label, hint }) => (
          <label key={key} className="toggle">
            <input type="checkbox" checked={setup.rules[key]} onChange={(e) => onChange({ ...setup, rules: { ...setup.rules, [key]: e.target.checked } })} />
            <span>
              {label} <small>{hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
    </>
  );
}

/** "3 players · 3 deals · drops on", for people who can see the settings but not change them. */
export function describeSetup(setup: GameSetup): string {
  const on = RULE_OPTIONS.filter(({ key }) => setup.rules[key] !== (key === 'hints')).map(({ key, label }) => (key === 'hints' ? 'no hints' : label.toLowerCase()));
  return [`${setup.players} players`, `${setup.deals} deals`, ...on].join(' · ');
}
