// Bot names, by difficulty. Edit freely: add, remove or rename entries.
//
// Each offline game picks a random name for each bot from its level's list, with no repeats
// in one game. A game can have up to 5 bots of the same level, so keep at least 5 names in
// each list; if a list runs short, the extra bots are called "Bot 2", "Bot 3" and so on.
//
// The pick comes from the game's seed, so a resumed game keeps its names. Editing a list can
// rename the bots in a saved game, but nothing else about the game changes.
//
// The theme: Indian spices, milder ones for easier bots. Keep names original or generic: no
// film, TV or book characters and no real people, so the game stays clear of trademark and
// personality-rights claims.

import type { BotLevel } from '@spicy-rummy/bots';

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
