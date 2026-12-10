// All rooms on this server, by code.

import { randomBytes, randomInt, randomUUID } from 'node:crypto';
import { DEFAULT_HOUSE_RULES, type GameSetup } from '@my-rummy/engine';
import { Room, type RoomDeps, type RoomMeta, type RoomStore, type StoredMove } from './room.ts';

/** No 0/O or 1/I, so a code read aloud across the table is never ambiguous. */
const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const DEFAULT_SETUP: GameSetup = { players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES };

export type RegistryOptions = Partial<RoomDeps> & { readonly store: RoomStore & { loadAll(): { meta: RoomMeta; moves: StoredMove[] }[] } };

export class RoomRegistry {
  readonly #rooms = new Map<string, Room>();
  readonly #deps: RoomDeps;

  constructor({ store, ...deps }: RegistryOptions) {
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

  close(): void {
    for (const room of this.#rooms.values()) room.close();
  }
}
