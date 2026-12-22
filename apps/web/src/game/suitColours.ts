// Four-colour suits: clubs green and diamonds blue, as in online poker, so the two black suits
// (and the two red ones) differ by colour as well as shape. On small cards ♣ and ♠ are both dark
// blobs; colour tells them apart at any size. A per-device preference kept in localStorage, on by
// default, applied as a class on <html> so every card face picks it up from CSS.

import { readStored, writeStored } from './localKeys.ts';

const KEY = 'suit-colours';
const CLASS = 'four-colour';

export function fourColourSuits(): boolean {
  try {
    return readStored(KEY) !== 'two';
  } catch {
    return true;
  }
}

function apply(on: boolean): void {
  if (typeof document !== 'undefined') document.documentElement.classList.toggle(CLASS, on);
}

export function setFourColourSuits(on: boolean): void {
  try {
    writeStored(KEY, on ? 'four' : 'two');
  } catch {
    // storage blocked: the switch still works for this visit
  }
  apply(on);
  listeners.forEach((l) => l());
}

const listeners = new Set<() => void>();
export const onSuitColours = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Call once at start-up, before the first render. */
export function installSuitColours(): void {
  apply(fourColourSuits());
}
