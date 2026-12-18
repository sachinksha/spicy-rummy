// One room, as a Durable Object: the hosted counterpart of RoomRegistry + FileRoomStore + the
// socket handling in apps/server/src/server.ts. The Room class (apps/server/src/room.ts) is the same.
//
// Storage is the object's own SQLite database:
//   kv(key, value)   'meta': the RoomMeta as JSON; 'lastActive': when the last person left
//   moves(seq, json) one accepted move per row, only ever appended
// The tables are made when the room is created, so looking up a code that doesn't exist stores nothing.
//
// Sockets use the hibernation API: between messages the object sleeps and costs nothing. The
// client's heartbeat ping is answered by an auto-response that doesn't wake it. A sleeping object
// loses its memory, so on waking it rebuilds the Room by replaying the moves (ADR 0003) and puts
// back the open sockets from their attachments. Bot timers keep it awake while bots are playing.
//
// Cleanup (8d): an alarm goes off ROOM_TTL after the room went quiet and deletes everything.

import { DurableObject } from 'cloudflare:workers';
import { randomBytes } from 'node:crypto';
import { CLOSE_REPLACED, parseClientMessage, type ServerMessage } from '@spicy-rummy/protocol';
import { TokenBucket } from '../../server/src/limits.ts';
import { Room, type Connection, type RoomDeps, type RoomMeta, type StoredMove } from '../../server/src/room.ts';
import { DEFAULT_SETUP, ROOM_TTL } from '../../server/src/rooms.ts';
import type { Env } from './env.ts';

/** What each socket carries through hibernation: its seat once hello succeeds. */
type Attachment = { readonly seat: number | null };

const PING = '{"type":"ping"}';
const PONG = '{"type":"pong"}';
const MAX_MESSAGE_BYTES = 16 * 1024;
/** Messages dropped for going too fast before the socket is closed. */
const MAX_DROPPED = 50;
const HELLO_TIMEOUT_MS = 10_000;
/** While someone is connected, the alarm just checks back this often. */
const RECHECK_MS = 60 * 60 * 1000;

export class RoomObject extends DurableObject<Env> {
  /** undefined: not loaded since waking; null: there is no room here. */
  #room: Room | null | undefined;
  readonly #conns = new WeakMap<WebSocket, Connection>();
  readonly #limits = new WeakMap<WebSocket, { bucket: TokenBucket; dropped: number }>();
  readonly #deps: RoomDeps;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING, PONG));
    const sql = this.ctx.storage.sql;
    this.#deps = {
      store: {
        saveMeta: (meta) => void sql.exec(`INSERT OR REPLACE INTO kv (key, value) VALUES ('meta', ?)`, JSON.stringify(meta)),
        appendMove: (_code, move) => void sql.exec(`INSERT INTO moves (json) VALUES (?)`, JSON.stringify(move)),
      },
      now: Date.now,
      newSeed: () => crypto.randomUUID(),
      newToken: () => randomBytes(24).toString('base64url'),
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      botDelayMs: 700,
      undoWindowMs: 3000,
    };
  }

  // ---- called by the Worker ----

  /** Make the room with this code. False if one already exists here (the Worker tries another code). */
  create(code: string): boolean {
    if (this.#load()) return false;
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS kv (key TEXT PRIMARY KEY, value TEXT NOT NULL)`);
    this.ctx.storage.sql.exec(`CREATE TABLE IF NOT EXISTS moves (seq INTEGER PRIMARY KEY AUTOINCREMENT, json TEXT NOT NULL)`);
    this.#room = Room.create(code, this.#deps, DEFAULT_SETUP);
    void this.ctx.storage.setAlarm(Date.now() + ROOM_TTL.lobby);
    return true;
  }

  /** For the join screen: the room's phase, or null if there is no such room. */
  summary(): { code: string; phase: RoomMeta['phase'] } | null {
    const room = this.#load();
    return room ? { code: room.code, phase: room.meta.phase } : null;
  }

  /** A WebSocket for this room. Errors (no such room, bad messages) are answered on the socket, as on the Node server. */
  override async fetch(): Promise<Response> {
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    this.ctx.acceptWebSocket(server);
    server.serializeAttachment({ seat: null } satisfies Attachment);
    setTimeout(() => {
      if (this.#attachment(server).seat === null && server.readyState === WebSocket.OPEN) server.close(4001, 'no hello');
    }, HELLO_TIMEOUT_MS);
    return new Response(null, { status: 101, webSocket: client });
  }

  // ---- sockets ----

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const conn = this.#conn(ws);
    let limit = this.#limits.get(ws);
    if (!limit) this.#limits.set(ws, (limit = { bucket: new TokenBucket(40, 10), dropped: 0 }));
    if (!limit.bucket.take()) {
      if (++limit.dropped >= MAX_DROPPED) return ws.close(4008, 'too many messages');
      if (limit.dropped === 1) conn.send({ type: 'error', code: 'rate-limit', message: 'Too many messages at once; some were ignored.' });
      return;
    }
    limit.dropped = 0;
    if (typeof data !== 'string') return conn.send({ type: 'error', code: 'bad-message', message: 'Text frames only.' });
    if (data.length > MAX_MESSAGE_BYTES) return ws.close(1009, 'message too big');
    const parsed = parseClientMessage(data);
    if (!parsed.ok) return conn.send({ type: 'error', code: 'bad-message', message: parsed.error });
    const message = parsed.message;

    if (message.type === 'ping') return conn.send({ type: 'pong' });
    if (message.type === 'hello') {
      if (message.version !== 1) return conn.send({ type: 'error', code: 'version', message: 'Please reload the page to get the latest version.' });
      const room = this.#load();
      if (!room || room.code !== message.room) return conn.send({ type: 'error', code: 'no-room', message: `There is no room ${message.room}.` });
      const seat = room.hello(conn, message);
      if (seat !== null) ws.serializeAttachment({ seat } satisfies Attachment);
      return;
    }
    const { seat } = this.#attachment(ws);
    if (seat === null) return conn.send({ type: 'error', code: 'bad-request', message: 'Say hello first.' });
    this.#load()?.handle(seat, message);
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    this.#left(ws);
    try {
      ws.close(code === 1005 || code === 1006 ? 1000 : code, 'closed');
    } catch {
      // already closed
    }
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    this.#left(ws);
  }

  // ---- cleanup ----

  override async alarm(): Promise<void> {
    const room = this.#load();
    if (!room) return this.#deleteAll();
    const idle = room.idleSince();
    if (idle === null) return void (await this.ctx.storage.setAlarm(Date.now() + RECHECK_MS));
    const since = Math.max(idle, this.#lastActive());
    const due = since + this.#ttl(room);
    if (Date.now() < due) return void (await this.ctx.storage.setAlarm(due));
    console.log(`Removing idle room ${room.code}`);
    room.close();
    await this.#deleteAll();
  }

  // ---- helpers ----

  /** The room, rebuilt from storage after waking, with its open sockets put back. */
  #load(): Room | null {
    if (this.#room !== undefined) return this.#room;
    this.#room = null;
    const sql = this.ctx.storage.sql;
    if (sql.exec(`SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'kv'`).toArray().length === 0) return null;
    const metaRow = sql.exec<{ value: string }>(`SELECT value FROM kv WHERE key = 'meta'`).toArray()[0];
    if (!metaRow) return null;
    const meta = JSON.parse(metaRow.value) as RoomMeta;
    const moves = sql.exec<{ json: string }>(`SELECT json FROM moves ORDER BY seq`).toArray().map((r) => JSON.parse(r.json) as StoredMove);
    try {
      this.#room = new Room(meta, moves, this.#deps);
    } catch (error) {
      console.error(`Room ${meta.code} does not load:`, error);
      return null;
    }
    for (const ws of this.ctx.getWebSockets()) {
      const { seat } = this.#attachment(ws);
      if (seat !== null) this.#room.reattach(seat, this.#conn(ws));
    }
    return this.#room;
  }

  #conn(ws: WebSocket): Connection {
    let conn = this.#conns.get(ws);
    if (!conn) {
      conn = {
        send: (message: ServerMessage) => {
          try {
            ws.send(JSON.stringify(message));
          } catch {
            // closing
          }
        },
        close: () => {
          // Replaced by a newer connection for the same seat: this socket no longer holds it.
          ws.serializeAttachment({ seat: null } satisfies Attachment);
          ws.close(CLOSE_REPLACED, 'replaced by a newer connection');
        },
      };
      this.#conns.set(ws, conn);
    }
    return conn;
  }

  #attachment(ws: WebSocket): Attachment {
    return (ws.deserializeAttachment() as Attachment | null) ?? { seat: null };
  }

  #left(ws: WebSocket): void {
    const { seat } = this.#attachment(ws);
    if (seat === null) return;
    ws.serializeAttachment({ seat: null } satisfies Attachment);
    const room = this.#load();
    if (!room) return;
    room.disconnect(seat, this.#conn(ws));
    if (room.idleSince() !== null) {
      this.ctx.storage.sql.exec(`INSERT OR REPLACE INTO kv (key, value) VALUES ('lastActive', ?)`, String(Date.now()));
      void this.ctx.storage.setAlarm(Date.now() + this.#ttl(room));
    }
  }

  #lastActive(): number {
    const row = this.ctx.storage.sql.exec<{ value: string }>(`SELECT value FROM kv WHERE key = 'lastActive'`).toArray()[0];
    return row ? Number(row.value) : 0;
  }

  #ttl(room: Room): number {
    return room.meta.phase === 'lobby' ? ROOM_TTL.lobby : room.finished ? ROOM_TTL.finished : ROOM_TTL.playing;
  }

  async #deleteAll(): Promise<void> {
    this.#room = null;
    await this.ctx.storage.deleteAlarm();
    await this.ctx.storage.deleteAll();
  }
}
