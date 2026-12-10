import { beforeEach, describe, expect, it } from 'vitest';
import { GameService } from './GameService.ts';
import { readStored, writeStored } from './localKeys.ts';
import { parseRecord } from './record.ts';
import { DEFAULT_HOUSE_RULES } from '@spicy-rummy/engine';

describe('localStorage', () => {
  beforeEach(() => localStorage.clear());

  it('keeps values under the spicy-rummy: prefix', () => {
    writeStored('x', 'new');
    expect(localStorage.getItem('spicy-rummy:x')).toBe('new');
    expect(readStored('x')).toBe('new');
    writeStored('x', null);
    expect(readStored('x')).toBeNull();
  });
});

describe('game records', () => {
  it('are written and read as spicy-rummy, and nothing else', () => {
    const record = new GameService({ setup: { players: 2, deals: 1, rules: DEFAULT_HOUSE_RULES }, seed: 's', schedule: () => 0 }).toRecord();
    expect(record.app).toBe('spicy-rummy');
    expect(parseRecord(JSON.stringify(record)).ok).toBe(true);
    expect(parseRecord(JSON.stringify({ ...record, app: 'my-rummy' })).ok).toBe(false);
  });
});
