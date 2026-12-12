import { useEffect, useRef } from 'react';

/**
 * Keyboard shortcuts as a map from key to handler, after Star Hop's. Keys are lower-case
 * single characters or KeyboardEvent.key names ("ArrowLeft", "Escape", " "). Shift is
 * written out for letters and named keys ("shift+u", "shift+ArrowLeft"), but not for
 * symbols that need it to type ("?"). Chords with Ctrl (or Cmd on a Mac) are "mod+z".
 *
 * Ignored while typing in a field, with Alt held, or when `enabled` is false (a dialog
 * is open and handles its own keys). A handler returns false when it did nothing, so
 * the key keeps its normal behaviour. Held keys repeat only for the arrow keys.
 */
export function useShortcuts(handlers: Record<string, (e: KeyboardEvent) => boolean | void>, enabled: boolean): void {
  // Latest handlers, so the listener is attached once and never goes stale.
  const ref = useRef(handlers);
  useEffect(() => {
    ref.current = handlers;
  });

  useEffect(() => {
    if (!enabled) return;
    const onKey = (e: KeyboardEvent) => {
      const key = shortcutKey(e);
      if (key === null) return;
      if (e.repeat && !key.includes('Arrow')) return;
      const handler = ref.current[key];
      if (!handler) return;
      if (handler(e) !== false) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [enabled]);
}

/** The name a keydown has in a shortcut map, or null when shortcuts should leave it alone. */
export function shortcutKey(e: KeyboardEvent): string | null {
  if (e.defaultPrevented || e.altKey || e.isComposing) return null;
  const target = e.target as HTMLElement | null;
  if (target && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))) return null;
  // A dialog (rules, discards, deal result) has keys of its own.
  if (target?.closest?.('[role="dialog"]')) return null;
  const letter = e.key.length === 1 && /[a-z]/i.test(e.key);
  const plain = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const shift = e.shiftKey && (letter || e.key.length > 1) ? 'shift+' : '';
  return `${e.ctrlKey || e.metaKey ? 'mod+' : ''}${shift}${plain}`;
}

/** True on touch-only devices, where keyboard hints make no sense. */
export const IS_TOUCH = typeof window !== 'undefined' && window.matchMedia?.('(hover: none) and (pointer: coarse)')?.matches === true;
