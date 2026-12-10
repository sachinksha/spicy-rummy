// Poker-style card faces drawn as one SVG on a 100 × 140 grid, so they scale to any card size.
// Corner index top-left and bottom-right, standard pip layouts for A–10, and simple original
// figures for the court cards and the printed joker.

import type { Card, NormalCard, Rank, Suit } from '@my-rummy/engine';

// U+FE0E asks for the text (not emoji) form of the suit symbols, so red suits stay our red.
const SUIT_GLYPH: Record<Suit, string> = { S: '♠︎', H: '♥︎', D: '♦︎', C: '♣︎' };
const RANK_TEXT: Record<Rank, string> = { 1: 'A', 2: '2', 3: '3', 4: '4', 5: '5', 6: '6', 7: '7', 8: '8', 9: '9', 10: '10', 11: 'J', 12: 'Q', 13: 'K' };

const L = 32;
const C = 50;
const R = 68;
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
      <text x="11" y="23" className="cf-rank" textAnchor="middle">
        {rank}
      </text>
      <text x="11" y="39" className="cf-corner-suit" textAnchor="middle">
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

/** The top half of a court figure; the bottom half is the same, turned around. */
function CourtHalf({ rank, glyph }: { rank: 11 | 12 | 13; glyph: string }) {
  return (
    <g>
      {/* robe */}
      <path d="M30 70 L34 56 Q50 48 66 56 L70 70 Z" className="cf-robe" />
      <path d="M46 52 L50 70 L54 52" className="cf-trim" />
      {/* head */}
      <circle cx="50" cy="42" r="8" className="cf-skin" />
      {rank === 13 && (
        <>
          <path d="M40 34 L40 24 L45 29 L50 21 L55 29 L60 24 L60 34 Z" className="cf-gold" />
          <path d="M43 46 Q50 56 57 46 Q50 50 43 46 Z" className="cf-beard" />
        </>
      )}
      {rank === 12 && (
        <>
          <path d="M41 40 Q41 30 50 30 Q59 30 59 40 Q59 34 50 34 Q41 34 41 40 Z" className="cf-hair" />
          <path d="M42 30 Q50 22 58 30" className="cf-gold-line" />
          <circle cx="50" cy="25" r="2" className="cf-gold" />
        </>
      )}
      {rank === 11 && (
        <>
          <path d="M40 37 Q42 27 52 28 Q60 29 61 35 Z" className="cf-robe" />
          <path d="M58 30 Q66 22 70 26 Q64 27 60 33 Z" className="cf-gold" />
        </>
      )}
      <text x="36" y="66" className="cf-court-suit" textAnchor="middle">
        {glyph}
      </text>
    </g>
  );
}

function Court({ card }: { card: NormalCard & { rank: 11 | 12 | 13 } }) {
  const glyph = SUIT_GLYPH[card.suit];
  return (
    <>
      <rect x="22" y="20" width="56" height="100" rx="3" className="cf-frame" />
      <CourtHalf rank={card.rank} glyph={glyph} />
      <g transform={flip}>
        <CourtHalf rank={card.rank} glyph={glyph} />
      </g>
      <line x1="24" y1="70" x2="76" y2="70" className="cf-divider" />
    </>
  );
}

function Joker() {
  return (
    <>
      <text x="11" y="20" className="cf-joker-index" textAnchor="middle">
        {['J', 'O', 'K', 'E', 'R'].map((ch, i) => (
          <tspan key={i} x="11" dy={i === 0 ? 0 : 11}>
            {ch}
          </tspan>
        ))}
      </text>
      <g transform={flip}>
        <text x="11" y="20" className="cf-joker-index" textAnchor="middle">
          {['J', 'O', 'K', 'E', 'R'].map((ch, i) => (
            <tspan key={i} x="11" dy={i === 0 ? 0 : 11}>
              {ch}
            </tspan>
          ))}
        </text>
      </g>
      {/* jester hat with three bells */}
      <path d="M32 66 Q30 44 22 40 Q38 40 44 54 Q46 30 50 26 Q54 30 56 54 Q62 40 78 40 Q70 44 68 66 Z" className="cf-jester-a" />
      <path d="M44 54 Q46 30 50 26 Q54 30 56 54 Q53 62 50 66 Q47 62 44 54 Z" className="cf-jester-b" />
      <circle cx="22" cy="40" r="3.5" className="cf-gold" />
      <circle cx="50" cy="25" r="3.5" className="cf-gold" />
      <circle cx="78" cy="40" r="3.5" className="cf-gold" />
      <rect x="32" y="64" width="36" height="6" rx="3" className="cf-gold" />
      {/* face */}
      <circle cx="50" cy="82" r="13" className="cf-skin" />
      <circle cx="45" cy="79" r="1.6" className="cf-ink" />
      <circle cx="55" cy="79" r="1.6" className="cf-ink" />
      <path d="M43 86 Q50 93 57 86" className="cf-smile" />
      <path d="M34 100 L40 96 L46 101 L50 96 L54 101 L60 96 L66 100 L62 112 L38 112 Z" className="cf-jester-b" />
    </>
  );
}

/** Large rank and suit only, for small cards where pips would be unreadable. */
function Compact({ card }: { card: Card }) {
  if (card.kind === 'joker') {
    return (
      <>
        <path d="M30 70 Q28 46 18 42 Q36 42 42 56 Q46 30 50 24 Q54 30 58 56 Q64 42 82 42 Q72 46 70 70 Z" className="cf-jester-a" />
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
