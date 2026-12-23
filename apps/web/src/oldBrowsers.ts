/**
 * Fills in newer built-in functions on phones whose Android WebView (or browser)
 * was never updated. The app installs on Android 8 and up, and a WebView from 2021
 * stopped with "at is not a function" on the first screen of a game.
 *
 * The build tool only rewrites syntax, never missing functions, so when the code
 * starts using a newer one, add it here. Imported first in main.tsx, before anything
 * can call them. Browsers that have the real thing keep it.
 */
export function fillIn(target: object, name: string, value: (...args: never[]) => unknown): void {
  // Not enumerable, like the built-in ones, so `for...in` never sees them.
  if (!(name in target)) Object.defineProperty(target, name, { value, writable: true, configurable: true });
}

/** Chrome 92. */
export function at<T>(this: ArrayLike<T>, index: number): T | undefined {
  const i = Math.trunc(index) || 0;
  return this[i < 0 ? this.length + i : i];
}

/** Chrome 97. */
export function findLastIndex<T>(this: ArrayLike<T>, test: (item: T, index: number, all: ArrayLike<T>) => unknown): number {
  for (let i = this.length - 1; i >= 0; i--) if (test(this[i]!, i, this)) return i;
  return -1;
}

/** Chrome 97. */
export function findLast<T>(this: ArrayLike<T>, test: (item: T, index: number, all: ArrayLike<T>) => unknown): T | undefined {
  const i = findLastIndex.call(this, test as never);
  return i < 0 ? undefined : this[i];
}

/** Chrome 92. Online play names its connections with these. */
export function randomUUID(): string {
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6]! & 0x0f) | 0x40; // version 4
  b[8] = (b[8]! & 0x3f) | 0x80; // the standard variant
  const hex = [...b].map((n) => n.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

fillIn(Array.prototype, 'at', at);
fillIn(Array.prototype, 'findLastIndex', findLastIndex);
fillIn(Array.prototype, 'findLast', findLast);
if (typeof crypto !== 'undefined') fillIn(crypto, 'randomUUID', randomUUID);
