import { wildJokerUpfront, type PlayerView, type Seat } from '@spicy-rummy/engine';
import { useSeatName } from '../game/names.ts';
import { Card, cardName } from './Card.tsx';

/**
 * R30: each player's discards for this deal, in the order they threw them, so everyone
 * can read what a player has been dropping and picking up. The game still has one open
 * pile; this is a record of it.
 */
export function DiscardPiles({ view }: { view: PlayerView }) {
  const seatName = useSeatName();
  const { players } = view.setup;
  // In a one-deal game everyone sees the wild joker from the start, so the marker would be on every card.
  const marksJoker = !wildJokerUpfront(view.setup);
  const order: Seat[] = Array.from({ length: players }, (_, i) => (view.seat + i) % players);
  const pickups = (seat: Seat) => view.discards.filter((d) => d.takenBy === seat);

  return (
    <section className="discards" aria-label="Discards by player">
      <h2 className="discards-title">Discards this deal</h2>
      {order.map((seat) => {
        const thrown = view.discards.filter((d) => d.seat === seat);
        const took = pickups(seat);
        return (
          <div key={seat} className="discard-row">
            <span className="discard-who">{seatName(seat)}</span>
            <ol className="discard-cards" aria-label={`${seatName(seat)} discarded ${thrown.length} cards`}>
              {thrown.length === 0 && <li className="discard-none">nothing yet</li>}
              {thrown.map((d) => {
                const notes = [
                  marksJoker && d.sawWildJoker && 'after seeing the wild joker',
                  d.takenBy !== null && `taken by ${seatName(d.takenBy)}`,
                  d.reshuffled && 'back in the stock',
                ].filter(Boolean);
                return (
                  <li
                    key={d.card.id}
                    data-discard-id={d.card.id}
                    className={['discard', d.takenBy !== null && 'taken', d.reshuffled && 'reshuffled', marksJoker && d.sawWildJoker && 'after-joker'].filter(Boolean).join(' ')}
                    title={[cardName(d.card), ...notes].join(', ')}
                  >
                    <Card card={d.card} small />
                    {d.takenBy !== null && <span className="discard-note">→ {seatName(d.takenBy)}</span>}
                  </li>
                );
              })}
            </ol>
            {took.length > 0 && (
              <span className="discard-took" aria-label={`${seatName(seat)} picked up ${took.map((d) => cardName(d.card)).join(', ')}`}>
                took {took.length}
              </span>
            )}
          </div>
        );
      })}
      <p className="discard-legend">
        {marksJoker && (
          <>
            <span className="legend-dot" aria-hidden="true" /> thrown after that player saw the wild joker ·{' '}
          </>
        )}
        faded: picked up or back in the stock
      </p>
    </section>
  );
}
