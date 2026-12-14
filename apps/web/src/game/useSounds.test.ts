import { DEFAULT_HOUSE_RULES, newGame, viewFor, type GameAction, type PlayerView } from '@spicy-rummy/engine';
import type { LogEntry } from '@spicy-rummy/protocol';
import { describe, expect, it } from 'vitest';
import { endSound, opensFreshGame, soundFor } from './useSounds.ts';

const view = viewFor(newGame({ players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES }, 'sound'), 0);
const entry = (action: GameAction): LogEntry => ({ seq: 1, at: 0, action, text: '' });

describe('sounds', () => {
  it('maps each move to a sound', () => {
    expect(soundFor(entry({ type: 'draw', player: 1, from: 'stock' }), view)).toBe('drawStock');
    expect(soundFor(entry({ type: 'draw', player: 1, from: 'open' }), view)).toBe('drawOpen');
    expect(soundFor(entry({ type: 'discard', player: 1, card: 3 }), view)).toBe('discard');
    expect(soundFor(entry({ type: 'seeWildJoker', player: 2 }), view)).toBe('wild');
    expect(soundFor(entry({ type: 'drop', player: 2 }), view)).toBe('drop');
    expect(soundFor(entry({ type: 'nextDeal' }), view)).toBe('shuffle');
    expect(soundFor(entry({ type: 'declare', player: 1, finish: 3, groups: [] }), view)).toBe('declare');
    const wrong: PlayerView = { ...view, outcome: { kind: 'wrong-declaration', seat: 1 } };
    expect(soundFor(entry({ type: 'declare', player: 1, finish: 3, groups: [] }), wrong)).toBe('wrong');
    expect(soundFor(entry({ type: 'showHand', player: 1, groups: [] }), view)).toBeNull();
  });

  it('plays a win or a loss jingle once, from your seat’s point of view', () => {
    const record = (winner: number) => ({ ...view.history[0]!, outcome: { kind: 'declared' as const, winner } });
    const won: PlayerView = { ...view, status: 'between-deals', history: [record(0) as never] };
    const lost: PlayerView = { ...view, status: 'between-deals', history: [record(2) as never] };
    expect(endSound('playing', won)).toBe('dealWon');
    expect(endSound('playing', lost)).toBe('dealLost');
    expect(endSound('between-deals', won)).toBeNull(); // no repeat
    expect(endSound('playing', { ...view, status: 'finished', winners: [0] })).toBe('gameWon');
    expect(endSound('playing', { ...view, status: 'finished', winners: [1] })).toBe('gameOver');
  });
});

describe('opening a game', () => {
  it('shuffles for a new game before any move, not when reopening one in progress', () => {
    expect(opensFreshGame(view, [])).toBe(true);
    expect(opensFreshGame(view, [entry({ type: 'draw', player: 1, from: 'stock' })])).toBe(false);
  });
});
