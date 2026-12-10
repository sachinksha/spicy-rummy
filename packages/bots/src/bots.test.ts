import { applyGameAction, classifyGroup, newGame, NO_WILD, parseCards, pendingShows, viewFor, type GameState } from '@spicy-rummy/engine';
import { DEFAULT_HOUSE_RULES, type DealCount } from '@spicy-rummy/engine';
import { describe, expect, it } from 'vitest';
import { arrangeHand, findDeclaration } from './arrange.ts';
import { easyBot, hardBot, mediumBot, simpleBot } from './bot.ts';
import { playGame, runTournament } from './tournament.ts';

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

describe('bot levels (milestone 5)', () => {
  it.each([easyBot, mediumBot, hardBot])('$id finishes games with 2, 4 and 6 players using only legal moves', (bot) => {
    for (const players of [2, 4, 6]) {
      const game = playGame(Array.from({ length: players }, () => bot), 3, DEFAULT_HOUSE_RULES, `${bot.id}-${players}`);
      expect(game.status).toBe('finished');
    }
  });

  it('plays stronger at each level (seats rotate; same seeds every run)', () => {
    const [easy, medium, hard] = runTournament({ bots: [easyBot, mediumBot, hardBot], games: 30, seed: 'levels' });
    expect(medium!.avgPoints).toBeLessThan(easy!.avgPoints);
    expect(hard!.avgPoints).toBeLessThan(easy!.avgPoints);
    expect(hard!.wins).toBeGreaterThan(easy!.wins);
    expect(medium!.wins).toBeGreaterThan(easy!.wins);
  });

  it('never looks at cards it is not allowed to see', () => {
    // Bots get only a PlayerView; this checks the view hides the stock and other hands.
    const game = newGame({ players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES }, 'peek');
    const view = viewFor(game, 1) as unknown as Record<string, unknown>;
    expect(view).not.toHaveProperty('stock');
    expect(view).not.toHaveProperty('hands');
  });
});

describe('R17 drops by bots', () => {
  const rules = { ...DEFAULT_HOUSE_RULES, drops: true };

  it('finish games with drops on, and medium and hard do drop sometimes', () => {
    let drops = 0;
    for (let g = 0; g < 6; g++) {
      const game = playGame([easyBot, mediumBot, hardBot], 3, rules, `drops-${g}`);
      expect(game.status).toBe('finished');
      drops += game.history.reduce((n, d) => n + d.score.seats.filter((s) => s.role === 'dropped').length, 0);
    }
    expect(drops).toBeGreaterThan(0);
  });

  it('never drop when the house rule is off', () => {
    const game = playGame([mediumBot, hardBot, hardBot], 3, DEFAULT_HOUSE_RULES, 'no-drops');
    expect(game.history.every((d) => d.score.seats.every((s) => s.role !== 'dropped'))).toBe(true);
  });
});
