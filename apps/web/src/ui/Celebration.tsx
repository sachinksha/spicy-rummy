// The flourish when a deal or the game ends: a banner plus a burst of card suits, chillies
// and confetti in spice colours. Purely decorative: it sits above everything, takes no
// clicks, is hidden from screen readers (the result dialog says what happened), and clears
// itself after a few seconds. With reduced motion only a still banner shows.

import type { PlayerView } from '@spicy-rummy/engine';
import { useEffect, useRef, useState, type CSSProperties } from 'react';
import { endSound, type EndMoment } from '../game/useSounds.ts';

export type { EndMoment };

/** How long each moment stays on screen, in ms. */
export const CELEBRATION_MS: Record<EndMoment, number> = { gameWon: 5200, gameOver: 3600, dealWon: 2600, dealLost: 0 };

const BANNER: Record<EndMoment, { title: string; sub?: string } | null> = {
  gameWon: { title: 'You won!', sub: 'Shabash! The game is yours' },
  gameOver: { title: 'Game over', sub: 'Better luck next game' },
  dealWon: { title: 'Deal won!' },
  dealLost: null,
};

// Chilli red, saffron, turmeric, mint, kumkum pink, and card white.
const SPICE = ['#d7263d', '#ff9933', '#f2c14e', '#3fbf7f', '#e2457a', '#fffdf7'];
const MUTED = ['#c9d8cd', '#9fb4a6', '#e8e2cf'];
const SUITS = ['♠', '♥', '♦', '♣'];

type Kind = 'suit' | 'chilli' | 'paper';
type Particle = { id: number; kind: Kind; glyph: string; color: string; style: CSSProperties };

const rand = (min: number, max: number) => min + Math.random() * (max - min);
const pick = <T,>(list: readonly T[]) => list[Math.floor(Math.random() * list.length)]!;

/** Pieces that fly out from the middle of the screen and fall. */
function burst(count: number, palette: readonly string[], idFrom: number): Particle[] {
  return Array.from({ length: count }, (_, i) => {
    const kind: Kind = i % 5 === 0 ? 'chilli' : i % 2 === 0 ? 'suit' : 'paper';
    const glyph = pick(SUITS);
    const angle = rand(0, Math.PI * 2);
    const power = rand(18, 46);
    return {
      id: idFrom + i,
      kind,
      glyph,
      color: kind === 'suit' ? (glyph === '♥' || glyph === '♦' ? '#d7263d' : '#1d1d1f') : pick(palette),
      style: {
        '--dx': `${Math.cos(angle) * power}vw`,
        '--dy': `${Math.sin(angle) * power * 0.8 - 12}vh`,
        '--spin': `${rand(-720, 720)}deg`,
        '--size': `${rand(0.8, 1.7)}`,
        '--delay': `${rand(0, 0.25)}s`,
        '--dur': `${rand(1.6, 2.6)}s`,
      } as CSSProperties,
    };
  });
}

/** Pieces that drift down from above the screen. */
function rain(count: number, palette: readonly string[], idFrom: number, slow = false): Particle[] {
  return Array.from({ length: count }, (_, i) => {
    const kind: Kind = i % 4 === 0 ? 'chilli' : i % 3 === 0 ? 'suit' : 'paper';
    const glyph = pick(SUITS);
    return {
      id: idFrom + i,
      kind,
      glyph,
      color: kind === 'suit' && !slow ? (glyph === '♥' || glyph === '♦' ? '#d7263d' : '#1d1d1f') : pick(palette),
      style: {
        '--x': `${rand(0, 100)}vw`,
        '--sway': `${rand(-12, 12)}vw`,
        '--spin': `${rand(-540, 540)}deg`,
        '--size': `${rand(0.7, 1.5)}`,
        '--delay': `${rand(0, slow ? 1.6 : 2.2)}s`,
        '--dur': `${rand(slow ? 3 : 2.4, slow ? 4.2 : 3.6)}s`,
      } as CSSProperties,
    };
  });
}

function particlesFor(moment: EndMoment): { bursts: Particle[]; drops: Particle[] } {
  switch (moment) {
    case 'gameWon':
      return { bursts: burst(70, SPICE, 0), drops: rain(90, SPICE, 1000) };
    case 'dealWon':
      return { bursts: burst(42, SPICE, 0), drops: [] };
    case 'gameOver':
      return { bursts: [], drops: rain(26, MUTED, 1000, true) };
    case 'dealLost':
      return { bursts: [], drops: [] };
  }
}

function Piece({ p, motion }: { p: Particle; motion: 'burst' | 'rain' }) {
  const className = `confetti confetti-${motion} confetti-${p.kind}`;
  if (p.kind === 'chilli') {
    return (
      <span className={className} style={p.style}>
        <svg viewBox="0 0 24 24" width="1em" height="1em">
          <path d="M6 9c2-1 4 0 6 2s5 6 9 7c-5 3-11 1-14-2S4 10 6 9z" fill={p.color === '#fffdf7' ? '#d7263d' : p.color} />
          <path d="M6 9c-1-2 0-4 2-5" stroke="#3fbf7f" strokeWidth="2" fill="none" strokeLinecap="round" />
        </svg>
      </span>
    );
  }
  return (
    <span className={className} style={{ ...p.style, color: p.color, ...(p.kind === 'paper' ? { background: p.color } : {}) }}>
      {p.kind === 'suit' ? p.glyph : null}
    </span>
  );
}

function prefersReducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/** The effect for one end of a deal or game. Calls onDone when it has played out. */
export function Celebration({ moment, onDone }: { moment: EndMoment; onDone: () => void }) {
  const [{ bursts, drops }] = useState(() => (prefersReducedMotion() ? { bursts: [], drops: [] } : particlesFor(moment)));
  const done = useRef(onDone);
  useEffect(() => {
    done.current = onDone;
  });

  useEffect(() => {
    const timer = setTimeout(() => done.current(), CELEBRATION_MS[moment]);
    return () => clearTimeout(timer);
  }, [moment]);

  const banner = BANNER[moment];
  if (!banner) return null;
  return (
    <div className={`celebration celebration-${moment}`} aria-hidden="true" data-testid="celebration">
      {moment === 'gameWon' && <div className="celebration-rays" />}
      {bursts.map((p) => (
        <Piece key={p.id} p={p} motion="burst" />
      ))}
      {drops.map((p) => (
        <Piece key={p.id} p={p} motion="rain" />
      ))}
      <div className="celebration-banner">
        <div className="celebration-fan">
          {SUITS.map((s) => (
            <span key={s} className={`celebration-card${s === '♥' || s === '♦' ? ' red' : ''}`}>
              {s}
            </span>
          ))}
        </div>
        <strong>{banner.title}</strong>
        {banner.sub && <span>{banner.sub}</span>}
      </div>
    </div>
  );
}

/**
 * Which effect to play, if any: set when this screen sees a deal or the game end, the same
 * moments the end jingles play (so reloading a finished deal stays quiet), and cleared once
 * it has played or the next deal starts.
 */
export function useEndMoment(view: PlayerView): [EndMoment | null, () => void] {
  const status = useRef(view.status);
  const [moment, setMoment] = useState<EndMoment | null>(null);
  useEffect(() => {
    const m = endSound(status.current, view);
    status.current = view.status;
    if (m) setMoment(m);
    else if (view.status === 'playing') setMoment(null);
  }, [view]);
  return [moment, () => setMoment(null)];
}
