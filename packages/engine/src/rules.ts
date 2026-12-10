// Game setup and house rules. Rulebook: "Game setup and house rules" table.
// Every optional rule lives here; no rule reads a global.

export type DealCount = 2 | 3 | 5 | 7;

export type HouseRules = {
  /** R17: allow first drop (20) and middle drop (40). */
  readonly drops: boolean;
  /** R27: remove the 80-point cap. */
  readonly noCap: boolean;
  /** R23: no declaration check; a wrong declaration costs 80. */
  readonly classicDeclarations: boolean;
  /** P3: highlight useful open-pile cards and confirm risky discards. */
  readonly hints: boolean;
};

export const DEFAULT_HOUSE_RULES: HouseRules = {
  drops: false,
  noCap: false,
  classicDeclarations: false,
  hints: true,
};

export type GameSetup = {
  /** R3: 2 to 6. Seat 0 is the human in a bot game. */
  readonly players: number;
  /** R2 */
  readonly deals: DealCount;
  readonly rules: HouseRules;
};

/** R7, R28: in a game of 3 or more deals, the first and last deals have no wild joker and score double. */
export function isSpecialDeal(setup: Pick<GameSetup, 'deals'>, dealIndex: number): boolean {
  return setup.deals >= 3 && (dealIndex === 0 || dealIndex === setup.deals - 1);
}
