// A whole game in the Deals format. Rulebook: R2 (goal of the game), R6 (dealer rotates),
// R16 and R20 (void deals are replayed without counting), R29 (settling up).
//
// The game wraps one DealState at a time. Deal actions pass through to the turn engine;
// when a deal ends it is scored at once, and `nextDeal` starts the next one, so the UI
// can show the deal result in between.

import { startDeal, nextSeat, type DealOutcome, type DealState, type Seat } from './deal.ts';
import { createRng } from './rng.ts';
import { deckCount, withDefaultRules, type GameSetup } from './rules.ts';
import { scoreDeal, type DealScore } from './scoring.ts';
import { applyDealAction, legalDealActions, type DealAction, type Result } from './turn.ts';

export type GameAction = DealAction | { readonly type: 'nextDeal' };

export type DealRecord = {
  readonly dealIndex: number;
  readonly attempt: number;
  readonly dealer: Seat;
  readonly outcome: DealOutcome;
  /** False for void deals (R16, R20), which don't count toward the number of deals. */
  readonly counted: boolean;
  readonly score: DealScore;
};

export type GameState = {
  readonly setup: GameSetup;
  readonly seed: string;
  /** Index of the current deal among counted deals (0-based). */
  readonly dealIndex: number;
  /** How many times this deal index has been dealt; bumps on a void deal so the replay gets a fresh shuffle. */
  readonly attempt: number;
  readonly dealer: Seat;
  readonly deal: DealState;
  readonly totals: readonly number[];
  readonly dealsWon: readonly number[];
  readonly history: readonly DealRecord[];
  /** 'playing' → a deal is in progress; 'between-deals' → the last deal is scored, waiting for nextDeal; 'finished' → game over. */
  readonly status: 'playing' | 'between-deals' | 'finished';
  /** R2: the seat(s) with the lowest total, tie broken by deals won. Set when the game finishes. */
  readonly winners: readonly Seat[] | null;
};

/** R6: players cut and the lowest card deals first; here the seeded generator stands in for the cut. */
export function newGame(given: GameSetup, seed: string): GameState {
  // The deck count is fixed here and kept in the setup, so a saved game replays with the same shoe.
  const setup = { ...withDefaultRules(given), decks: deckCount(given) };
  const dealer = createRng(`${seed}/cut`).int(setup.players);
  const zeros = Array.from({ length: setup.players }, () => 0);
  return {
    setup,
    seed,
    dealIndex: 0,
    attempt: 0,
    dealer,
    deal: startDeal(setup, seed, 0, dealer, 0),
    totals: zeros,
    dealsWon: zeros,
    history: [],
    status: 'playing',
    winners: null,
  };
}

export function legalGameActions(game: GameState, seat: Seat): GameAction[] {
  if (game.status === 'between-deals') return [{ type: 'nextDeal' }];
  if (game.status === 'finished') return [];
  return legalDealActions(game.deal, seat);
}

export function applyGameAction(game: GameState, action: GameAction): Result<GameState> {
  if (game.status === 'finished') return { ok: false, error: { rule: 'R2', message: 'The game is over' } };

  if (action.type === 'nextDeal') {
    if (game.status !== 'between-deals') return { ok: false, error: { rule: 'R2', message: 'The current deal is still in progress' } };
    return { ok: true, value: startNextDeal(game) };
  }

  if (game.status !== 'playing') return { ok: false, error: { rule: 'R2', message: 'Start the next deal first' } };
  const result = applyDealAction(game.deal, action);
  if (!result.ok) return result;

  const deal = result.value;
  return { ok: true, value: deal.phase === 'over' ? settle({ ...game, deal }) : { ...game, deal } };
}

/** R29: score a finished deal and add it to the totals. Void deals score 0 and don't count. */
function settle(game: GameState): GameState {
  const { deal, setup } = game;
  const outcome = deal.outcome!;
  const score = scoreDeal(deal, setup);
  const counted = outcome.kind !== 'void';

  const totals = game.totals.map((t, seat) => t + (score.seats[seat]?.points ?? 0));
  const dealsWon = game.dealsWon.map((w, seat) => w + ((outcome.kind === 'declared' || outcome.kind === 'others-dropped') && outcome.winner === seat ? 1 : 0));
  const history = [...game.history, { dealIndex: game.dealIndex, attempt: game.attempt, dealer: game.dealer, outcome, counted, score }];

  const finished = counted && game.dealIndex === setup.deals - 1;
  return {
    ...game,
    totals,
    dealsWon,
    history,
    status: finished ? 'finished' : 'between-deals',
    winners: finished ? gameWinners(totals, dealsWon) : null,
  };
}

function startNextDeal(game: GameState): GameState {
  const last = game.history.at(-1);
  // R16, R20: a void deal is replayed by the same dealer and keeps its place (still first, still last…).
  const replay = last !== undefined && !last.counted;
  const dealIndex = replay ? game.dealIndex : game.dealIndex + 1;
  const attempt = replay ? game.attempt + 1 : 0;
  const dealer = replay ? game.dealer : nextSeat(game.dealer, game.setup.players); // R6: the deal moves clockwise
  return { ...game, dealIndex, attempt, dealer, deal: startDeal(game.setup, game.seed, dealIndex, dealer, attempt), status: 'playing' };
}

/** R2: lowest total wins; a tie goes to whoever won more deals; a remaining tie is shared. */
export function gameWinners(totals: readonly number[], dealsWon: readonly number[]): Seat[] {
  const seats = totals.map((_, s) => s);
  const low = Math.min(...totals);
  const tied = seats.filter((s) => totals[s] === low);
  const most = Math.max(...tied.map((s) => dealsWon[s] ?? 0));
  return tied.filter((s) => dealsWon[s] === most);
}
