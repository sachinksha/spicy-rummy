// Everything this app keeps in localStorage, under one prefix.

const PREFIX = 'spicy-rummy:';

export const storageKey = (name: string): string => PREFIX + name;

/** Reads a value. Throws if storage is blocked. */
export function readStored(name: string): string | null {
  return localStorage.getItem(PREFIX + name);
}

/** Writes or removes a value. Throws if storage is blocked. */
export function writeStored(name: string, value: string | null): void {
  if (value === null) localStorage.removeItem(PREFIX + name);
  else localStorage.setItem(PREFIX + name, value);
}
