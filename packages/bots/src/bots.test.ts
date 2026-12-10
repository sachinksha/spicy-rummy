import { applyGameAction, classifyGroup, newGame, NO_WILD, parseCards, pendingShows, viewFor, type GameState } from '@my-rummy/engine';
import { DEFAULT_HOUSE_RULES, type DealCount } from '@my-rummy/engine';
import { describe, expect, it } from 'vitest';
import { arrangeHand, findDeclaration } from './arrange.ts';
import { simpleBot } from './bot.ts';

describe('arrangeHand', () => {
  it('finds pure sequences, sets and joker melds', () => {
    const hand = parseCards('3H 4H 5H 6H 9C JK JC 7S 7D 7C QS QH 2D');
    const { groups, leftover } = arrangeHand(hand, NO_WILD);
    expect(groups.map((g) => classifyGroup(g, NO_WILD)).sort()).toEqual(['impure', 'pure', 'set']);
    expect(leftover.map((c) => c.id)).toEqual([hand[10]!.id, hand[11]!.id, hand[12]!.id]); // QS QH 2D
  });

  it('only returns valid melds', () => {
    const hand = parseCards('2C 4D 6S 8H 10C QD KS 3H 5C 7D 9S JH AC');
    const { groups } = arrangeHand(hand, NO_WILD);
    for (const g of groups) expect(classifyGroup(g, NO_WILD)).not.toBe('invalid');
  });
});

describe('findDeclaration', () => {
  it('finds a winning arrangement in a 14-card hand', () => {
    const hand = parseCards('3H 4H 5H 6H 9C JK JC 7S 7D 7C QS QH QD 2D');
    const win = findDeclaration(hand, NO_WILD);
    expect(win?.finish).toBe(hand[13]!.id);
  });

  it('finds nothing when the hand has no second sequence (R22)', () => {
    const hand = parseCards('3H 4H 5H 6H 9C JK 9S 7S 7D 7C QS QH QD 2D');
    expect(findDeclaration(hand, NO_WILD)).toBeNull();
  });
});

/** Plays a whole game with simpleBot in every seat. */
function botGame(players: number, deals: DealCount, seed: string, maxSteps = 20000): GameState {
  let game = newGame({ players, deals, rules: DEFAULT_HOUSE_RULES }, seed);
  for (let step = 0; step < maxSteps && game.status !== 'finished'; step++) {
    if (game.status === 'between-deals') {
      game = must(applyGameAction(game, { type: 'nextDeal' }));
      continue;
    }
    const actor = game.deal.phase === 'showing' ? pendingShows(game)[0]! : game.deal.turn;
    const action = simpleBot.choose(viewFor(game, actor));
    if (!action) throw new Error(`Bot in seat ${actor} had no move in phase ${game.deal.phase}`);
    game = must(applyGameAction(game, action));
  }
  return game;
}

function must<T>(result: { ok: true; value: T } | { ok: false; error: { rule: string; message: string } }): T {
  if (!result.ok) throw new Error(`${result.error.rule}: ${result.error.message}`);
  return result.value;
}

describe('simpleBot', () => {
  it.each([
    [2, 'a'],
    [3, 'b'],
    [4, 'c'],
    [6, 'd'],
  ])('finishes a 3-deal game with %i bots using only legal moves', (players, seed) => {
    const game = botGame(players, 3, `bot-${seed}`);
    expect(game.status).toBe('finished');
    expect(game.history.filter((d) => d.counted)).toHaveLength(3);
    expect(game.winners?.length).toBeGreaterThan(0);
  });
});
