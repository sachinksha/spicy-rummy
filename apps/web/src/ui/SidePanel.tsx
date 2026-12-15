import { useState } from 'react';
import { isSpecialDeal, wildJokerUpfront, type PlayerView } from '@spicy-rummy/engine';
import { useSeatName } from '../game/names.ts';
import type { LogEntry } from '@spicy-rummy/protocol';
import { ScoreCard } from './ScoreCard.tsx';
import { encodeRecordText } from '../game/recordCode.ts';

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** The log shows this many latest moves until it's expanded. */
const RECENT = 4;

/**
 * Copies text that is still being made. Safari allows a copy only straight after the click, so the
 * pending text goes in a ClipboardItem; browsers without one get it with writeText.
 */
async function copyText(pending: Promise<string>): Promise<void> {
  if (typeof ClipboardItem === 'function' && navigator.clipboard?.write) {
    try {
      await navigator.clipboard.write([new ClipboardItem({ 'text/plain': pending.then((text) => new Blob([text], { type: 'text/plain' })) })]);
      return;
    } catch {
      // Fall through to writeText.
    }
  }
  await navigator.clipboard.writeText(await pending);
}

/** Scores (R29) and the timed game log (P5). */
type SidePanelProps = { view: PlayerView; log: readonly LogEntry[]; startedAt: number; /** Returns the record as text for "Copy game record". */ recordText?: () => string };

export function SidePanel({ view, log, startedAt, recordText }: SidePanelProps) {
  const seatName = useSeatName();
  const [fullLog, setFullLog] = useState(false);
  const [copied, setCopied] = useState<'copied' | 'downloaded' | null>(null);
  const copyRecord = async () => {
    if (!recordText) return;
    const code = encodeRecordText(recordText());
    try {
      await copyText(code);
      setCopied('copied');
    } catch {
      // No clipboard access (insecure origin, denied permission): download the code as a file instead.
      const url = URL.createObjectURL(new Blob([await code], { type: 'text/plain' }));
      const a = Object.assign(document.createElement('a'), { href: url, download: `spicy-rummy-${new Date(startedAt).toISOString().slice(0, 16).replace(':', '')}.txt` });
      a.click();
      URL.revokeObjectURL(url);
      setCopied('downloaded');
    }
    setTimeout(() => setCopied(null), 2500);
  };

  const special = isSpecialDeal(view.setup, view.dealIndex);
  return (
    <aside className="side">
      <section aria-label="Scores">
        <h2>
          Deal {view.dealIndex + 1} of {view.setup.deals}
          {special && <span className="tag">double points, no wild joker</span>}
          {wildJokerUpfront(view.setup) && <span className="tag">wild joker face up for all</span>}
        </h2>
        {view.setup.deals > 1 ? (
          <ScoreCard view={view} />
        ) : (
          <table className="scores">
            <thead>
              <tr>
                <th scope="col">Player</th>
                <th scope="col">Total</th>
                <th scope="col">Deals won</th>
              </tr>
            </thead>
            <tbody>
              {view.totals.map((total, seat) => (
                <tr key={seat} className={view.turn === seat ? 'active' : undefined}>
                  <th scope="row">{seatName(seat)}</th>
                  <td>{total}</td>
                  <td>{view.dealsWon[seat]}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
      <section aria-label="Game log" className="log">
        <div className="log-head">
          <h2>Game log</h2>
          {recordText && (
            <button type="button" className="link" onClick={copyRecord}>
              {copied === 'copied' ? 'Copied' : copied === 'downloaded' ? 'Downloaded' : 'Copy game record'}
            </button>
          )}
        </div>
        <ol reversed>
          {[...log].reverse().slice(0, fullLog ? undefined : RECENT).map((entry) => (
            <li key={entry.seq}>
              <time>{clock(entry.at - startedAt)}</time> {entry.text}
            </li>
          ))}
        </ol>
        {log.length > RECENT && (
          <button type="button" className="link log-toggle" aria-expanded={fullLog} onClick={() => setFullLog(!fullLog)}>
            {fullLog ? 'Show recent moves only' : `Show all ${log.length} moves`}
          </button>
        )}
      </section>
    </aside>
  );
}
