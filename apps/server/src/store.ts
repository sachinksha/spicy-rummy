// Rooms on disk, so a server restart loses nothing (architecture doc: "Consistency and failure").
//   <dir>/<CODE>.json  the room's meta, rewritten atomically (write a temp file, then rename)
//   <dir>/<CODE>.log   one accepted move per line (JSON lines), only ever appended
// Rooms are rebuilt by replaying their moves through the engine (ADR 0003).
// Synchronous writes keep moves in order and are fast enough for a few friends' tables.

import { appendFileSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { RoomMeta, RoomStore, StoredMove } from './room.ts';

export class FileRoomStore implements RoomStore {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
    mkdirSync(dir, { recursive: true });
  }

  saveMeta(meta: RoomMeta): void {
    const file = join(this.#dir, `${meta.code}.json`);
    writeFileSync(`${file}.tmp`, JSON.stringify(meta));
    renameSync(`${file}.tmp`, file);
  }

  appendMove(code: string, move: StoredMove): void {
    appendFileSync(join(this.#dir, `${code}.log`), `${JSON.stringify(move)}\n`);
  }

  deleteRoom(code: string): void {
    rmSync(join(this.#dir, `${code}.json`), { force: true });
    rmSync(join(this.#dir, `${code}.log`), { force: true });
  }

  /** Every saved room with its moves. A half-written last line (a crash mid-write) is ignored. */
  loadAll(): { meta: RoomMeta; moves: StoredMove[] }[] {
    return readdirSync(this.#dir)
      .filter((f) => f.endsWith('.json'))
      .map((f) => {
        const meta = JSON.parse(readFileSync(join(this.#dir, f), 'utf8')) as RoomMeta;
        let lines: string[] = [];
        try {
          lines = readFileSync(join(this.#dir, `${meta.code}.log`), 'utf8').split('\n');
        } catch {
          // no moves yet
        }
        const moves: StoredMove[] = [];
        for (const line of lines) {
          if (!line) continue;
          try {
            moves.push(JSON.parse(line) as StoredMove);
          } catch {
            break;
          }
        }
        return { meta, moves };
      });
  }
}

/** For tests: keeps everything in memory. */
export class MemoryRoomStore implements RoomStore {
  readonly metas = new Map<string, RoomMeta>();
  readonly moves = new Map<string, StoredMove[]>();

  saveMeta(meta: RoomMeta): void {
    this.metas.set(meta.code, structuredClone(meta));
  }

  appendMove(code: string, move: StoredMove): void {
    this.moves.set(code, [...(this.moves.get(code) ?? []), structuredClone(move)]);
  }

  deleteRoom(code: string): void {
    this.metas.delete(code);
    this.moves.delete(code);
  }

  loadAll(): { meta: RoomMeta; moves: StoredMove[] }[] {
    return [...this.metas.values()].map((meta) => ({ meta, moves: this.moves.get(meta.code) ?? [] }));
  }
}
