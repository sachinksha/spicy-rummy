// Everything this app keeps in localStorage, under one prefix. The game was called My Rummy
// until December 2026; values saved under the old prefix are moved over the first time they're
// read, so saved games, seat links, your name and the sound setting survive the rename.

const PREFIX = 'spicy-rummy:';
const OLD_PREFIX = 'my-rummy:';

export const storageKey = (name: string): string => PREFIX + name;

/** Reads a value, moving it from the old prefix if that's where it is. Throws if storage is blocked. */
export function readStored(name: string): string | null {
  const value = localStorage.getItem(PREFIX + name);
  if (value !== null) return value;
  const old = localStorage.getItem(OLD_PREFIX + name);
  if (old === null) return null;
  localStorage.setItem(PREFIX + name, old);
  localStorage.removeItem(OLD_PREFIX + name);
  return old;
}

/** Writes or removes a value. Throws if storage is blocked. */
export function writeStored(name: string, value: string | null): void {
  localStorage.removeItem(OLD_PREFIX + name);
  if (value === null) localStorage.removeItem(PREFIX + name);
  else localStorage.setItem(PREFIX + name, value);
}
