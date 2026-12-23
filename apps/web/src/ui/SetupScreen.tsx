import type { BotLevel } from '@spicy-rummy/bots';
import { DEFAULT_HOUSE_RULES, type GameSetup } from '@spicy-rummy/engine';
import { useState } from 'react';
import { GameService } from '../game/GameService.ts';
import { parseRecord, type GameRecord } from '../game/record.ts';
import { decodeRecordText } from '../game/recordCode.ts';
import { DealPlan } from './DealPlan.tsx';
import { Logo } from './Logo.tsx';
import { GameSettings } from './GameSettings.tsx';
import { PlayOnline } from './PlayOnline.tsx';
import { RejoinRoom } from './RejoinRoom.tsx';
import { RulesButton } from './Rules.tsx';
import { SettingsButton } from './Settings.tsx';
import { IS_TOUCH, useShortcuts } from '../game/useShortcuts.ts';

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
  /** Go to an online room (created or joined). */
  onOnline?: (code: string) => void;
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

export function SetupScreen({ onStart, saved: savedRecord = null, onResume, onOnline }: SetupProps) {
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
  const loadPasted = async () => {
    const decoded = await decodeRecordText(recordText);
    if (!decoded.ok) return setRecordError(decoded.message);
    const parsed = parseRecord(decoded.json);
    if (!parsed.ok) return setRecordError(parsed.message);
    resume(parsed.record);
  };

  const [setup, setSetup] = useState<GameSetup>({ players: 3, deals: 5, rules: DEFAULT_HOUSE_RULES });
  const [bots, setBots] = useState<BotChoice>('mixed');
  // Enter on the page (not on a control, which has its own Enter) resumes the saved game, or starts one.
  const onPage = () => document.activeElement === null || document.activeElement === document.body;
  useShortcuts({ Enter: () => (onPage() ? (saved ? resume(saved) : onStart(setup, bots)) : false) }, true);

  return (
    <form
      className="setup"
      onSubmit={(e) => {
        e.preventDefault();
        onStart(setup, bots);
      }}
    >
      <div className="setup-head">
        <h1>
          <Logo size={44} />
          Spicy Rummy
        </h1>
        <div className="setup-head-buttons">
          <SettingsButton />
          <RulesButton />
        </div>
      </div>
      {onOnline && <RejoinRoom onOnline={onOnline} />}
      {saved && onResume && (
        <div className="resume">
          <div>
            <strong>Saved game</strong>
            <small>{savedSummary}</small>
          </div>
          <button type="button" className="primary" onClick={() => resume(saved)} aria-keyshortcuts="Enter" {...(IS_TOUCH ? {} : { title: 'Resume (Enter)' })}>
            Resume
          </button>
        </div>
      )}
      <GameSettings setup={setup} onChange={setSetup} playersLegend="Players (you plus bots)" />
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
      <DealPlan setup={setup} />
      <button type="submit" className="primary" {...(saved || IS_TOUCH ? {} : { title: 'Start game (Enter)', 'aria-keyshortcuts': 'Enter' })}>
        {saved ? 'Start a new game' : 'Start game'}
      </button>
      {onOnline && <PlayOnline onOnline={onOnline} />}
      {onResume && (
        <details className="load-record">
          <summary>Load a game record</summary>
          <label>
            Paste the code from "Copy game record"
            <textarea value={recordText} onChange={(e) => setRecordText(e.target.value)} rows={4} spellCheck={false} />
          </label>
          <button type="button" disabled={recordText.trim() === ''} onClick={() => void loadPasted()}>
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
