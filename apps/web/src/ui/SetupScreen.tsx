import type { BotLevel } from '@my-rummy/bots';
import { DEFAULT_HOUSE_RULES, type DealCount, type GameSetup, type HouseRules } from '@my-rummy/engine';
import { useState } from 'react';
import { GameService } from '../game/GameService.ts';
import { parseRecord, type GameRecord } from '../game/record.ts';

const RULE_OPTIONS: { key: keyof HouseRules; label: string; hint: string }[] = [
  { key: 'hints', label: 'Hints', hint: 'P3: suggests the lowest-points grouping after a declaration' },
  { key: 'classicDeclarations', label: 'Classic declarations', hint: 'R23: no declaration check; a wrong one costs 80' },
  { key: 'noCap', label: 'No 80-point cap', hint: 'R27: losers pay full hand value' },
  { key: 'drops', label: 'Drops', hint: 'R17: leave a deal before drawing, 20 points first, 40 later' },
];

export type BotChoice = BotLevel | 'mixed';

const BOT_OPTIONS: { value: BotChoice; label: string }[] = [
  { value: 'easy', label: 'Easy' },
  { value: 'medium', label: 'Medium' },
  { value: 'hard', label: 'Hard' },
  { value: 'mixed', label: 'Mixed' },
];

type SetupProps = {
  onStart: (setup: GameSetup, bots: BotChoice) => void;
  /** The game saved in this browser, if any. */
  saved?: GameRecord | null;
  /** Resume a saved game or a pasted record. Throws if the record doesn't replay. */
  onResume?: (record: GameRecord) => void;
};

/** "Deal 2 of 3 · 4 players · last move 5 min ago", or null if the game is over or won't replay. */
function describeSaved(record: GameRecord): string | null {
  try {
    const replayed = GameService.fromRecord(record, { schedule: () => null, cancel: () => {} });
    const view = replayed.getView(record.humanSeat);
    replayed.dispose();
    if (view.status === 'finished') return null;
    const last = record.actions.at(-1)?.at ?? record.startedAt;
    const minutes = Math.max(0, Math.round((Date.now() - last) / 60000));
    const ago = minutes < 1 ? 'just now' : minutes < 60 ? `${minutes} min ago` : `${Math.round(minutes / 60)} h ago`;
    return `Deal ${view.dealIndex + 1} of ${record.setup.deals} · ${record.setup.players} players · last move ${ago}`;
  } catch {
    return null;
  }
}

export function SetupScreen({ onStart, saved: savedRecord = null, onResume }: SetupProps) {
  const [savedSummary] = useState(() => (savedRecord ? describeSaved(savedRecord) : null));
  const saved = savedSummary ? savedRecord : null;
  const [recordText, setRecordText] = useState('');
  const [recordError, setRecordError] = useState<string | null>(null);
  const resume = (record: GameRecord) => {
    try {
      onResume?.(record);
    } catch (e) {
      setRecordError(e instanceof Error ? e.message : String(e));
    }
  };
  const loadPasted = () => {
    const parsed = parseRecord(recordText);
    if (!parsed.ok) return setRecordError(parsed.message);
    resume(parsed.record);
  };

  const [players, setPlayers] = useState(3);
  const [deals, setDeals] = useState<DealCount>(3);
  const [rules, setRules] = useState<HouseRules>(DEFAULT_HOUSE_RULES);
  const [bots, setBots] = useState<BotChoice>('medium');

  return (
    <form
      className="setup"
      onSubmit={(e) => {
        e.preventDefault();
        onStart({ players, deals, rules }, bots);
      }}
    >
      <h1>My Rummy</h1>
      {saved && onResume && (
        <div className="resume">
          <div>
            <strong>Saved game</strong>
            <small>{savedSummary}</small>
          </div>
          <button type="button" className="primary" onClick={() => resume(saved)}>
            Resume
          </button>
        </div>
      )}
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
        <legend>Bots</legend>
        <div className="choices">
          {BOT_OPTIONS.map(({ value, label }) => (
            <label key={value} className="choice">
              <input type="radio" name="bots" checked={bots === value} onChange={() => setBots(value)} />
              {label}
            </label>
          ))}
        </div>
      </fieldset>
      <fieldset>
        <legend>House rules</legend>
        {RULE_OPTIONS.map(({ key, label, hint }) => (
          <label key={key} className="toggle">
            <input type="checkbox" checked={rules[key]} onChange={(e) => setRules({ ...rules, [key]: e.target.checked })} />
            <span>
              {label} <small>{hint}</small>
            </span>
          </label>
        ))}
      </fieldset>
      <button type="submit" className="primary">
        {saved ? 'Start a new game' : 'Start game'}
      </button>
      {onResume && (
        <details className="load-record">
          <summary>Load a game record</summary>
          <label>
            Paste a record copied with "Copy game record"
            <textarea value={recordText} onChange={(e) => setRecordText(e.target.value)} rows={4} spellCheck={false} />
          </label>
          <button type="button" disabled={recordText.trim() === ''} onClick={loadPasted}>
            Load and continue
          </button>
        </details>
      )}
      {recordError && (
        <p className="error" role="alert">
          {recordError}
        </p>
      )}
    </form>
  );
}
