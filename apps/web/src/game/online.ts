// Talking to the game server outside the WebSocket: create or check a room, and what this
// browser remembers (your name, and your seat token per room so a reload puts you back).

import { readStored, writeStored } from './localKeys.ts';

export const ROOM_PATH = /^\/r\/([A-Za-z0-9]{4,8})\/?$/;

/** Where online play is hosted: linked from sites without a game server (the Vercel build). Set VITE_ONLINE_URL to change it. */
export const ONLINE_URL: string = (import.meta.env.VITE_ONLINE_URL as string | undefined) || 'https://rummy.sachinkiranshah.com';

/** Is this site running on the online-play server? */
export const isOnlineSite = (): boolean => location.origin === new URL(ONLINE_URL).origin;

export type OnlineSupport = { readonly available: false } | { readonly available: true; /** The free hosted server, as opposed to someone's own on a home network. */ readonly hosted: boolean };

let support: Promise<OnlineSupport> | null = null;

/** Asks the server once per page load whether online play works here. A static site (Vercel) answers with HTML, or nothing. */
export function onlineSupport(): Promise<OnlineSupport> {
  support ??= call<{ hosted?: boolean }>('/api/info').then(
    ({ status, body }): OnlineSupport => (status === 200 && body ? { available: true, hosted: body.hosted === true } : { available: false }),
    (): OnlineSupport => ({ available: false }),
  );
  return support;
}

/** Tests: forget the answer so the next call asks again. */
export const resetOnlineSupport = (): void => {
  support = null;
};

/** The room is in the address so the hosted server (one Durable Object per room) can route the socket before hello. */
export const socketUrl = (code: string): string => `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws?room=${encodeURIComponent(code.toUpperCase())}`;

export class ServerUnreachable extends Error {
  constructor() {
    super('Can’t reach the game server, so online rooms aren’t available on this site right now. Playing against bots still works.');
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

const tokenKey = (code: string) => `seat:${code}`;
const NAME_KEY = 'name';

function read(key: string): string | null {
  try {
    return readStored(key);
  } catch {
    return null;
  }
}

function write(key: string, value: string | null): void {
  try {
    writeStored(key, value);
  } catch {
    // private window or storage blocked: you'll be asked for your name again after a reload
  }
}

export const savedToken = (code: string) => read(tokenKey(code));
export const saveToken = (code: string, token: string | null) => write(tokenKey(code), token);
export const savedName = () => read(NAME_KEY) ?? '';
export const saveName = (name: string) => write(NAME_KEY, name);
