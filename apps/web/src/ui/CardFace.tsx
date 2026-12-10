// Poker-style card faces drawn as one SVG on a 100 × 140 grid, so they scale to any card size.
// Corner index top-left and bottom-right, standard pip layouts for A–10, and simple original
// figures for the court cards and the printed joker.

import type { Card, NormalCard, Rank, Suit } from '@spicy-rummy/engine';

// U+FE0E asks for the text (not emoji) form of the suit symbols, so red suits stay our red.
const SUIT_GLYPH: Record<Suit, string> = { S: '♠︎', H: '♥︎', D: '♦︎', C: '♣︎' };
const RANK_TEXT: Record<Rank, string> = { 1: 'A', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K' };

const L = 34;
const C = 50;
const R = 66;
/** Pip centres for each rank; pips below the middle are drawn upside down, as on real cards. */
const PIPS: Partial<Record<Rank, readonly [number, number][]>> = {
  2: [[C, 30], [C, 110]],
  3: [[C, 30], [C, 70], [C, 110]],
  4: [[L, 30], [R, 30], [L, 110], [R, 110]],
  5: [[L, 30], [R, 30], [C, 70], [L, 110], [R, 110]],
  6: [[L, 30], [R, 30], [L, 70], [R, 70], [L, 110], [R, 110]],
  7: [[L, 30], [R, 30], [C, 50], [L, 70], [R, 70], [L, 110], [R, 110]],
  8: [[L, 30], [R, 30], [C, 50], [L, 70], [R, 70], [C, 90], [L, 110], [R, 110]],
  9: [[L, 30], [R, 30], [L, 57], [R, 57], [C, 70], [L, 83], [R, 83], [L, 110], [R, 110]],
  10: [[L, 30], [R, 30], [C, 43], [L, 57], [R, 57], [L, 83], [R, 83], [C, 97], [L, 110], [R, 110]],
};

const flip = 'rotate(180 50 70)';

function Corner({ rank, suit }: { rank: string; suit: string }) {
  const corner = (
    <>
      <text x="12" y="25" className={rank === '10' ? 'cf-rank cf-rank-10' : 'cf-rank'} textAnchor="middle">
        {rank}
      </text>
      <text x="12" y="44" className="cf-corner-suit" textAnchor="middle">
        {suit}
      </text>
    </>
  );
  return (
    <>
      {corner}
      <g transform={flip}>{corner}</g>
    </>
  );
}

function Pips({ card }: { card: NormalCard }) {
  const glyph = SUIT_GLYPH[card.suit];
  if (card.rank === 1) {
    return (
      <text x="50" y="86" className="cf-ace" textAnchor="middle">
        {glyph}
      </text>
    );
  }
  return (
    <>
      {PIPS[card.rank]!.map(([x, y]) => (
        <text key={`${x}-${y}`} x={x} y={y + 8} className="cf-pip" textAnchor="middle" transform={y > 70 ? `rotate(180 ${x} ${y})` : undefined}>
          {glyph}
        </text>
      ))}
    </>
  );
}

/** Emblems for the court cards, drawn in a 40 × 28 box centred on (50, 42). */
function Emblem({ rank }: { rank: 11 | 12 | 13 }) {
  if (rank === 13) {
    // Crown: five points with pearls, a jewelled band.
    return (
      <g className="cf-emblem">
        <path d="M32 54 L30 34 L39 43 L44 30 L50 40 L56 30 L61 43 L70 34 L68 54 Z" className="cf-gold" />
        <rect x="31" y="51" width="38" height="6" rx="1.5" className="cf-gold-dark" />
        {[30, 44, 56, 70].map((x) => (
          <circle key={x} cx={x} cy={x === 30 || x === 70 ? 33 : 29} r="2.2" className="cf-pearl" />
        ))}
        <circle cx="50" cy="38.5" r="2.4" className="cf-pearl" />
        <circle cx="50" cy="54" r="1.8" className="cf-jewel" />
        <circle cx="40" cy="54" r="1.4" className="cf-jewel" />
        <circle cx="60" cy="54" r="1.4" className="cf-jewel" />
      </g>
    );
  }
  if (rank === 12) {
    // Tiara: three peaks rising from a band, the centre one tallest, each tipped with a pearl.
    return (
      <g className="cf-emblem">
        <path d="M31 54 L33 44 Q37 47 40 40 Q44 46 47 36 Q48.5 32 50 28 Q51.5 32 53 36 Q56 46 60 40 Q63 47 67 44 L69 54 Z" className="cf-gold" />
        <path d="M36 52 Q42 47 50 47 Q58 47 64 52" className="cf-gold-line" />
        <rect x="30" y="52" width="40" height="5" rx="2" className="cf-gold-dark" />
        <circle cx="50" cy="27" r="2.6" className="cf-pearl" />
        <circle cx="40" cy="39" r="2" className="cf-pearl" />
        <circle cx="60" cy="39" r="2" className="cf-pearl" />
        <circle cx="33" cy="43" r="1.6" className="cf-pearl" />
        <circle cx="67" cy="43" r="1.6" className="cf-pearl" />
        <circle cx="50" cy="42" r="2.8" className="cf-jewel" />
      </g>
    );
  }
  // Jack: a heater shield with a chevron.
  return (
    <g className="cf-emblem">
      <path d="M36 28 H64 V42 Q64 54 50 60 Q36 54 36 42 Z" className="cf-gold" />
      <path d="M39 31 H61 V42 Q61 51.5 50 56.5 Q39 51.5 39 42 Z" className="cf-shield-field" />
      <path d="M39 48 L50 38 L61 48 L61 43 L50 33 L39 43 Z" className="cf-gold" />
    </g>
  );
}

function Court({ card }: { card: NormalCard & { rank: 11 | 12 | 13 } }) {
  return (
    <>
      <rect x="20" y="17" width="60" height="106" rx="5" className="cf-panel" />
      <rect x="23" y="20" width="54" height="100" rx="3.5" className="cf-panel-line" />
      <Emblem rank={card.rank} />
      <text x="50" y="98" className="cf-court-letter" textAnchor="middle">
        {RANK_TEXT[card.rank]}
      </text>
      <text x="50" y="116" className="cf-court-suit" textAnchor="middle">
        {SUIT_GLYPH[card.suit]}
      </text>
    </>
  );
}

function JokerIndex() {
  return (
    <text x="12" y="20" className="cf-joker-index" textAnchor="middle">
      {['J', 'O', 'K', 'E', 'R'].map((ch, i) => (
        <tspan key={i} x="12" dy={i === 0 ? 0 : 11}>
          {ch}
        </tspan>
      ))}
    </text>
  );
}

function Joker() {
  return (
    <>
      <JokerIndex />
      <g transform={flip}>
        <JokerIndex />
      </g>
      <rect x="24" y="17" width="52" height="106" rx="5" className="cf-joker-panel" />
      {/* jester's hat: three curling points with bells, on a band */}
      <path d="M33 74 C31 60 26 52 20 50 C30 47 38 53 42 62 C42 48 45 38 50 32 C55 38 58 48 58 62 C62 53 70 47 80 50 C74 52 69 60 67 74 Z" className="cf-joker-hat" />
      <path d="M42 62 C42 48 45 38 50 32 C55 38 58 48 58 62 C56 68 53 72 50 74 C47 72 44 68 42 62 Z" className="cf-joker-hat-mid" />
      <rect x="31" y="72" width="38" height="7" rx="3.5" className="cf-gold" />
      <circle cx="20" cy="50" r="3.2" className="cf-gold" />
      <circle cx="50" cy="31" r="3.2" className="cf-gold" />
      <circle cx="80" cy="50" r="3.2" className="cf-gold" />
      {/* a star below */}
      <path d="M50 88 L53.2 96.2 L62 96.6 L55.2 102 L57.6 110.6 L50 105.6 L42.4 110.6 L44.8 102 L38 96.6 L46.8 96.2 Z" className="cf-gold" />
    </>
  );
}

/** Large rank and suit only, for small cards where pips would be unreadable. */
function Compact({ card }: { card: Card }) {
  if (card.kind === 'joker') {
    return (
      <>
        <path d="M30 70 C28 56 23 48 16 46 C27 43 36 49 41 58 C41 44 45 32 50 26 C55 32 59 44 59 58 C64 49 73 43 84 46 C77 48 72 56 70 70 Z" className="cf-joker-hat" />
        <rect x="28" y="70" width="44" height="10" rx="5" className="cf-gold" />
        <text x="50" y="118" className="cf-compact-joker" textAnchor="middle">
          JOKER
        </text>
      </>
    );
  }
  return (
    <>
      <text x="50" y="66" className="cf-compact-rank" textAnchor="middle">
        {RANK_TEXT[card.rank]}
      </text>
      <text x="50" y="122" className="cf-compact-suit" textAnchor="middle">
        {SUIT_GLYPH[card.suit]}
      </text>
    </>
  );
}

export function CardFace({ card, compact = false }: { card: Card; compact?: boolean }) {
  return (
    <svg className="card-svg" viewBox="0 0 100 140" aria-hidden="true" focusable="false">
      {compact ? (
        <Compact card={card} />
      ) : card.kind === 'joker' ? (
        <Joker />
      ) : (
        <>
          <Corner rank={RANK_TEXT[card.rank]} suit={SUIT_GLYPH[card.suit]} />
          {card.rank >= 11 ? <Court card={card as NormalCard & { rank: 11 | 12 | 13 }} /> : <Pips card={card} />}
        </>
      )}
    </svg>
  );
}
