import { DEFAULT_HOUSE_RULES, newGame, parseCards, type GameSetup } from '@spicy-rummy/engine';
import { describe, expect, it } from 'vitest';
import { GameService } from './GameService.ts';
import { parseRecord, type GameRecord } from './record.ts';

/** A manual scheduler, so tests control when bots move. */
function fakeTimers() {
  let now = 1_000_000;
  const queue: { fn: () => void; at: number; id: number }[] = [];
  let nextId = 1;
  return {
    now: () => now,
    schedule: (fn: () => void, ms: number) => {
      const id = nextId++;
      queue.push({ fn, at: now + ms, id });
      return id;
    },
    cancel: (id: unknown) => {
      const i = queue.findIndex((t) => t.id === id);
      if (i >= 0) queue.splice(i, 1);
    },
    /** Runs the next timer and returns its delay, or null. */
    runNext(): number | null {
      queue.sort((a, b) => a.at - b.at);
      const t = queue.shift();
      if (!t) return null;
      const delay = t.at - now;
      now = t.at;
      t.fn();
      return delay;
    },
    pending: () => queue.length,
  };
}

const SETUP: GameSetup = { players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES };

/** Finds a seed where the human (seat 0) moves first, so tests start on the human's turn. */
function humanFirst(timers: ReturnType<typeof fakeTimers>): GameService {
  for (let i = 0; i < 50; i++) {
    const service = new GameService({ setup: SETUP, seed: `svc-${i}`, ...timers });
    if (service.getView(0).turn === 0) return service;
    service.dispose();
  }
  throw new Error('No seed found');
}

describe('GameService', () => {
  it('waits for the human, then lets bots play after a discard', () => {
    const timers = fakeTimers();
    const service = humanFirst(timers);
    expect(timers.pending()).toBe(0);

    service.dispatch({ type: 'draw', player: 0, from: 'stock' });
    const card = service.getView(0).hand[0]!.id;
    service.dispatch({ type: 'discard', player: 0, card });

    // P4: the first bot waits for the undo window after a human discard.
    expect(timers.runNext()).toBe(3000);
    expect(service.getLog().at(-1)?.text.startsWith(`${service.nameOf(1)} `)).toBe(true);
    expect(service.nameOf(1)).not.toBe('Bot 1');
  });

  it('cancels the bot move when the human undoes the discard', () => {
    const timers = fakeTimers();
    const service = humanFirst(timers);
    service.dispatch({ type: 'draw', player: 0, from: 'stock' });
    service.dispatch({ type: 'discard', player: 0, card: service.getView(0).hand[0]!.id });
    expect(service.dispatch({ type: 'undoDiscard', player: 0 }).ok).toBe(true);
    expect(timers.pending()).toBe(0);
    expect(service.getView(0).turn).toBe(0);
  });

  it('returns the same view object until something changes (useSyncExternalStore)', () => {
    const timers = fakeTimers();
    const service = humanFirst(timers);
    const a = service.getView(0);
    expect(service.getView(0)).toBe(a);
    service.dispatch({ type: 'draw', player: 0, from: 'stock' });
    expect(service.getView(0)).not.toBe(a);
  });

  it('stamps every log entry with the time it was accepted (P5)', () => {
    const timers = fakeTimers();
    const service = humanFirst(timers);
    service.dispatch({ type: 'draw', player: 0, from: 'stock' });
    expect(service.getLog()[0]).toMatchObject({ seq: 1, at: timers.now(), text: 'You drew from the stock' });
  });

  it('rejects illegal moves without changing anything', () => {
    const timers = fakeTimers();
    const service = humanFirst(timers);
    const before = service.getView(0);
    const result = service.dispatch({ type: 'discard', player: 0, card: before.hand[0]!.id });
    expect(result.ok).toBe(false);
    expect(service.getView(0)).toBe(before);
    expect(service.getLog()).toHaveLength(0);
  });

  it('plays bots through to the end of a deal when the human keeps discarding', () => {
    const timers = fakeTimers();
    const service = humanFirst(timers);
    for (let step = 0; step < 2000 && service.getView(0).status === 'playing'; step++) {
      const view = service.getView(0);
      if (view.phase === 'showing' && view.seats[0]!.shownGroups === null && view.declaration?.seat !== 0) {
        service.dispatch({ type: 'showHand', player: 0, groups: [] });
      } else if (view.turn === 0 && view.phase === 'draw') {
        service.dispatch({ type: 'draw', player: 0, from: 'stock' });
      } else if (view.turn === 0 && view.phase === 'discard') {
        service.dispatch({ type: 'discard', player: 0, card: view.hand[0]!.id });
      } else if (timers.runNext() === null) {
        break;
      }
    }
    expect(service.getView(0).status).not.toBe('playing');
  });
});

describe('GameService bot levels', () => {
  it('uses a bot per seat and exposes their labels', async () => {
    const { easyBot, hardBot } = await import('@spicy-rummy/bots');
    const timers = fakeTimers();
    const service = new GameService({ setup: SETUP, seed: 'levels', bot: [easyBot, easyBot, hardBot], ...timers });
    expect(service.botLabels).toEqual([null, 'Easy', 'Hard']);
  });
});

describe('game records (save/resume)', () => {
  /** Plays the human by always drawing from the stock and discarding the first card, until `steps` run out. */
  function playSome(service: GameService, timers: ReturnType<typeof fakeTimers>, steps: number) {
    for (let i = 0; i < steps && service.getView(0).status === 'playing'; i++) {
      const view = service.getView(0);
      if (view.phase === 'showing' && view.seats[0]!.shownGroups === null && view.declaration?.seat !== 0) service.dispatch({ type: 'showHand', player: 0, groups: [] });
      else if (view.turn === 0 && view.phase === 'draw') service.dispatch({ type: 'draw', player: 0, from: 'stock' });
      else if (view.turn === 0 && view.phase === 'discard') service.dispatch({ type: 'discard', player: 0, card: view.hand[0]!.id });
      else if (timers.runNext() === null) break;
    }
  }

  it('replays to exactly the same game, log and timestamps, through JSON', () => {
    const timers = fakeTimers();
    const original = new GameService({ setup: SETUP, seed: 'record', ...timers });
    playSome(original, timers, 60);
    const record = parseRecord(JSON.stringify(original.toRecord()));
    expect(record.ok).toBe(true);
    const resumed = GameService.fromRecord((record as { record: GameRecord }).record, { schedule: () => null, cancel: () => {} });
    expect(resumed.getView(0)).toEqual(original.getView(0));
    expect(resumed.getView(1)).toEqual(original.getView(1));
    expect(resumed.getLog()).toEqual(original.getLog());
    expect(resumed.startedAt).toBe(original.startedAt);
  });

  it('keeps each seat on the same bot level', async () => {
    const { easyBot, hardBot } = await import('@spicy-rummy/bots');
    const timers = fakeTimers();
    const original = new GameService({ setup: SETUP, seed: 'levels', bot: [easyBot, hardBot, easyBot], ...timers });
    expect(original.toRecord().bots).toEqual([null, 'hard', 'easy']);
    expect(GameService.fromRecord(original.toRecord(), timers).botLabels).toEqual([null, 'Hard', 'Easy']);
  });

  it('refuses a record whose moves have been tampered with', () => {
    const timers = fakeTimers();
    const original = humanFirst(timers);
    original.dispatch({ type: 'draw', player: 0, from: 'stock' });
    const record = original.toRecord();
    const forged = { ...record, actions: [...record.actions, { at: 0, action: { type: 'discard' as const, player: 1, card: 0 } }] };
    expect(() => GameService.fromRecord(forged, timers)).toThrow(/Move 2 in the record is not legal/);
  });

  it('explains records it cannot read', () => {
    expect(parseRecord('nope')).toMatchObject({ ok: false, message: expect.stringContaining('doesn’t look like a game record') });
    expect(parseRecord('{"app":"other"}')).toMatchObject({ ok: false });
    expect(parseRecord(JSON.stringify({ app: 'spicy-rummy', version: 99 }))).toMatchObject({ ok: false, message: expect.stringContaining('version 99') });
  });
});

describe('finishDeal (skip to the result)', () => {
  /** Three players, bots only move when finishDeal plays them; seat 0 has the first turn. */
  function atHumanTurn(): GameService {
    for (let i = 0; i < 50; i++) {
      const s = new GameService({ setup: { players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES }, seed: `skip-${i}`, schedule: () => null, cancel: () => {} });
      if (s.getView().turn === 0) return s;
    }
    throw new Error('No seed found');
  }

  it('plays the bots out to the end of the deal after the human drops, telling the screen once', () => {
    const s = atHumanTurn();
    s.dispatch({ type: 'drop', player: 0 });
    let changes = 0;
    s.subscribe(() => changes++);
    const before = s.getLog().length;
    s.finishDeal();
    expect(s.getView().status).toBe('between-deals');
    expect(s.getLog().length).toBeGreaterThan(before);
    expect(changes).toBe(1);
    // The record replays to the same place.
    expect(GameService.fromRecord(s.toRecord(), { schedule: () => null, cancel: () => {} }).getView()).toEqual(s.getView());
  });

  it('does nothing while the human is still in the deal', () => {
    const s = atHumanTurn();
    const log = s.getLog();
    s.finishDeal();
    expect(s.getLog()).toBe(log);
    expect(s.getView().status).toBe('playing');
  });

  it('R16: a bot with three doubles asks for the redeal at once, while it is still the human’s turn', () => {
    const timers = fakeTimers();
    const fresh = newGame({ players: 4, deals: 3, rules: DEFAULT_HOUSE_RULES }, 'redeal-bot');
    const human = fresh.deal.turn;
    const bot = (human + 2) % 4; // two seats round: it would otherwise wait two turns
    const hands = fresh.deal.hands.map((h, s) => (s === bot ? parseCards('4H 4H 9C 9C KS KS 2D 5D 7S JC QH 3S 8D', 2000) : h));
    const service = new GameService({ setup: fresh.setup, seed: 'redeal-bot', game: { ...fresh, deal: { ...fresh.deal, hands } }, humanSeat: human, ...timers });
    expect(service.getView().turn).toBe(human);
    timers.runNext();
    const view = service.getView();
    expect(view.status).toBe('between-deals');
    expect(view.history.at(-1)?.outcome).toMatchObject({ kind: 'void', rule: 'R16', seat: bot });
    service.dispose();
  });
});

