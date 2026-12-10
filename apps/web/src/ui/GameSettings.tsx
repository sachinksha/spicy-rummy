// Players, deals and house rules: used by the offline setup screen and by the host in an online lobby.

import { DEAL_COUNTS, DEFAULT_HOUSE_RULES, type GameSetup, type HouseRules } from '@spicy-rummy/engine';

export const RULE_OPTIONS: { key: keyof HouseRules; label: string; hint: string; minDeals?: number; maxDeals?: number }[] = [
  { key: 'jokerFaceUp', label: 'Wild joker face up', hint: 'R8: everyone sees it from the start; off: each player unlocks it (no doubling either way)', maxDeals: 1 },
  { key: 'jokerFreeEnds', label: 'Joker-free first and last deals', hint: 'R7, R28: no wild joker in those deals, and they score double', minDeals: 3 },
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
          {DEAL_COUNTS.map((n) => (
            <label key={n} className="choice">
              <input type="radio" name={`${idPrefix}-deals`} checked={setup.deals === n} onChange={() => onChange({ ...setup, deals: n })} />
              {n}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>House rules</legend>
        {RULE_OPTIONS.filter((o) => appliesTo(o, setup.deals)).map(({ key, label, hint }) => (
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

/** Rules that are on by default: describing them means saying they're off. */
const OFF_TEXT: Partial<Record<keyof HouseRules, string>> = { hints: 'no hints', jokerFreeEnds: 'wild joker in every deal', jokerFaceUp: 'wild joker hidden' };

const appliesTo = (o: (typeof RULE_OPTIONS)[number], deals: number) => deals >= (o.minDeals ?? 1) && deals <= (o.maxDeals ?? Infinity);

/** "3 players · 3 deals · drops", for people who can see the settings but not change them. */
export function describeSetup(setup: GameSetup): string {
  const changed = RULE_OPTIONS.filter((o) => appliesTo(o, setup.deals) && setup.rules[o.key] !== DEFAULT_HOUSE_RULES[o.key]);
  const words = changed.map(({ key, label }) => OFF_TEXT[key] ?? label.toLowerCase());
  const deals = setup.deals === 1 ? '1 deal' : `${setup.deals} deals`;
  return [`${setup.players} players`, deals, ...words].join(' · ');
}
