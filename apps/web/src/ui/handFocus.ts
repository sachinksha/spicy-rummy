import type { CardId } from '@spicy-rummy/engine';
import { useEffect, useRef } from 'react';

// The keyboard cursor in the hand is plain DOM focus on a card button, so screen readers
// follow it and Space or Enter select the card like a click. These helpers read the hand
// in reading order: each group, then the ungrouped row.

const CARD = '.hand [data-card-id] button.card';

/** Every card button in the hand, in reading order. */
export function handCards(): HTMLButtonElement[] {
  return [...document.querySelectorAll<HTMLButtonElement>(CARD)];
}

/** The hand's rows (each group, then the ungrouped row), each a list of its card buttons. */
export function handRows(): HTMLButtonElement[][] {
  return [...document.querySelectorAll<HTMLElement>('.hand > .group')]
    .map((row) => [...row.querySelectorAll<HTMLButtonElement>('[data-card-id] button.card')])
    .filter((row) => row.length > 0);
}

export function cardIdOf(el: EventTarget | Element | null): CardId | null {
  if (!(el instanceof Element) || !el.matches(CARD)) return null;
  const id = el.closest<HTMLElement>('[data-card-id]')?.dataset.cardId;
  return id === undefined ? null : Number(id);
}

/** The card the keyboard cursor is on, if any. */
export function focusedCard(): CardId | null {
  return cardIdOf(document.activeElement);
}

export function focusCard(id: CardId): boolean {
  const el = handCards().find((b) => cardIdOf(b) === id);
  el?.focus();
  return el !== undefined;
}

/**
 * Keeps the cursor on its card when the hand is rearranged. Moving a card to another
 * group remounts its button and drops focus to the page; after a discard the card is
 * gone. Either way, if the player was using the keyboard, focus goes back to the same
 * card, or to whichever card took its place.
 */
export function useHandCursor(): void {
  const last = useRef<{ id: CardId; index: number } | null>(null);
  const keyboard = useRef(false);
  useEffect(() => {
    const onFocus = (e: FocusEvent) => {
      const id = cardIdOf(e.target);
      if (id !== null) last.current = { id, index: handCards().indexOf(e.target as HTMLButtonElement) };
    };
    const onKey = () => (keyboard.current = true);
    const onPointer = () => (keyboard.current = false);
    document.addEventListener('focusin', onFocus);
    window.addEventListener('keydown', onKey, true);
    window.addEventListener('pointerdown', onPointer, true);
    return () => {
      document.removeEventListener('focusin', onFocus);
      window.removeEventListener('keydown', onKey, true);
      window.removeEventListener('pointerdown', onPointer, true);
    };
  }, []);
  useEffect(() => {
    const at = last.current;
    if (!keyboard.current || at === null) return;
    const active = document.activeElement;
    if (active !== null && active !== document.body) return;
    const cards = handCards();
    (cards.find((b) => cardIdOf(b) === at.id) ?? cards[Math.min(at.index, cards.length - 1)])?.focus();
  });
}
