// Point 6: a card flies from where it came from to where it went whenever someone draws,
// discards, undoes a discard or declares. Purely visual: it reads the log and the DOM, never
// game state. It animates a clone of a card element that is already on screen (the card in
// your hand, the open pile's top card, the discard row, or the stock's back), so it needs no
// React state. Skipped when the system asks for reduced motion or can't animate (tests).

import type { PlayerView } from '@spicy-rummy/engine';
import { useLayoutEffect, useRef } from 'react';
import type { LogEntry } from '@spicy-rummy/protocol';

const DURATION_MS = 380;

const $ = (selector: string) => document.querySelector<HTMLElement>(selector);
const cardIn = (name: string) => $(`[data-anchor="${name}"] .card`) ?? $(`[data-anchor="${name}"]`);

export function CardFlights({ view, log }: { view: PlayerView; log: readonly LogEntry[] }) {
  const layer = useRef<HTMLDivElement>(null);
  const seen = useRef(log.length);
  // Where each hand card was after the last render: a discarded card has left the DOM by now.
  const lastRects = useRef(new Map<number, DOMRect>());

  useLayoutEffect(() => {
    const fresh = log.slice(seen.current);
    seen.current = log.length;
    const host = layer.current;
    const canAnimate = host !== null && typeof host.animate === 'function' && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (!canAnimate) return;

    const me = view.seat;
    for (const { action: a } of fresh) {
      // from: a rectangle; to: the element where the card ends up; face: an element to clone.
      let from: DOMRect | null = null;
      let to: HTMLElement | null = null;
      let face: HTMLElement | null = null;
      if (a.type === 'draw') {
        from = cardIn(a.from)?.getBoundingClientRect() ?? null;
        if (a.player === me) {
          const newest = view.hand.at(-1); // the engine appends the drawn card
          to = newest ? $(`[data-card-id="${newest.id}"]`) : null;
          face = to;
        } else {
          to = $(`[data-anchor="seat-${a.player}"] .card`);
          const taken = view.discards.findLast((d) => d.takenBy === a.player);
          face = a.from === 'open' && taken ? $(`[data-discard-id="${taken.card.id}"] .card`) : cardIn('stock');
        }
      } else if (a.type === 'discard' || a.type === 'declare') {
        const id = a.type === 'discard' ? a.card : a.finish;
        from = a.player === me ? (lastRects.current.get(id) ?? null) : ($(`[data-anchor="seat-${a.player}"] .card`)?.getBoundingClientRect() ?? null);
        to = cardIn(a.type === 'discard' ? 'open' : 'finish');
        face = to; // the open pile now shows the discard; the finish card is face down (R21)
      } else if (a.type === 'undoDiscard' && a.player === me) {
        from = cardIn('open')?.getBoundingClientRect() ?? null;
        const back = view.hand.at(-1);
        to = back ? $(`[data-card-id="${back.id}"]`) : null;
        face = to;
      }
      if (from && to && face) fly(host, from, to, face);
    }
  }, [log, view]);

  // Runs after the flights effect: remember where hand cards are for the next discard.
  useLayoutEffect(() => {
    const rects = new Map<number, DOMRect>();
    for (const el of document.querySelectorAll<HTMLElement>('[data-card-id]')) rects.set(Number(el.dataset.cardId), el.getBoundingClientRect());
    lastRects.current = rects;
  });

  return <div ref={layer} className="flights" aria-hidden="true" />;
}

/** Animates a copy of `face` from `from` to where `to` sits, hiding `to` until it lands. */
function fly(host: HTMLElement, from: DOMRect, to: HTMLElement, face: HTMLElement) {
  const end = to.getBoundingClientRect();
  if (end.width === 0) return;
  const clone = face.cloneNode(true) as HTMLElement;
  clone.removeAttribute('data-card-id');
  clone.classList.add('flying');
  Object.assign(clone.style, { left: `${end.left}px`, top: `${end.top}px`, width: `${end.width}px`, height: `${end.height}px`, transform: '' });
  host.append(clone);
  // Opacity, not visibility: a hidden element can't take focus, and the keyboard cursor jumps
  // to a drawn card while it is still in flight.
  const previous = to.style.opacity;
  to.style.opacity = '0';
  const scale = from.width / end.width || 1;
  const animation = clone.animate(
    [
      { transform: `translate(${from.left - end.left}px, ${from.top - end.top}px) scale(${scale})` },
      { transform: 'translate(0, 0) scale(1)' },
    ],
    { duration: DURATION_MS, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' },
  );
  const finish = () => {
    clone.remove();
    to.style.opacity = previous;
  };
  animation.onfinish = finish;
  animation.oncancel = finish;
}
