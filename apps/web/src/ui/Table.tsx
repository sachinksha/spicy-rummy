import type { PlayerView } from '@my-rummy/engine';
import { seatName } from '../game/describe.ts';
import { Card, CardBack } from './Card.tsx';

type TableProps = {
  view: PlayerView;
  canDrawStock: boolean;
  canDrawOpen: boolean;
  onDraw: (from: 'stock' | 'open') => void;
  /** Bot level per seat, shown as a small tag. */
  botLabels?: readonly (string | null)[];
  /** P3: why the top open card would help you, if it would. */
  openHint?: string | null;
};

/** Opponents, stock, open pile, wild joker and finish slot. */
export function Table({ view, canDrawStock, canDrawOpen, onDraw, botLabels = [], openHint = null }: TableProps) {
  const { players } = view.setup;
  const opponents = Array.from({ length: players - 1 }, (_, i) => (view.seat + 1 + i) % players); // clockwise from me (R6)
  const top = view.openPile.at(-1);

  return (
    <section className="table-top" aria-label="Table">
      <ul className="opponents">
        {opponents.map((seat) => {
          const s = view.seats[seat]!;
          return (
            <li key={seat} data-anchor={`seat-${seat}`} className={`opponent${view.turn === seat && view.phase !== 'over' ? ' active' : ''}`}>
              <span className="opponent-name">
                {seatName(seat)}
                {botLabels[seat] && <span className="tag level">{botLabels[seat]}</span>}
                {seat === view.dealer && <span className="tag">dealer</span>}
                {s.sawWildJoker && <span className="tag seen" title="Has seen the wild joker (R8)">saw joker</span>}
              </span>
              <span className="opponent-cards" aria-label={`${s.cardCount} cards`}>
                <CardBack small label="" /> × {s.cardCount}
              </span>
            </li>
          );
        })}
      </ul>

      <div className="piles">
        <div className="pile" data-anchor="stock">
          <span className="pile-label">Stock ({view.stockCount})</span>
          <button type="button" className="card back" disabled={!canDrawStock} onClick={() => onDraw('stock')} aria-label="Draw from the stock" />
        </div>
        <div className={`pile${openHint ? ' pile-hint' : ''}`} data-anchor="open" title={openHint ?? undefined}>
          <span className="pile-label">Open pile</span>
          {top ? (
            canDrawOpen ? (
              <Card card={top} ctx={view.meldContext} onClick={() => onDraw('open')} />
            ) : (
              <Card card={top} ctx={view.meldContext} />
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
          {view.wildJoker.state === 'visible' && <Card card={view.wildJoker.card} />}
          {view.wildJoker.state === 'visible' && !view.wildJoker.faceUp && <small>only players who looked</small>}
        </div>
        <div className="pile" data-anchor="finish">
          <span className="pile-label">Finish slot</span>
          {view.declaration?.finish ? <Card card={view.declaration.finish} /> : view.declaration ? <CardBack label="Finish card, face down" /> : <span className="card empty" />}
        </div>
      </div>
    </section>
  );
}
