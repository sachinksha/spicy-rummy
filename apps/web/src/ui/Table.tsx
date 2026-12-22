import { wildJokerUpfront, type PlayerView, type Seat } from '@spicy-rummy/engine';
import { useSeatName } from '../game/names.ts';
import { Card, CardBack } from './Card.tsx';
import { SeatDiscards } from './DiscardPiles.tsx';
import { KeyHint } from './KeyHint.tsx';

type TableProps = {
  view: PlayerView;
  canDrawStock: boolean;
  canDrawOpen: boolean;
  onDraw: (from: 'stock' | 'open') => void;
  /** A bot level label per seat ("Hard"), or null for people. */
  botLabel?: (seat: number) => string | null;
  /** P3: why the top open card would help you, if it would. */
  openHint?: string | null;
  /** R30: open the full discard list, at this seat's row. */
  onShowDiscards?: (seat: Seat) => void;
};

/**
 * Where seat offset `i` (1 = next to play) sits around an oval table of `players`, as left/top
 * percentages. You are at the bottom; play goes clockwise (R6), so the next player is on your
 * left, then round the top to your right, as at a real table.
 */
export function seatPosition(i: number, players: number): { left: number; top: number } {
  const angle = Math.PI / 2 + (i * 2 * Math.PI) / players; // screen y points down, so increasing angle is clockwise
  const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
  return { left: clamp(50 + 41 * Math.cos(angle), 12, 88), top: clamp(48 + 36 * Math.sin(angle), 16, 84) };
}

/** A round table: opponents around the edge, stock, open pile, wild joker and finish slot in the middle. */
export function Table({ view, canDrawStock, canDrawOpen, onDraw, botLabel = () => null, openHint = null, onShowDiscards = () => {} }: TableProps) {
  const seatName = useSeatName();
  const { players } = view.setup;
  const opponents = Array.from({ length: players - 1 }, (_, i) => (view.seat + 1 + i) % players); // clockwise from me (R6)
  const top = view.openPile.at(-1);

  return (
    <section className={`table-top players-${players}`} aria-label="Table">
      <ul className="opponents" aria-label="Players, clockwise from you">
        {opponents.map((seat, i) => {
          const s = view.seats[seat]!;
          const { left, top: y } = seatPosition(i + 1, players);
          return (
            <li
              key={seat}
              data-anchor={`seat-${seat}`}
              style={{ left: `${left}%`, top: `${y}%` }}
              className={`opponent${view.turn === seat && view.phase !== 'over' ? ' active' : ''}${s.dropped ? ' is-dropped' : ''}`}
            >
              <span className="opponent-name">
                <span className="opponent-label">{seatName(seat)}</span>
                {botLabel(seat) && <span className="tag level">{botLabel(seat)}</span>}
                {seat === view.dealer && <span className="tag">dealer</span>}
                {s.dropped && <span className="tag dropped">dropped</span>}
                {s.sawWildJoker && !wildJokerUpfront(view.setup) && <span className="tag seen" title="Has seen the wild joker">saw joker</span>}
              </span>
              <span className="opponent-cards" aria-label={`${s.cardCount} cards`}>
                <CardBack small label="" /> × {s.cardCount}
              </span>
              <SeatDiscards view={view} seat={seat} onOpen={onShowDiscards} />
            </li>
          );
        })}
      </ul>

      <div className="piles">
        <div className="pile" data-anchor="stock">
          <span className="pile-label">
            Stock ({view.stockCount}) <KeyHint k="S" />
          </span>
          <button type="button" className="card back" disabled={!canDrawStock} onClick={() => onDraw('stock')} aria-label="Draw from the stock" />
        </div>
        <div className={`pile${openHint ? ' pile-hint' : ''}`} data-anchor="open" title={openHint ?? undefined}>
          <span className="pile-label">
            Open pile <KeyHint k="O" />
          </span>
          {top ? (
            canDrawOpen ? (
              <Card card={top} ctx={view.meldContext} onClick={() => onDraw('open')} compactOnPhone />
            ) : (
              <Card card={top} ctx={view.meldContext} compactOnPhone />
            )
          ) : (
            <span className="card empty" aria-label="Open pile is empty" />
          )}
          {openHint && <small className="hint-text">{openHint}</small>}
        </div>
        <div className="pile">
          <span className="pile-label">Wild joker</span>
          {view.wildJoker.state === 'none' && <span className="card empty" aria-label="No wild joker this deal">none</span>}
          {view.wildJoker.state === 'hidden' && <CardBack label="Wild joker, face down" />}
          {view.wildJoker.state === 'visible' && <Card card={view.wildJoker.card} compactOnPhone />}
          {view.wildJoker.state === 'visible' && !view.wildJoker.faceUp && <small>only players who looked</small>}
        </div>
        <div className="pile" data-anchor="finish">
          <span className="pile-label">Finish slot</span>
          {view.declaration?.finish ? <Card card={view.declaration.finish} compactOnPhone /> : view.declaration ? <CardBack label="Finish card, face down" /> : <span className="card empty" />}
        </div>
      </div>
      {/* P3 on phones: the piles are too narrow for the hint under the open card, so it gets its own line (CSS shows one or the other). */}
      {openHint && (
        <p className="hint-line">
          Open pile: {openHint}
        </p>
      )}
      <div className={`seat-you${view.turn === view.seat && view.phase !== 'over' ? ' active' : ''}`} style={{ left: '50%', top: '93%' }}>
        You{view.dealer === view.seat && <span className="tag">dealer</span>}
        {view.seats[view.seat]?.dropped && <span className="tag dropped">dropped</span>}
        <SeatDiscards view={view} seat={view.seat} onOpen={onShowDiscards} />
      </div>
    </section>
  );
}
