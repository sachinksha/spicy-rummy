import { describe, expect, it } from 'vitest';
import { applyGameAction, DEFAULT_HOUSE_RULES, newGame, viewFor } from '@spicy-rummy/engine';
import { describeAction, parseClientMessage, PROTOCOL_VERSION } from './index.ts';

const hello = { type: 'hello', version: PROTOCOL_VERSION, room: 'K7QX', name: 'Asha', lastSeq: 0 };

describe('parseClientMessage', () => {
  it('accepts well-formed messages', () => {
    expect(parseClientMessage(JSON.stringify(hello))).toEqual({ ok: true, message: hello });
    const act = { type: 'act', clientSeq: 3, action: { type: 'declare', player: 1, finish: 12, groups: [[1, 2, 3]] } };
    expect(parseClientMessage(JSON.stringify(act))).toMatchObject({ ok: true });
  });

  it.each([
    ['not JSON', '{nope'],
    ['unknown type', JSON.stringify({ type: 'cheat' })],
    ['bad room code', JSON.stringify({ ...hello, room: 'k7' })],
    ['old protocol', JSON.stringify({ ...hello, version: 0 })],
    ['seat out of range', JSON.stringify({ type: 'act', clientSeq: 1, action: { type: 'drop', player: 9 } })],
    ['unknown action', JSON.stringify({ type: 'act', clientSeq: 1, action: { type: 'peek', player: 0 } })],
    ['huge name', JSON.stringify({ ...hello, name: 'x'.repeat(200) })],
  ])('rejects %s', (_, text) => {
    expect(parseClientMessage(text).ok).toBe(false);
  });

  it('ignores extra fields instead of passing them on', () => {
    const parsed = parseClientMessage(JSON.stringify({ ...hello, admin: true }));
    expect(parsed.ok && 'admin' in parsed.message).toBe(false);
  });
});

describe('describeAction with player names', () => {
  it('uses the names it is given', () => {
    const game = newGame({ players: 3, deals: 3, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds: false } }, 'names');
    const seat = game.deal.turn;
    const action = viewFor(game, seat).legal.find((a) => a.type === 'draw' && a.from === 'stock')!;
    const after = applyGameAction(game, action);
    if (!after.ok) throw new Error(after.error.message);
    const names = ['Asha', 'Ravi', 'Meera'];
    expect(describeAction(game, action, after.value, (s) => names[s]!)).toBe(`${names[seat]} drew from the stock`);
  });
});
