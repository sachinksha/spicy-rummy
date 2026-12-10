// Game setup and house rules. Rulebook: "Game setup and house rules" table.
// Every optional rule lives here; no rule reads a global.

import { decksFor, legacyDecksFor, type DeckCount } from './cards.ts';

/** R2: a game is 1, 3, 5 or 7 deals. 2 is still accepted so games saved before that change can finish. */
export type DealCount = 1 | 2 | 3 | 5 | 7;
/** The deal counts a new game can choose (R2). */
export const DEAL_COUNTS: readonly DealCount[] = [1, 3, 5, 7];

export type HouseRules = {
  /** R17: allow first drop (20) and middle drop (40). */
  readonly drops: boolean;
  /** R27: remove the 80-point cap. */
  readonly noCap: boolean;
  /** R23: no declaration check; a wrong declaration costs 80. */
  readonly classicDeclarations: boolean;
  /** P3: highlight useful open-pile cards and confirm risky discards. */
  readonly hints: boolean;
  /** R7, R28: in a game of 3 or more deals, the first and last deals have no wild joker and score double. */
  readonly jokerFreeEnds: boolean;
  /** R8: in a one-deal game the wild joker is face up for everyone from the start. */
  readonly jokerFaceUp: boolean;
};

export const DEFAULT_HOUSE_RULES: HouseRules = {
  drops: false,
  noCap: false,
  classicDeclarations: true,
  hints: true,
  jokerFreeEnds: true,
  jokerFaceUp: true,
};

/** Fills in rules added after a game was saved, so old records and rooms keep today's defaults. */
export const withDefaultRules = (setup: GameSetup): GameSetup => ({ ...setup, rules: { ...DEFAULT_HOUSE_RULES, ...setup.rules } });

export type GameSetup = {
  /** R3: 2 to 6. Seat 0 is the human in a bot game. */
  readonly players: number;
  /** R2 */
  readonly deals: DealCount;
  readonly rules: HouseRules;
  /**
   * R4: how many decks are in the shoe. `newGame` fills it in from the player count, so it is
   * saved with the game; setups saved before it existed get `legacyDecksFor` via `setupFromSave`.
   */
  readonly decks?: DeckCount;
};

/** The deck count for this setup: what was saved with it, else today's rule (R4). */
export const deckCount = (setup: Pick<GameSetup, 'players' | 'decks'>): DeckCount => setup.decks ?? decksFor(setup.players);

/**
 * For a setup read back from a save (a game record, a server room): fills in house rules added
 * since, and the deck count the game was actually dealt with.
 */
export const setupFromSave = (setup: GameSetup): GameSetup => ({ ...withDefaultRules(setup), decks: setup.decks ?? legacyDecksFor(setup.players) });

/**
 * R7, R28: with the joker-free ends house rule (on by default) in a game of 3 or more deals,
 * the first and last deals have no wild joker and score double.
 */
export function isSpecialDeal(setup: Pick<GameSetup, 'deals' | 'rules'>, dealIndex: number): boolean {
  return setup.deals >= 3 && setup.rules.jokerFreeEnds && (dealIndex === 0 || dealIndex === setup.deals - 1);
}

/** R8: with the face-up house rule (on by default), a one-deal game shows the wild joker to everyone from the start. */
export const wildJokerUpfront = (setup: Pick<GameSetup, 'deals' | 'rules'>): boolean => setup.deals === 1 && setup.rules.jokerFaceUp;
