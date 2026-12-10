// Talking to the game server outside the WebSocket: create or check a room, and what this
// browser remembers (your name, and your seat token per room so a reload puts you back).

export const ROOM_PATH = /^\/r\/([A-Za-z0-9]{4,8})\/?$/;

export const socketUrl = (): string => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;

export class ServerUnreachable extends Error {
  constructor() {
    super('Can’t reach the game server. Start it with "npm run server" on the computer hosting the game.');
  }
}

async function call<T>(path: string, init?: RequestInit): Promise<{ status: number; body: T | null }> {
  let res: Response;
  try {
    res = await fetch(path, init);
  } catch {
    throw new ServerUnreachable();
  }
  // The Vite dev server answers unknown paths with HTML when the game server isn't running.
  if (!(res.headers.get('content-type') ?? '').includes('application/json')) throw new ServerUnreachable();
  return { status: res.status, body: (await res.json()) as T };
}

export async function createRoom(): Promise<string> {
  const { status, body } = await call<{ code?: string; message?: string }>('/api/rooms', { method: 'POST' });
  if (status === 429 || status === 503) throw new Error(body?.message ?? 'The server is busy. Try again in a minute.');
  if (!body?.code) throw new ServerUnreachable();
  return body.code;
}

export async function roomExists(code: string): Promise<boolean> {
  const { status } = await call<unknown>(`/api/rooms/${code.toUpperCase()}`);
  return status === 200;
}

/** The server's addresses on the home network, for a share link that works on other devices. */
export async function lanAddresses(): Promise<string[]> {
  try {
    const { body } = await call<{ addresses: string[] }>('/api/info');
    return body?.addresses ?? [];
  } catch {
    return [];
  }
}

/** A link friends can open: this page's address, or the LAN address when you opened it as localhost. */
export function shareLink(code: string, lan: readonly string[]): string {
  const local = ['localhost', '127.0.0.1', '[::1]'].includes(location.hostname);
  const host = local && lan[0] ? `${lan[0]}${location.port ? `:${location.port}` : ''}` : location.host;
  return `${location.protocol}//${host}/r/${code}`;
}

// ---- remembered in this browser ----

const tokenKey = (code: string) => `my-rummy:seat:${code}`;
const NAME_KEY = 'my-rummy:name';

function read(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // private window or storage blocked: you'll be asked for your name again after a reload
  }
}

export const savedToken = (code: string) => read(tokenKey(code));
export const saveToken = (code: string, token: string | null) => write(tokenKey(code), token);
export const savedName = () => read(NAME_KEY) ?? '';
export const saveName = (name: string) => write(NAME_KEY, name);
