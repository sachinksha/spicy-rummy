import { describe, expect, it } from 'vitest';
import { BOT_NAMES, botNameFor, pickBotNames } from './botNames.ts';

describe('pickBotNames', () => {
  it('names each bot from its own level, without repeats', () => {
    const names = pickBotNames([null, 'easy', 'medium', 'hard', 'easy', 'hard'], 'seed-1');
    expect(names[0]).toBeNull();
    expect(BOT_NAMES.easy).toContain(names[1]);
    expect(BOT_NAMES.medium).toContain(names[2]);
    expect(BOT_NAMES.hard).toContain(names[3]);
    expect(new Set(names.slice(1)).size).toBe(5);
  });

  it('gives the same names for the same seed, and varies with the seed', () => {
    const levels = [null, 'hard', 'hard', 'hard'] as const;
    expect(pickBotNames(levels, 'abc')).toEqual(pickBotNames(levels, 'abc'));
    const seen = new Set(Array.from({ length: 20 }, (_, i) => pickBotNames(levels, `s${i}`)[1]));
    expect(seen.size).toBeGreaterThan(1);
  });

  it('falls back to "Bot N" when a list runs out, and never repeats a name across levels', () => {
    const lists = { easy: ['Haldi'], medium: ['Haldi', 'Jeera'], hard: [] };
    expect(pickBotNames([null, 'easy', 'easy', 'medium', 'medium', 'hard'], 'x', lists)).toEqual([null, 'Haldi', 'Bot 2', 'Jeera', 'Bot 4', 'Bot 5']);
  });

  it('has enough names for five bots of any level', () => {
    for (const list of Object.values(BOT_NAMES)) expect(new Set(list).size).toBeGreaterThanOrEqual(5);
  });
});

describe('botNameFor (online rooms)', () => {
  it('picks a name from the level list, skipping names already at the table, any case', () => {
    const lists = { easy: ['Haldi', 'Saunf'], medium: [], hard: [] };
    expect(lists.easy).toContain(botNameFor('easy', 1, [], 'ROOM'));
    expect(botNameFor('easy', 1, ['haldi'], 'ROOM', lists)).toBe('Saunf');
    expect(botNameFor('easy', 2, ['Haldi', 'Saunf'], 'ROOM', lists)).toBe('Bot 3');
  });
});
