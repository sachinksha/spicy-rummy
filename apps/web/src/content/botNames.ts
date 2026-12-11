// Bot names, by difficulty. Edit freely: add, remove or rename entries.
//
// Each offline game picks a random name for each bot from its level's list, with no repeats
// in one game. A game can have up to 5 bots of the same level, so keep at least 5 names in
// each list; if a list runs short, the extra bots are called "Bot 2", "Bot 3" and so on.
//
// The pick comes from the game's seed, so a resumed game keeps its names. Editing a list can
// rename the bots in a saved game, but nothing else about the game changes.
//
// The theme: Indian spices (milder spices for easier bots), and film villains: Bollywood,
// regional Indian cinema, web series, Chinese cinema and Hollywood classics.

import type { BotLevel } from '@spicy-rummy/bots';

export const BOT_NAMES: Record<BotLevel, readonly string[]> = {
  // Mild spices and the comic villains.
  easy: [
    'Haldi',
    'Elaichi',
    'Saunf',
    'Dalchini',
    'Kesar',
    'Crime Master Gogo',
    'Kaalia',
    'Teja',
    // Hollywood
    'Captain Hook',
    'Gollum',
    // Web series
    'Munna Bhaiya', // Mirzapur
  ],
  // Spices with a bite and the smooth operators.
  medium: [
    'Jeera',
    'Hing',
    'Ajwain',
    'Kalonji',
    'Methi',
    'Shakaal',
    'Lion',
    'Dr. Dang',
    // Hollywood
    'Goldfinger',
    'Dr. No',
    'Hans Gruber',
    'Loki',
    // Modern Bollywood
    'Langda Tyagi', // Omkara
    'Ramadhir Singh', // Gangs of Wasseypur
  ],
  // The hottest spices and the legends.
  hard: [
    'Bhut Jolokia',
    'Lal Mirch',
    'Kali Mirch',
    'Garam Masala',
    'Gabbar',
    'Mogambo',
    'Kancha Cheena',
    'Katya',
    // Hollywood
    'Darth Vader',
    'Agent Smith',
    'Voldemort',
    'Thanos',
    // Regional
    'Bhallaladeva', // Baahubali (Telugu)
    'Ranadev Billa', // Magadheera (Telugu)
    // Modern Bollywood and web series
    'Kaleen Bhaiya', // Mirzapur
    'Major Iqbal', // Dhurandhar
    // Chinese cinema
    'Jade Fox', // Crouching Tiger, Hidden Dragon
  ],
};
