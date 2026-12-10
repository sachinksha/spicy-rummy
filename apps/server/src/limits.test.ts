import { describe, expect, it } from 'vitest';
import { KeyedLimiter, TokenBucket } from './limits.ts';

describe('rate limits', () => {
  it('allows a burst up to capacity, then refills at the steady rate', () => {
    let t = 0;
    const bucket = new TokenBucket(3, 2, () => t);
    expect([bucket.take(), bucket.take(), bucket.take(), bucket.take()]).toEqual([true, true, true, false]);
    t = 499;
    expect(bucket.take()).toBe(false);
    t = 500; // half a second at 2 per second: one token back
    expect(bucket.take()).toBe(true);
    expect(bucket.take()).toBe(false);
    t = 60_000;
    expect(bucket.full).toBe(true);
  });

  it('keeps a separate bucket per key', () => {
    const limiter = new KeyedLimiter(1, 0.1, () => 0);
    expect(limiter.take('a')).toBe(true);
    expect(limiter.take('a')).toBe(false);
    expect(limiter.take('b')).toBe(true);
  });
});
