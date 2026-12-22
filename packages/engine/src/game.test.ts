import { describe, expect, it } from 'vitest';
import { parseCards } from './cards.ts';
import type { Seat } from './deal.ts';
import { applyGameAction, gameWinners, legalGameActions, newGame, type GameAction, type GameState } from './game.ts';
import { DEFAULT_HOUSE_RULES, type DealCount } from './rules.ts';
import { redealAsker } from './view.ts';
import type { Result } from './turn.ts';

const game = (players = 3, deals: DealCount = 3) => newGame({ players, deals, rules: DEFAULT_HOUSE_RULES }, 'game-tests');

function must(result: Result<GameState>): GameState {
  if (!result.ok) throw new Error(`${result.error.rule}: ${result.error.message}`);
  return result.value;
}
const act = (g: GameState, ...actions: GameAction[]) => actions.reduce((s, a) => must(applyGameAction(s, a)), g);
const ruleOf = (result: Result<GameState>) => (result.ok ? 'ok' : result.error.rule);

// Losers hold 13 unmelded cards worth 2+4+6+8+10+10+10+3+5+7+9+10+10 = 94, capped at 80.
const LOSER = '2C 4D 6S 8H 10C QD KS 3H 5C 7D 9S JH AC';
const WINNER = '3H 4H 5H 6H 9C JK JC 7S 7D 7C QS QH QD 2D';

/** Rigs the current deal so `winner` declares on their turn and everyone else shows nothing. */
function winDeal(g: GameState, winner: Seat): GameState {
  const hands = g.deal.hands.map((_, seat) => parseCards(seat === winner ? WINNER : LOSER, 1000 + seat * 100));
  const rigged: GameState = { ...g, deal: { ...g.deal, hands, turn: winner, phase: 'discard', hadTurn: hands.map(() => true) } };
  const w = rigged.deal.hands[winner]!.map((c) => c.id);
  let next = act(rigged, { type: 'declare', player: winner, finish: w[13]!, groups: [w.slice(0, 4), w.slice(4, 7), w.slice(7, 10), w.slice(10, 13)] });
  for (let seat = 0; seat < hands.length; seat++) {
    if (seat !== winner) next = act(next, { type: 'showHand', player: seat, groups: [] });
  }
  return next;
}

/** Ends the current deal as void by running the stock out twice (R20). */
function voidDeal(g: GameState): GameState {
  const empty = (s: GameState): GameState => ({ ...s, deal: { ...s.deal, stock: [], reshuffles: 1, phase: 'draw' } });
  return act(empty(g), { type: 'draw', player: g.deal.turn, from: 'stock' });
}

describe('R2 a game is a fixed number of deals', () => {
  it('starts on the first deal with a dealer chosen from the seed (R6)', () => {
    const g = game();
    expect(g.dealIndex).toBe(0);
    expect(g.status).toBe('playing');
    expect(g.dealer).toBeGreaterThanOrEqual(0);
    expect(g.dealer).toBeLessThan(3);
    expect(newGame(g.setup, 'game-tests').dealer).toBe(g.dealer);
  });

  it('scores each deal, waits for nextDeal, and finishes after the last deal', () => {
    let g = winDeal(game(3, 3), 0);
    expect(g.status).toBe('between-deals');
    expect(g.totals).toEqual([0, 160, 160]); // first deal of 3: 80 × 2 (R28)
    expect(legalGameActions(g, 1)).toEqual([{ type: 'nextDeal' }]);

    g = winDeal(act(g, { type: 'nextDeal' }), 1);
    expect(g.totals).toEqual([160, 160, 320]); // middle deal: the winner never saw the wild joker, so 80 × 2 (R28)

    g = winDeal(act(g, { type: 'nextDeal' }), 0);
    expect(g.status).toBe('finished');
    expect(g.totals).toEqual([160, 320, 480]); // last deal doubles too
    expect(g.winners).toEqual([0]);
    expect(g.dealsWon).toEqual([2, 1, 0]);
    expect(legalGameActions(g, 0)).toEqual([]);
  });

  it('rejects moves at the wrong time', () => {
    const g = game();
    expect(ruleOf(applyGameAction(g, { type: 'nextDeal' }))).toBe('R2');
    const between = winDeal(g, 0);
    expect(ruleOf(applyGameAction(between, { type: 'draw', player: 0, from: 'stock' }))).toBe('R2');
  });
});

describe('R2 tie-break', () => {
  it('gives a tie to the player who won more deals, and shares a remaining tie', () => {
    expect(gameWinners([50, 50, 90], [1, 2, 0])).toEqual([1]);
    expect(gameWinners([50, 50, 90], [1, 1, 0])).toEqual([0, 1]);
  });
});

describe('R6 the deal rotates clockwise', () => {
  it('moves the dealer one seat each counted deal', () => {
    const g = game(3, 5);
    const next = act(winDeal(g, 0), { type: 'nextDeal' });
    expect(next.dealer).toBe((g.dealer + 1) % 3);
    expect(next.dealIndex).toBe(1);
  });
});

describe('R7 no wild joker in the first and last deals', () => {
  it('deals a wild joker only in the middle deals of a 3-deal game', () => {
    let g = game(3, 3);
    expect(g.deal.wildJoker).toBeNull();
    g = act(winDeal(g, 0), { type: 'nextDeal' });
    expect(g.deal.wildJoker).not.toBeNull();
    g = act(winDeal(g, 0), { type: 'nextDeal' });
    expect(g.deal.wildJoker).toBeNull();
  });
});

describe('R2, R7, R8, R28 one-deal games and the joker-free ends house rule', () => {
  const withRules = (deals: DealCount, rules: Partial<typeof DEFAULT_HOUSE_RULES> = {}) => newGame({ players: 3, deals, rules: { ...DEFAULT_HOUSE_RULES, ...rules } }, 'flex');
  const reasons = (g: GameState, seat: Seat) => g.history.at(-1)!.score.seats[seat]!.multipliers.map((m) => m.reason);

  it('plays 1, 3, 5 or 7 deals', () => {
    for (const deals of [1, 3, 5, 7] as const) {
      let g = withRules(deals);
      for (let d = 0; d < deals; d++) g = d === deals - 1 ? winDeal(g, 0) : act(winDeal(g, 0), { type: 'nextDeal' });
      expect(g.status).toBe('finished');
      expect(g.history.filter((h) => h.counted)).toHaveLength(deals);
    }
  });

  it('turns the wild joker face up for everyone in a one-deal game, with nothing to unlock and no doubling', () => {
    const g = withRules(1);
    expect(g.deal.wildJoker).not.toBeNull();
    expect(g.deal.sawWildJoker).toEqual([true, true, true]);
    expect(legalGameActions(g, g.deal.turn).some((a) => a.type === 'seeWildJoker')).toBe(false);
    const done = winDeal(g, 0);
    expect(reasons(done, 1)).toEqual([]); // not a special deal, and the winner "saw" the joker
  });

  it('with face up off, a one-deal game hides the wild joker but still never doubles', () => {
    const g = withRules(1, { jokerFaceUp: false });
    expect(g.deal.wildJoker).not.toBeNull();
    expect(g.deal.sawWildJoker).toEqual([false, false, false]);
    expect(reasons(winDeal(g, 0), 1)).toEqual([]); // the winner never looked, but one-deal games don't double
  });

  it('with joker-free ends on (default), a 5-deal game has no joker and double points in deals 1 and 5 only', () => {
    let g = withRules(5);
    const jokers: boolean[] = [];
    const doubled: boolean[] = [];
    for (let d = 0; d < 5; d++) {
      jokers.push(g.deal.wildJoker !== null);
      const done = winDeal(g, 0);
      doubled.push(reasons(done, 1).includes('special-deal'));
      g = d < 4 ? act(done, { type: 'nextDeal' }) : done;
    }
    expect(jokers).toEqual([false, true, true, true, false]);
    expect(doubled).toEqual([true, false, false, false, true]);
  });

  it('with joker-free ends off, every deal has a hidden wild joker and only "winner never saw it" doubles', () => {
    const g = withRules(3, { jokerFreeEnds: false });
    expect(g.deal.wildJoker).not.toBeNull();
    expect(reasons(winDeal(g, 0), 1)).toEqual(['winner-never-saw-joker']);
  });
});

describe('R20 void deals are replayed', () => {
  it("doesn't count a void deal: same index, same dealer, fresh shuffle, no points", () => {
    const g = game(3, 3);
    const voided = voidDeal(g);
    expect(voided.status).toBe('between-deals');
    expect(voided.history.at(-1)).toMatchObject({ counted: false, outcome: { kind: 'void', rule: 'R20' } });
    expect(voided.totals).toEqual([0, 0, 0]);

    const replay = act(voided, { type: 'nextDeal' });
    expect(replay.dealIndex).toBe(0);
    expect(replay.dealer).toBe(g.dealer);
    expect(replay.attempt).toBe(1);
    expect(replay.deal.hands).not.toEqual(g.deal.hands);
    expect(replay.deal.wildJoker).toBeNull(); // still the first deal (R7)
  });

  it("doesn't finish the game on a void last deal", () => {
    let g = act(winDeal(act(winDeal(game(3, 3), 0), { type: 'nextDeal' }), 0), { type: 'nextDeal' });
    g = voidDeal(g);
    expect(g.status).toBe('between-deals');
    expect(act(g, { type: 'nextDeal' }).dealIndex).toBe(2);
  });
});

describe('R16 redeal for three doubles', () => {
  // Three doubles: 4H 4H, 9C 9C, KS KS.
  const DOUBLES = '4H 4H 9C 9C KS KS 2D 5D 7S JC QH 3S 8D';

  const withHand = (g: GameState, hand: string, overrides: Partial<GameState['deal']> = {}): GameState => {
    const seat = g.deal.turn;
    const hands = g.deal.hands.map((h, s) => (s === seat ? parseCards(hand, 2000) : h));
    return { ...g, deal: { ...g.deal, hands, ...overrides } };
  };

  it('is offered before the first draw with 3 decks, and voids the deal', () => {
    const g = withHand(game(4, 3), DOUBLES);
    const seat = g.deal.turn;
    expect(legalGameActions(g, seat)).toContainEqual({ type: 'requestRedeal', player: seat });

    const after = act(g, { type: 'requestRedeal', player: seat });
    expect(after.history.at(-1)).toMatchObject({ counted: false, outcome: { kind: 'void', rule: 'R16', seat } });
    const replay = act(after, { type: 'nextDeal' });
    expect(replay.dealIndex).toBe(0);
    expect(replay.dealer).toBe(g.dealer);
  });

  it('is possible with 3 players, who play with 3 decks', () => {
    const g = withHand(game(3, 3), DOUBLES);
    expect(legalGameActions(g, g.deal.turn)).toContainEqual({ type: 'requestRedeal', player: g.deal.turn });
  });

  it('is not possible in a 2-player game, which has one deck', () => {
    const two = withHand(game(2, 3), DOUBLES);
    expect(ruleOf(applyGameAction(two, { type: 'requestRedeal', player: two.deal.turn }))).toBe('R16');
  });

  it('is not possible after the first draw', () => {
    const g = withHand(game(4, 3), DOUBLES, { hadTurn: [true, true, true, true] });
    expect(ruleOf(applyGameAction(g, { type: 'requestRedeal', player: g.deal.turn }))).toBe('R16');
  });

  // Rigs the hand of the seat `ahead` places after the player to move.
  const withHandAhead = (g: GameState, ahead: number, hand: string): { g: GameState; seat: Seat } => {
    const seat = (g.deal.turn + ahead) % g.deal.hands.length;
    const hands = g.deal.hands.map((h, s) => (s === seat ? parseCards(hand, 2000) : h));
    return { g: { ...g, deal: { ...g.deal, hands } }, seat };
  };

  it('can be asked for out of turn, before your own first draw, even after others have played', () => {
    const { g, seat } = withHandAhead(game(4, 3), 2, DOUBLES);
    expect(legalGameActions(g, seat)).toContainEqual({ type: 'requestRedeal', player: seat });
    // The player to move draws and discards; the asker still hasn't drawn.
    const mover = g.deal.turn;
    const drawn = act(g, { type: 'draw', player: mover, from: 'stock' });
    const card = drawn.deal.hands[mover]!.at(-1)!.id;
    const later = act(drawn, { type: 'discard', player: mover, card });
    expect(later.deal.turn).not.toBe(seat);
    const after = act(later, { type: 'requestRedeal', player: seat });
    expect(after.history.at(-1)).toMatchObject({ counted: false, outcome: { kind: 'void', rule: 'R16', seat } });
  });

  it('is not possible after your own first draw, or after dropping', () => {
    const { g, seat } = withHandAhead(game(4, 3), 0, DOUBLES);
    const drawn = act(g, { type: 'draw', player: seat, from: 'stock' });
    expect(ruleOf(applyGameAction(drawn, { type: 'requestRedeal', player: seat }))).toBe('R16');
    const dropped = act(g, { type: 'drop', player: seat });
    expect(ruleOf(applyGameAction(dropped, { type: 'requestRedeal', player: seat }))).toBe('R16');
  });

  it('redealAsker finds the seat that may ask, among the seats given', () => {
    const { g, seat } = withHandAhead(game(4, 3), 3, DOUBLES);
    expect(redealAsker(g, () => true)).toBe(seat);
    expect(redealAsker(g, (s) => s !== seat)).toBeNull();
    expect(redealAsker(game(4, 3), () => true)).toBeNull();
  });

  it("doesn't count a London as a double", () => {
    const g = withHand(game(4, 3), '4H 4H 4H 9C 9C KS KS 2D 5D 7S JC QH 3S');
    expect(ruleOf(applyGameAction(g, { type: 'requestRedeal', player: g.deal.turn }))).toBe('R16');
  });

  it("doesn't count a pair of printed jokers as a double", () => {
    const g = withHand(game(4, 3), '4H 4H 9C 9C JK JK 2D 5D 7S JC QH 3S 8D');
    expect(ruleOf(applyGameAction(g, { type: 'requestRedeal', player: g.deal.turn }))).toBe('R16');
  });
});
