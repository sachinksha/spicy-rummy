import { afterEach, describe, expect, it, vi } from 'vitest';
import { newSeed } from './seed.ts';

describe('newSeed', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('works without crypto.randomUUID, as on a plain-http page', () => {
    vi.stubGlobal('crypto', { getRandomValues: globalThis.crypto.getRandomValues.bind(globalThis.crypto) });
    const a = newSeed();
    expect(a).toMatch(/^[0-9a-f]{32}$/);
    expect(newSeed()).not.toBe(a);
  });
});
