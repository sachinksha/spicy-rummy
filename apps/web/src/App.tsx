import { cardLabel, DEFAULT_HOUSE_RULES, startDeal, type Card, type GameSetup } from '@my-rummy/engine';
import { useMemo, useState } from 'react';

// Milestone 1 placeholder: proves the web app can use the engine.
// The real table (GameService + useSyncExternalStore) arrives in milestone 4.

const SETUP: GameSetup = { players: 4, deals: 5, rules: DEFAULT_HOUSE_RULES };
const SUIT_ORDER = { S: 0, H: 1, C: 2, D: 3 } as const;

const sortHand = (hand: readonly Card[]) =>
  [...hand].sort((a, b) => {
    if (a.kind === 'joker' || b.kind === 'joker') return a.kind === 'joker' ? 1 : -1;
    return SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit] || a.rank - b.rank;
  });

export function App() {
  const [seed, setSeed] = useState(() => crypto.randomUUID().slice(0, 8));
  const deal = useMemo(() => startDeal(SETUP, seed, 1, 0), [seed]);
  const hand = sortHand(deal.hands[0] ?? []);

  return (
    <main className="table">
      <h1>My Rummy</h1>
      <p className="meta">
        Seed <code>{seed}</code> · {SETUP.players} players · stock {deal.stock.length} · wild joker{' '}
        {deal.wildJoker ? 'face down (R8)' : 'none this deal (R7)'}
      </p>
      <section aria-label="Open pile" className="pile">
        <span className="label">Open pile</span>
        {deal.openPile.at(-1) && <CardFace card={deal.openPile.at(-1)!} />}
      </section>
      <section aria-label="Your hand" className="hand">
        {hand.map((card) => (
          <CardFace key={card.id} card={card} />
        ))}
      </section>
      <button type="button" onClick={() => setSeed(crypto.randomUUID().slice(0, 8))}>
        Deal again
      </button>
    </main>
  );
}

function CardFace({ card }: { card: Card }) {
  const red = card.kind === 'normal' && (card.suit === 'H' || card.suit === 'D');
  return <span className={`card${red ? ' red' : ''}`}>{cardLabel(card)}</span>;
}
