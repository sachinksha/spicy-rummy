import { isSpecialDeal, type DealRecord, type PlayerView, type Seat } from '@spicy-rummy/engine';
import { useSeatName } from '../game/names.ts';

/** The deal each played column shows: the one that counted (a void deal is replayed under the same number). */
function countedDeals(history: readonly DealRecord[]): Map<number, DealRecord> {
  const deals = new Map<number, DealRecord>();
  for (const record of history) if (record.counted) deals.set(record.dealIndex, record);
  return deals;
}

function wonBy(record: DealRecord): Seat | null {
  const o = record.outcome;
  return o.kind === 'declared' || o.kind === 'others-dropped' ? o.winner : null;
}

/**
 * Every player's points deal by deal, and the running total (R29). A star marks the deal a
 * player won; deals won break a tie for the lowest total (R2). Deals not played yet stay blank.
 */
export function ScoreCard({ view, highlight = 'turn' }: { view: PlayerView; highlight?: 'turn' | 'winners' }) {
  const seatName = useSeatName();
  const deals = countedDeals(view.history);
  const columns = Array.from({ length: view.setup.deals }, (_, i) => i);
  const current = view.status === 'playing' ? view.dealIndex : null;
  const rowClass = (seat: Seat) =>
    (highlight === 'winners' ? view.winners?.includes(seat) : view.status === 'playing' && view.turn === seat) ? 'active' : undefined;

  return (
    <table className="scores score-card">
      <caption className="sr-only">Points by deal. A star marks the deal a player won.</caption>
      <thead>
        <tr>
          <th scope="col">Player</th>
          {columns.map((i) => (
            <th
              key={i}
              scope="col"
              className={`deal-col${i === current ? ' current' : ''}`}
              aria-label={`Deal ${i + 1}${isSpecialDeal(view.setup, i) ? ', double points' : ''}`}
              title={`Deal ${i + 1}${isSpecialDeal(view.setup, i) ? ': double points' : ''}`}
            >
              {i + 1}
              {isSpecialDeal(view.setup, i) && <small>×2</small>}
            </th>
          ))}
          <th scope="col" className="total-col">
            Total
          </th>
        </tr>
      </thead>
      <tbody>
        {view.totals.map((total, seat) => (
          <tr key={seat} className={rowClass(seat)}>
            <th scope="row" title={seatName(seat)}>{seatName(seat)}</th>
            {columns.map((i) => {
              const record = deals.get(i);
              const won = record !== undefined && wonBy(record) === seat;
              return (
                <td key={i} className={`deal-col${i === current ? ' current' : ''}${won ? ' won' : ''}`}>
                  {record ? (
                    <>
                      {record.score.seats[seat]?.points ?? 0}
                      {won && (
                        <>
                          <span className="star" aria-hidden="true">
                            ★
                          </span>
                          <span className="sr-only">, won the deal</span>
                        </>
                      )}
                    </>
                  ) : (
                    <>
                      <span className="unplayed" aria-hidden="true">
                        –
                      </span>
                      <span className="sr-only">not played</span>
                    </>
                  )}
                </td>
              );
            })}
            <td className="total-col">{total}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
