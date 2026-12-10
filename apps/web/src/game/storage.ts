// Save/resume in this browser. Only the game record is stored (setup, seed, actions); resuming
// replays it. Storage can be missing or full (private windows, blocked site data), so every
// call fails quietly and the game simply isn't saved.

import { parseRecord, type GameRecord } from './record.ts';

const KEY = 'my-rummy:current-game';

export function saveGame(record: GameRecord): void {
  try {
    localStorage.setItem(KEY, JSON.stringify(record));
  } catch {
    // Not saved; the game carries on.
  }
}

export function loadSavedGame(): GameRecord | null {
  try {
    const text = localStorage.getItem(KEY);
    if (!text) return null;
    const parsed = parseRecord(text);
    return parsed.ok ? parsed.record : null;
  } catch {
    return null;
  }
}

export function clearSavedGame(): void {
  try {
    localStorage.removeItem(KEY);
  } catch {
    // Nothing to clear.
  }
}
