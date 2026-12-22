// Bringing the page back to the top when a new view starts (a new deal, a redeal, the setup
// screen after a game), so it isn't left scrolled to where the last, longer view was. Slow and
// eased, so it reads as the page moving, not jumping; any wheel, touch, click or key from the
// player stops it at once. Instant with reduced motion. A no-op when already at the top.

import { useEffect, useRef } from 'react';

const STOP_ON = ['wheel', 'touchstart', 'pointerdown', 'keydown'] as const;
let stopCurrent: (() => void) | null = null;

const reducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2);

export function scrollPageToTop(): void {
  stopCurrent?.();
  const from = window.scrollY;
  if (from < 2) return;
  if (reducedMotion() || typeof requestAnimationFrame !== 'function') {
    window.scrollTo(0, 0);
    return;
  }
  // Longer for longer distances, within limits: about half a second to just under a second.
  const duration = Math.min(900, 450 + from * 0.4);
  const start = performance.now();
  let frame = 0;
  const stop = () => {
    cancelAnimationFrame(frame);
    STOP_ON.forEach((e) => removeEventListener(e, stop));
    if (stopCurrent === stop) stopCurrent = null;
  };
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / duration);
    window.scrollTo(0, Math.round(from * (1 - easeInOut(t))));
    if (t < 1) frame = requestAnimationFrame(step);
    else stop();
  };
  STOP_ON.forEach((e) => addEventListener(e, stop, { passive: true }));
  stopCurrent = stop;
  frame = requestAnimationFrame(step);
}

/**
 * Scrolls to the top whenever `key` changes after the first render; never on the first render
 * itself. A null key is a pause: nothing scrolls, and the next key is compared with the one before.
 */
export function useScrollToTopOnChange(key: unknown): void {
  const last = useRef(key);
  useEffect(() => {
    if (key === null || Object.is(last.current, key)) return;
    last.current = key;
    scrollPageToTop();
  }, [key]);
}
