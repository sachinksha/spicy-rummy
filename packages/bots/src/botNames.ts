// Bot names, by difficulty. Edit freely: add, remove or rename entries.
//
// Each game picks a random name for each bot from its level's list, with no repeats in one
// game: offline games by pickBotNames below, online rooms by botNameFor when the host adds a bot. A game can have up to 5 bots of the same level, so keep at least 5 names in
// each list; if a list runs short, the extra bots are called "Bot 2", "Bot 3" and so on.
//
// The pick comes from the game's seed, so a resumed game keeps its names. Editing a list can
// rename the bots in a saved game, but nothing else about the game changes.
//
// The theme: Indian spices, milder ones for easier bots. Keep names original or generic: no
// film, TV or book characters and no real people, so the game stays clear of trademark and
// personality-rights claims.

import type { BotLevel } from './bot.ts';

export const BOT_NAMES: Record<BotLevel, readonly string[]> = {
  // Mild, sweet and fragrant.
  easy: [
    'Haldi', // turmeric
    'Elaichi', // cardamom
    'Saunf', // fennel
    'Dalchini', // cinnamon
    'Kesar', // saffron
    'Javitri', // mace
    'Khus Khus', // poppy seed
    'Til', // sesame
    'Pudina', // mint
    'Gulkand', // rose petal jam
  ],
  // Spices with a bite.
  medium: [
    'Jeera', // cumin
    'Hing', // asafoetida
    'Ajwain', // carom
    'Kalonji', // nigella
    'Methi', // fenugreek
    'Rai', // mustard seed
    'Laung', // clove
    'Jaiphal', // nutmeg
    'Amchur', // dried mango
    'Sonth', // dried ginger
    'Dhaniya', // coriander
  ],
  // The hottest.
  hard: [
    'Bhut Jolokia', // ghost pepper
    'Lal Mirch', // red chilli
    'Kali Mirch', // black pepper
    'Garam Masala',
    'Pippali', // long pepper
    'Kanthari', // bird's eye chilli
    'Guntur Mirch', // Guntur chilli
    'Tirphal', // Sichuan-like pepper of the Konkan coast
    'Raja Mirchi', // king chilli
    'Teekha Tadka', // a fiery tempering
  ],
};

/** FNV-1a: a small, stable hash, so the same seed always gives the same names. */
function hash(text: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return h;
}

/** A level's names in an order fixed by the seed: a shuffle that's the same on every replay. */
const shuffled = (names: readonly string[], seed: string): string[] => [...new Set(names)].sort((a, b) => hash(`${seed}:${a}`) - hash(`${seed}:${b}`));

/**
 * Offline: a name per seat (null for the human), picked from each bot's level list without repeats.
 * Derived from the game's seed, so a resumed game keeps its names. A bot whose list has run
 * out gets the plain "Bot N".
 */
export function pickBotNames(levels: readonly (BotLevel | null)[], seed: string, names: Record<BotLevel, readonly string[]> = BOT_NAMES): (string | null)[] {
  const queues = new Map<BotLevel, string[]>();
  const used = new Set<string>();
  return levels.map((level, seat) => {
    if (level === null) return null;
    let q = queues.get(level);
    if (!q) queues.set(level, (q = shuffled(names[level] ?? [], seed)));
    // A name listed under two levels is still used only once.
    while (q.length > 0 && used.has(q[0]!)) q.shift();
    const name = q.shift() ?? `Bot ${seat}`;
    used.add(name);
    return name;
  });
}

/**
 * Online: a name for a bot the host seats in a room, from its level's list, skipping names already
 * at the table (other bots, or a player who picked a spice name). Falls back to "Bot N" (1-based seat).
 */
export function botNameFor(level: BotLevel, seat: number, taken: readonly string[], seed: string, names: Record<BotLevel, readonly string[]> = BOT_NAMES): string {
  const used = new Set(taken.map((n) => n.trim().toLowerCase()));
  return shuffled(names[level] ?? [], seed).find((n) => !used.has(n.toLowerCase())) ?? `Bot ${seat + 1}`;
}
