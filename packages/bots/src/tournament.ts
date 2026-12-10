// Bot-vs-bot games for measuring strength. Pure: the same seed gives the same result.
// Seats rotate between games so no bot keeps a lucky position.

import { applyGameAction, DEFAULT_HOUSE_RULES, newGame, pendingShows, viewFor, type DealCount, type GameState, type HouseRules, type Result } from '@spicy-rummy/engine';
import type { Bot } from './bot.ts';

export type TournamentOptions = {
  readonly bots: readonly Bot[];
  readonly games: number;
  readonly deals?: DealCount;
  readonly rules?: HouseRules;
  readonly seed?: string;
};

export type BotStanding = {
  readonly id: string;
  /** Games won outright or shared (R29). */
  readonly wins: number;
  /** Average points per game; lower is better. */
  readonly avgPoints: number;
  /** Deals this bot won by declaring. */
  readonly declarations: number;
};

/** Plays one game with `bots[i]` in seat i. */
export function playGame(bots: readonly Bot[], deals: DealCount, rules: HouseRules, seed: string, maxSteps = 50_000): GameState {
  let game = newGame({ players: bots.length, deals, rules }, seed);
  for (let step = 0; step < maxSteps && game.status !== 'finished'; step++) {
    if (game.status === 'between-deals') {
      game = must(applyGameAction(game, { type: 'nextDeal' }));
      continue;
    }
    const actor = game.deal.phase === 'showing' ? pendingShows(game)[0]! : game.deal.turn;
    const action = bots[actor]!.choose(viewFor(game, actor));
    if (!action) throw new Error(`${bots[actor]!.id} in seat ${actor} had no move in phase ${game.deal.phase}`);
    game = must(applyGameAction(game, action));
  }
  if (game.status !== 'finished') throw new Error(`Game ${seed} did not finish in ${maxSteps} steps`);
  return game;
}

export function runTournament({ bots, games, deals = 3, rules = DEFAULT_HOUSE_RULES, seed = 'tournament' }: TournamentOptions): BotStanding[] {
  const n = bots.length;
  const wins = new Array<number>(n).fill(0);
  const points = new Array<number>(n).fill(0);
  const declarations = new Array<number>(n).fill(0);

  for (let g = 0; g < games; g++) {
    const shift = g % n;
    const seating = bots.map((_, seat) => (seat + shift) % n); // seat → index into bots
    const game = playGame(seating.map((i) => bots[i]!), deals, rules, `${seed}-${g}`);
    seating.forEach((botIndex, seat) => {
      points[botIndex]! += game.totals[seat]!;
      if (game.winners?.includes(seat)) wins[botIndex]! += 1;
      declarations[botIndex]! += game.history.filter((d) => d.outcome.kind === 'declared' && d.outcome.winner === seat).length;
    });
  }
  return bots.map((bot, i) => ({ id: bot.id, wins: wins[i]!, avgPoints: Math.round((points[i]! / games) * 10) / 10, declarations: declarations[i]! }));
}

function must<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`${result.error.rule}: ${result.error.message}`);
  return result.value;
}
