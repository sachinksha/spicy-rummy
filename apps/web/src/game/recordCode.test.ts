import { describe, expect, it } from 'vitest';
import { DEFAULT_HOUSE_RULES } from '@spicy-rummy/engine';
import { GameService } from './GameService.ts';
import { parseRecord } from './record.ts';
import { decodeRecordText, encodeRecordText } from './recordCode.ts';

/** A game a few dozen moves in: the human draws from the stock and throws their first card. */
function playedGame(): GameService {
  let now = 1_000_000;
  const queue: (() => void)[] = [];
  const service = new GameService({
    setup: { players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES },
    seed: 'code',
    now: () => now,
    schedule: (fn: () => void) => queue.push(fn),
    cancel: () => {},
  });
  for (let i = 0; i < 80 && service.getView(0).status === 'playing'; i++) {
    const view = service.getView(0);
    now += 2500;
    if (view.turn === 0 && view.phase === 'draw') service.dispatch({ type: 'draw', player: 0, from: 'stock' });
    else if (view.turn === 0 && view.phase === 'discard') service.dispatch({ type: 'discard', player: 0, card: view.hand[0]!.id });
    else {
      const next = queue.shift();
      if (!next) break;
      next();
    }
  }
  return service;
}

describe('game record codes', () => {
  it('turns a record into a short code and back into the same game', async () => {
    const original = playedGame();
    const json = original.recordText();
    const code = await encodeRecordText(json);
    expect(code).toMatch(/^SR1-[A-Za-z0-9_-]+$/);
    expect(original.getLog().length).toBeGreaterThan(30);
    expect(code.length).toBeLessThan(json.length / 3);

    const decoded = await decodeRecordText(code);
    expect(decoded).toEqual({ ok: true, json });
    const parsed = parseRecord((decoded as { json: string }).json);
    expect(parsed.ok).toBe(true);
    const resumed = GameService.fromRecord((parsed as { ok: true; record: Parameters<typeof GameService.fromRecord>[0] }).record, { schedule: () => null, cancel: () => {} });
    expect(resumed.getLog()).toEqual(original.getLog());
  });

  it('ignores spaces and line breaks a chat app adds to a pasted code', async () => {
    const code = await encodeRecordText('{"app":"spicy-rummy"}');
    const wrapped = `  ${code.slice(0, 10)}\n${code.slice(10, 20)} ${code.slice(20)}\n`;
    expect(await decodeRecordText(wrapped)).toEqual({ ok: true, json: '{"app":"spicy-rummy"}' });
  });

  it('still takes the plain JSON that older versions copied', async () => {
    expect(await decodeRecordText(' {"app":"spicy-rummy"} ')).toEqual({ ok: true, json: '{"app":"spicy-rummy"}' });
  });

  it('explains a cut-off or damaged code', async () => {
    const code = await encodeRecordText(playedGame().recordText());
    expect(await decodeRecordText(code.slice(0, code.length / 2))).toMatchObject({ ok: false, message: expect.stringContaining('incomplete or damaged') });
    expect(await decodeRecordText('SR1-!!!')).toMatchObject({ ok: false });
  });
});
