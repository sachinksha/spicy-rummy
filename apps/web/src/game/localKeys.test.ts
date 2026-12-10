import { beforeEach, describe, expect, it } from 'vitest';
import { readStored, writeStored } from './localKeys.ts';
import { savedName, savedToken } from './online.ts';
import { soundEnabled } from './sound.ts';

describe('localStorage after the rename to Spicy Rummy', () => {
  beforeEach(() => localStorage.clear());

  it('moves values saved under the old my-rummy: prefix the first time they are read', () => {
    localStorage.setItem('my-rummy:name', 'Asha');
    localStorage.setItem('my-rummy:seat:K7QX', 'tok');
    localStorage.setItem('my-rummy:sound', 'off');
    expect(savedName()).toBe('Asha');
    expect(savedToken('K7QX')).toBe('tok');
    expect(soundEnabled()).toBe(false);
    expect(localStorage.getItem('spicy-rummy:name')).toBe('Asha');
    expect(localStorage.getItem('my-rummy:name')).toBeNull();
  });

  it('prefers the new key and clears the old one on write', () => {
    localStorage.setItem('my-rummy:x', 'old');
    writeStored('x', 'new');
    expect(readStored('x')).toBe('new');
    expect(localStorage.getItem('my-rummy:x')).toBeNull();
  });
});

describe('game records after the rename', () => {
  it('still reads a record saved as my-rummy, and writes new ones as spicy-rummy', async () => {
    const { GameService } = await import('./GameService.ts');
    const { parseRecord } = await import('./record.ts');
    const { DEFAULT_HOUSE_RULES } = await import('@spicy-rummy/engine');
    const record = new GameService({ setup: { players: 2, deals: 1, rules: DEFAULT_HOUSE_RULES }, seed: 's', schedule: () => 0 }).toRecord();
    expect(record.app).toBe('spicy-rummy');
    expect(parseRecord(JSON.stringify({ ...record, app: 'my-rummy' })).ok).toBe(true);
  });
});
