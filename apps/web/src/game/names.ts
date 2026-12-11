// Seat names for the UI. Offline: "You" and a bot name from content/botNames.ts. Online: the players' own names.
// GameScreen provides the client's nameOf; components read it with useSeatName().

import type { BotLevel } from '@spicy-rummy/bots';
import { seatName, type SeatNamer } from '@spicy-rummy/protocol';
import { createContext, useContext } from 'react';
import { BOT_NAMES } from '../content/botNames.ts';

export const SeatNamesContext = createContext<SeatNamer>((seat) => seatName(seat));
export const useSeatName = (): SeatNamer => useContext(SeatNamesContext);

/** FNV-1a: a small, stable hash, so the same seed always gives the same names. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/**
 * A name per seat (null for the human), picked from each bot's level list without repeats.
 * Derived from the game's seed, so a resumed game keeps its names. A bot whose list has run
 * out gets the plain "Bot N".
 */
export function pickBotNames(levels: readonly (BotLevel | null)[], seed: string, names: Record<BotLevel, readonly string[]> = BOT_NAMES): (string | null)[] {
  // Order each level's list by a hash of seed and name: a shuffle that's the same on every replay.
  const queues = new Map<BotLevel, string[]>();
  const queue = (level: BotLevel) => {
    let q = queues.get(level);
    if (!q) {
      q = [...new Set(names[level] ?? [])].sort((a, b) => hash(`${seed}:${a}`) - hash(`${seed}:${b}`));
      queues.set(level, q);
    }
    return q;
  };
  const used = new Set<string>();
  return levels.map((level, seat) => {
    if (level === null) return null;
    const q = queue(level);
    // A name listed under two levels is still used only once.
    while (q.length > 0 && used.has(q[0]!)) q.shift();
    const name = q.shift() ?? `Bot ${seat}`;
    used.add(name);
    return name;
  });
}
