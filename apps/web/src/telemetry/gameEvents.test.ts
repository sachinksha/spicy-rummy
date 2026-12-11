import { mediumBot } from '@spicy-rummy/bots';
import { DEFAULT_HOUSE_RULES } from '@spicy-rummy/engine';
import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { GameService } from '../game/GameService.ts';
import { usePlayerView, useGameLog } from '../game/useGame.ts';
import { dealEndData, dealSpan, gameEndData, gameStartData, useGameTelemetry, type GameInfo } from './gameEvents.ts';

const tracked = vi.hoisted(() => [] as { type: string; data: Record<string, unknown> }[]);
vi.mock('./index.ts', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./index.ts')>()),
  track: (type: string, data: Record<string, unknown> = {}) => tracked.push({ type, data }),
}));

/** Plays a whole game: bots on every other seat, and the medium bot's choices for the human too. */
function playedGame(seed: string) {
  let now = 1_000_000;
  const timers: (() => void)[] = [];
  const service = new GameService({
    setup: { players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES },
    seed,
    bot: mediumBot,
    now: () => (now += 1000),
    schedule: (fn) => timers.push(fn),
    cancel: () => {},
  });
  const step = (): boolean => {
    const next = timers.shift();
    if (next) {
      next();
      return true;
    }
    const view = service.getView(0);
    if (view.status === 'finished') return false;
    if (view.status === 'between-deals') return service.dispatch({ type: 'nextDeal' }).ok;
    const choice = mediumBot.choose(view);
    return choice ? service.dispatch(choice).ok : false;
  };
  return { service, step };
}

const INFO: GameInfo = { mode: 'bots', gameId: 'g1', bots: [null, 'medium', 'medium'] };

beforeEach(() => {
  tracked.length = 0;
});
afterEach(cleanup);

describe('game events', () => {
  it('describe each deal and the whole game from the view and log', () => {
    const { service, step } = playedGame('telemetry-1');
    for (let i = 0; i < 5000 && step(); i += 1);
    const view = service.getView(0);
    const log = service.getLog();
    expect(view.status).toBe('finished');

    const deals = view.history.map((_, i) => dealEndData(view, log, service.startedAt, INFO, i));
    expect(deals.length).toBeGreaterThanOrEqual(2);
    expect(deals.reduce((n, d) => n + (d.moves as number), 0) + deals.length - 1).toBe(log.length);
    for (const deal of deals) {
      expect(deal).toMatchObject({ gameId: 'g1', mode: 'bots', seat: 0 });
      expect(deal.points).toHaveLength(3);
      expect(deal.durationMs).toBeGreaterThan(0);
    }

    expect(gameEndData(view, log, service.startedAt, INFO)).toMatchObject({ gameId: 'g1', winners: view.winners, totals: view.totals, moves: log.length, dealsPlayed: view.history.length });
    expect(gameStartData(view, [], INFO)).toMatchObject({ players: 3, deals: 3, bots: [null, 'medium', 'medium'], botVersion: 1, resumed: false });
  });

  it('finds where each deal starts and ends', () => {
    const entry = (at: number, type: string) => ({ seq: 0, at, text: '', action: { type } as never });
    const log = [entry(10, 'draw'), entry(20, 'discard'), entry(30, 'nextDeal'), entry(40, 'draw'), entry(55, 'discard')];
    expect(dealSpan(log, 0, 0)).toEqual({ startAt: 0, endAt: 20, moves: 2 });
    expect(dealSpan(log, 0, 1)).toEqual({ startAt: 30, endAt: 55, moves: 2 });
  });

  it('reports the start once, every deal end, and the game end', () => {
    const { service, step } = playedGame('telemetry-2');
    renderHook(() => useGameTelemetry(service, usePlayerView(service), useGameLog(service), INFO));
    act(() => {
      for (let i = 0; i < 5000 && step(); i += 1);
    });
    const types = tracked.map((e) => e.type).filter((t) => t !== 'game_record');
    const deals = service.getView(0).history.length;
    expect(types).toEqual(['game_start', ...Array<string>(deals).fill('deal_end'), 'game_end']);
  });

  it('does not report deals that were over before a resumed game opened', () => {
    const { service, step } = playedGame('telemetry-3');
    while (service.getView(0).history.length === 0) step();
    const info = { ...INFO, gameId: 'g-resumed' };
    renderHook(() => useGameTelemetry(service, usePlayerView(service), useGameLog(service), info));
    expect(tracked.map((e) => e.type)).toEqual(['game_start']);
    expect(tracked[0]!.data.resumed).toBe(true);
  });
});
