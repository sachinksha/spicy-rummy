// A token bucket: `capacity` tokens, refilled at `perSecond`. Each request takes one; an empty
// bucket means "too fast". Allows short bursts (a reconnect resending moves) while capping the
// steady rate. Used per socket for messages and per IP address for creating rooms.

export class TokenBucket {
  #tokens: number;
  #at: number;
  readonly #capacity: number;
  readonly #perSecond: number;
  readonly #now: () => number;

  constructor(capacity: number, perSecond: number, now: () => number = Date.now) {
    this.#capacity = capacity;
    this.#perSecond = perSecond;
    this.#now = now;
    this.#tokens = capacity;
    this.#at = now();
  }

  take(): boolean {
    const now = this.#now();
    this.#tokens = Math.min(this.#capacity, this.#tokens + ((now - this.#at) / 1000) * this.#perSecond);
    this.#at = now;
    if (this.#tokens < 1) return false;
    this.#tokens -= 1;
    return true;
  }

  /** True once the bucket has refilled completely, so a per-key map can forget it. */
  get full(): boolean {
    return this.#tokens + ((this.#now() - this.#at) / 1000) * this.#perSecond >= this.#capacity;
  }
}

/** One bucket per key (an IP address), forgetting buckets that have refilled. */
export class KeyedLimiter {
  readonly #buckets = new Map<string, TokenBucket>();
  readonly #make: () => TokenBucket;

  constructor(capacity: number, perSecond: number, now: () => number = Date.now) {
    this.#make = () => new TokenBucket(capacity, perSecond, now);
  }

  take(key: string): boolean {
    if (this.#buckets.size > 10_000) for (const [k, b] of this.#buckets) if (b.full) this.#buckets.delete(k);
    let bucket = this.#buckets.get(key);
    if (!bucket) this.#buckets.set(key, (bucket = this.#make()));
    return bucket.take();
  }
}
