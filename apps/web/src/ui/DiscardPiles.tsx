import { useEffect, useRef } from 'react';
import { wildJokerUpfront, type PlayerView, type Seat } from '@spicy-rummy/engine';
import { useSeatName } from '../game/names.ts';
import { Card, cardName } from './Card.tsx';

// R30: each player's discards for this deal, in the order they threw them, so everyone can
// read what a player has been dropping and picking up. The game still has one open pile;
// this is a record of it. Each seat at the table shows its last few (SeatDiscards); tapping
// them opens every player's full list (DiscardsDialog).

type Discard = PlayerView['discards'][number];

/** How many of a seat's latest discards sit on the table. Phones show fewer (CSS). */
export const SEAT_DISCARDS_SHOWN = 3;

function DiscardCard({ d, marksJoker, showTaker }: { d: Discard; marksJoker: boolean; showTaker: boolean }) {
  const seatName = useSeatName();
  const notes = [marksJoker && d.sawWildJoker && 'after seeing the wild joker', d.takenBy !== null && `taken by ${seatName(d.takenBy)}`, d.reshuffled && 'back in the stock'].filter(Boolean);
  return (
    <li
      data-discard-id={d.card.id}
      className={['discard', d.takenBy !== null && 'taken', d.reshuffled && 'reshuffled', marksJoker && d.sawWildJoker && 'after-joker'].filter(Boolean).join(' ')}
      title={[cardName(d.card), ...notes].join(', ')}
    >
      <Card card={d.card} small />
      {showTaker && d.takenBy !== null && <span className="discard-note">→ {seatName(d.takenBy)}</span>}
    </li>
  );
}

/** In a one-deal game everyone sees the wild joker from the start, so the marker would be on every card. */
const marksJokerFor = (view: PlayerView) => !wildJokerUpfront(view.setup);

/** A seat's latest discards, newest on the right, as a button that opens the full list. */
export function SeatDiscards({ view, seat, onOpen }: { view: PlayerView; seat: Seat; onOpen: (seat: Seat) => void }) {
  const seatName = useSeatName();
  const thrown = view.discards.filter((d) => d.seat === seat);
  if (thrown.length === 0) return null;
  const shown = thrown.slice(-SEAT_DISCARDS_SHOWN);
  const hidden = thrown.length - shown.length;
  return (
    <button
      type="button"
      className="seat-discards"
      onClick={() => onOpen(seat)}
      aria-label={`${seatName(seat)} discarded ${thrown.length}, latest ${cardName(thrown.at(-1)!.card)}. Show all discards`}
    >
      {hidden > 0 && <span className="seat-discards-more">+{hidden}</span>}
      <ol aria-hidden="true">
        {shown.map((d) => (
          <DiscardCard key={d.card.id} d={d} marksJoker={marksJokerFor(view)} showTaker={false} />
        ))}
      </ol>
    </button>
  );
}

/** Every player's discards this deal, one row each, starting with you. */
export function DiscardPiles({ view, focus = null }: { view: PlayerView; focus?: Seat | null }) {
  const seatName = useSeatName();
  const { players } = view.setup;
  const marksJoker = marksJokerFor(view);
  const order: Seat[] = Array.from({ length: players }, (_, i) => (view.seat + i) % players);

  return (
    <section className="discards" aria-label="Discards by player">
      {order.map((seat) => {
        const thrown = view.discards.filter((d) => d.seat === seat);
        const took = view.discards.filter((d) => d.takenBy === seat);
        return (
          <div key={seat} className={`discard-row${seat === focus ? ' focus' : ''}`} data-discard-row={seat}>
            <span className="discard-who">{seatName(seat)}</span>
            <ol className="discard-cards" aria-label={`${seatName(seat)} discarded ${thrown.length} cards`}>
              {thrown.length === 0 && <li className="discard-none">nothing yet</li>}
              {thrown.map((d) => (
                <DiscardCard key={d.card.id} d={d} marksJoker={marksJoker} showTaker />
              ))}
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

/** The full list in a dialog, opened from a seat, with that seat's row picked out. */
export function DiscardsDialog({ view, focus, onClose }: { view: PlayerView; focus: Seat | null; onClose: () => void }) {
  const close = useRef<HTMLButtonElement>(null);
  const body = useRef<HTMLDivElement>(null);
  useEffect(() => {
    close.current?.focus();
    if (focus !== null) body.current?.querySelector(`[data-discard-row="${focus}"]`)?.scrollIntoView?.({ block: 'nearest' });
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, [focus, onClose]);

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="discards-title" onClick={(e) => e.target === e.currentTarget && onClose()}>
      <div className="result discards-dialog" ref={body}>
        <div className="rules-head">
          <h2 id="discards-title">Discards this deal</h2>
          <button type="button" ref={close} onClick={onClose}>
            Close
          </button>
        </div>
        <DiscardPiles view={view} focus={focus} />
      </div>
    </div>
  );
}
