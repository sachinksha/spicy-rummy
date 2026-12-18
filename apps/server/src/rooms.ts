// All rooms on this server, by code.

import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { DEFAULT_HOUSE_RULES, type GameSetup } from '@spicy-rummy/engine';
import { Room, type RoomDeps, type RoomMeta, type RoomStore, type StoredMove } from './room.ts';

/** No 0/O or 1/I, so a code read aloud across the table is never ambiguous. */
export const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DEFAULT_SETUP: GameSetup = { players: 3, deals: 5, rules: DEFAULT_HOUSE_RULES };

export type RegistryStore = RoomStore & { loadAll(): { meta: RoomMeta; moves: StoredMove[] }[]; deleteRoom(code: string): void };
export type RegistryOptions = Partial<RoomDeps> & { readonly store: RegistryStore };

const HOUR = 60 * 60 * 1000;
/**
 * How long a room with nobody connected is kept (8d). A lobby nobody started and a finished game
 * go after a day; a game left halfway waits a week in case the table comes back to it.
 */
export const ROOM_TTL = { lobby: 24 * HOUR, finished: 24 * HOUR, playing: 7 * 24 * HOUR };

export class RoomRegistry {
  readonly #rooms = new Map<string, Room>();
  readonly #deps: RoomDeps;
  readonly #store: RegistryStore;

  constructor({ store, ...deps }: RegistryOptions) {
    this.#store = store;
    this.#deps = {
      store,
      now: Date.now,
      newSeed: () => randomUUID(),
      newToken: () => randomBytes(24).toString('base64url'),
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      botDelayMs: 700,
      undoWindowMs: 3000,
      ...deps,
    };
    for (const { meta, moves } of store.loadAll()) {
      try {
        this.#rooms.set(meta.code, new Room(meta, moves, this.#deps));
      } catch (error) {
        console.error(`Skipping room ${meta.code}:`, error);
      }
    }
  }

  create(setup: GameSetup = DEFAULT_SETUP): Room {
    let code: string;
    do {
      code = Array.from({ length: 4 }, () => CODE_LETTERS[randomInt(CODE_LETTERS.length)]).join('');
    } while (this.#rooms.has(code));
    const room = Room.create(code, this.#deps, setup);
    this.#rooms.set(code, room);
    return room;
  }

  get(code: string): Room | undefined {
    return this.#rooms.get(code);
  }

  get size(): number {
    return this.#rooms.size;
  }

  /** Forget rooms that have been empty longer than ROOM_TTL allows. Returns the codes removed. */
  sweep(now: number = this.#deps.now()): string[] {
    const removed: string[] = [];
    for (const [code, room] of this.#rooms) {
      const idle = room.idleSince();
      if (idle === null) continue;
      const ttl = room.meta.phase === 'lobby' ? ROOM_TTL.lobby : room.finished ? ROOM_TTL.finished : ROOM_TTL.playing;
      if (now - idle < ttl) continue;
      room.close();
      this.#rooms.delete(code);
      this.#store.deleteRoom(code);
      removed.push(code);
    }
    return removed;
  }

  close(): void {
    for (const room of this.#rooms.values()) room.close();
  }
}
