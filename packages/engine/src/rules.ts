// Game setup and house rules. Rulebook: "Game setup and house rules" table.
// Every optional rule lives here; no rule reads a global.

/** R2: a game is 1 to 7 deals. */
export type DealCount = 1 | 2 | 3 | 4 | 5 | 6 | 7;
export const DEAL_COUNTS: readonly DealCount[] = [1, 2, 3, 4, 5, 6, 7];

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
};

export const DEFAULT_HOUSE_RULES: HouseRules = {
  drops: false,
  noCap: false,
  classicDeclarations: false,
  hints: true,
  jokerFreeEnds: true,
};

/** Fills in rules added after a game was saved, so old records and rooms keep today's defaults. */
export const withDefaultRules = (setup: GameSetup): GameSetup => ({ ...setup, rules: { ...DEFAULT_HOUSE_RULES, ...setup.rules } });

export type GameSetup = {
  /** R3: 2 to 6. Seat 0 is the human in a bot game. */
  readonly players: number;
  /** R2 */
  readonly deals: DealCount;
  readonly rules: HouseRules;
};

/**
 * R7, R28: with the joker-free ends house rule (on by default) in a game of 3 or more deals,
 * the first and last deals have no wild joker and score double.
 */
export function isSpecialDeal(setup: Pick<GameSetup, 'deals' | 'rules'>, dealIndex: number): boolean {
  return setup.deals >= 3 && setup.rules.jokerFreeEnds && (dealIndex === 0 || dealIndex === setup.deals - 1);
}

/** R8: in a one-deal game the wild joker is face up for everyone from the start, so nobody has to unlock it. */
export const wildJokerUpfront = (setup: Pick<GameSetup, 'deals'>): boolean => setup.deals === 1;
