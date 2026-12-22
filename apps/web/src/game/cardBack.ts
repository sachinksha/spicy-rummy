// Which design the backs of the cards use: a per-device preference kept in localStorage, applied
// as data-card-back on <html> so every face-down card (stock, opponents, flights) picks it up from CSS.

import { readStored, writeStored } from './localKeys.ts';

export const CARD_BACKS = [
  { id: 'maroon', name: 'Maroon stripe' },
  { id: 'navy', name: 'Navy lattice' },
  { id: 'charcoal', name: 'Charcoal dot' },
  { id: 'burgundy', name: 'Burgundy and gold' },
  { id: 'slate', name: 'Slate pinstripe' },
] as const;

export type CardBackId = (typeof CARD_BACKS)[number]['id'];

const KEY = 'card-back';
const DEFAULT: CardBackId = 'maroon';
const isBack = (v: string | null): v is CardBackId => CARD_BACKS.some((b) => b.id === v);

export function cardBack(): CardBackId {
  try {
    const stored = readStored(KEY);
    return isBack(stored) ? stored : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

function apply(back: CardBackId): void {
  if (typeof document !== 'undefined') document.documentElement.dataset.cardBack = back;
}

export function setCardBack(back: CardBackId): void {
  try {
    writeStored(KEY, back === DEFAULT ? null : back);
  } catch {
    // storage blocked: the choice still holds for this visit
  }
  apply(back);
  listeners.forEach((l) => l());
}

const listeners = new Set<() => void>();
export const onCardBack = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

/** Call once at start-up, before the first render. */
export function installCardBack(): void {
  apply(cardBack());
}
