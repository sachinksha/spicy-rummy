// Save/resume in this browser. Only the game record is stored (setup, seed, actions); resuming
// replays it. Storage can be missing or full (private windows, blocked site data), so every
// call fails quietly and the game simply isn't saved.

import { readStored, writeStored } from './localKeys.ts';
import { parseRecord, type GameRecord } from './record.ts';

const KEY = 'current-game';

export function saveGame(record: GameRecord): void {
  try {
    writeStored(KEY, JSON.stringify(record));
  } catch {
    // Not saved; the game carries on.
  }
}

export function loadSavedGame(): GameRecord | null {
  try {
    const text = readStored(KEY);
    if (!text) return null;
    const parsed = parseRecord(text);
    return parsed.ok ? parsed.record : null;
  } catch {
    return null;
  }
}

export function clearSavedGame(): void {
  try {
    writeStored(KEY, null);
  } catch {
    // Nothing to clear.
  }
}
