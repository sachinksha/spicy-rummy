import { isSpecialDeal, type PlayerView } from '@my-rummy/engine';
import { seatName } from '../game/describe.ts';
import type { LogEntry } from '../game/GameService.ts';

const clock = (ms: number) => {
  const s = Math.max(0, Math.round(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Scores (R29) and the timed game log (P5). */
export function SidePanel({ view, log, startedAt }: { view: PlayerView; log: readonly LogEntry[]; startedAt: number }) {
  const special = isSpecialDeal(view.setup, view.dealIndex);
  return (
    <aside className="side">
      <section aria-label="Scores">
        <h2>
          Deal {view.dealIndex + 1} of {view.setup.deals}
          {special && <span className="tag">double points, no wild joker</span>}
        </h2>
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
      </section>
      <section aria-label="Game log" className="log">
        <h2>Game log</h2>
        <ol reversed>
          {[...log].reverse().map((entry) => (
            <li key={entry.seq}>
              <time>{clock(entry.at - startedAt)}</time> {entry.text}
            </li>
          ))}
        </ol>
      </section>
    </aside>
  );
}
