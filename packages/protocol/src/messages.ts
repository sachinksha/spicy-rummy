// The wire protocol between a browser and the server: one JSON message per WebSocket frame.
// Architecture doc: "Milestone 8 plan / Protocol".
//
// Client messages are untrusted, so the server parses them with these schemas before
// anything else; the engine then checks whether a move is legal. Server messages come
// from our own server, so the client only checks their shape lightly.

import { z } from 'zod';
import type { DealCount, GameAction, GameSetup, PlayerView, RuleError, Seat } from '@spicy-rummy/engine';
import type { BotLevel } from '@spicy-rummy/bots';
import type { LogEntry } from './describe.ts';

export const PROTOCOL_VERSION = 1;

/**
 * WebSocket close code the server uses when a newer connection (another tab, or the
 * same player on another device) takes the seat. The old client must not reconnect on
 * its own, or the two would take the seat from each other forever.
 */
export const CLOSE_REPLACED = 4000;

/** The client pings the server this often; the server answers with a pong. */
export const HEARTBEAT_MS = 5_000;
/**
 * Hearing nothing at all from the server for this long means the connection is dead,
 * even if the browser still calls the socket open (a phone that slept, a network that
 * changed). Silence, not turn length: the pings flow whatever the game is doing.
 */
export const SILENCE_MS = 15_000;

const seat = z.number().int().min(0).max(5);
const cardId = z.number().int().min(0).max(10_000);
const groups = z.array(z.array(cardId).max(14).readonly()).max(14).readonly();

/** Every GameAction, by shape only. Whether it is legal is the engine's job. */
export const actionSchema = z.discriminatedUnion('type', [
  z.object({ type: z.literal('draw'), player: seat, from: z.enum(['stock', 'open']) }),
  z.object({ type: z.literal('discard'), player: seat, card: cardId }),
  z.object({ type: z.literal('undoDiscard'), player: seat }),
  z.object({ type: z.literal('seeWildJoker'), player: seat }),
  z.object({ type: z.literal('requestRedeal'), player: seat }),
  z.object({ type: z.literal('drop'), player: seat }),
  z.object({ type: z.literal('declare'), player: seat, finish: cardId, groups }),
  z.object({ type: z.literal('showHand'), player: seat, groups }),
  z.object({ type: z.literal('nextDeal') }),
]);

const houseRules = z.object({ hints: z.boolean(), jokerFreeEnds: z.boolean(), jokerFaceUp: z.boolean() });
const setupSchema = z.object({
  players: z.number().int().min(2).max(6),
  deals: z.union([z.literal(1), z.literal(3), z.literal(5), z.literal(7)]),
  rules: houseRules,
});
const roomCode = z.string().regex(/^[A-Z0-9]{4,8}$/);
const name = z.string().trim().min(1).max(24);

export const clientMessageSchema = z.discriminatedUnion('type', [
  /** Join a room (no token) or come back to your seat (token). `lastSeq` = last log entry you saw. */
  z.object({ type: z.literal('hello'), version: z.literal(PROTOCOL_VERSION), room: roomCode, name: name.optional(), token: z.string().max(64).optional(), lastSeq: z.number().int().min(0) }),
  /** A move. `clientSeq` makes resends safe: the same number gets the same answer. */
  z.object({ type: z.literal('act'), action: actionSchema, clientSeq: z.number().int().min(0) }),
  /** Host only, in the lobby: change the setup, put a bot in a seat or clear it, start. */
  z.object({ type: z.literal('configure'), setup: setupSchema }),
  z.object({ type: z.literal('setBot'), seat, level: z.enum(['easy', 'medium', 'hard']).nullable() }),
  z.object({ type: z.literal('start') }),
  /**
   * During a game: let a bot play someone's seat, or give it back (null). The host's job; while the
   * host is away, any player may let a bot play for someone who is away (the host included).
   */
  z.object({ type: z.literal('handToBot'), seat, level: z.enum(['easy', 'medium', 'hard']).nullable() }),
  /**
   * Host only: put a person out of the room for good. A bot takes the seat, and their token stops
   * working. In the lobby the host can open the seat again; once the game has started nobody can take it.
   */
  z.object({ type: z.literal('remove'), seat }),
  /** During a game: you are leaving on purpose, not dropping out. Your seat is kept; hello with your token takes it again. */
  z.object({ type: z.literal('leave') }),
  /** Heartbeat: "are you still there?" Answered with a pong, before or after hello. */
  z.object({ type: z.literal('ping') }),
]);

export type ClientMessage = z.infer<typeof clientMessageSchema>;

/** Parses one untrusted frame from a browser. */
export function parseClientMessage(text: string): { ok: true; message: ClientMessage } | { ok: false; error: string } {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return { ok: false, error: 'not JSON' };
  }
  const parsed = clientMessageSchema.safeParse(value);
  return parsed.success ? { ok: true, message: parsed.data } : { ok: false, error: parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ') };
}

/** One seat as everyone in the room sees it. */
export type SeatInfo = {
  readonly seat: Seat;
  /** Player name, or "Bot 3" for a bot; null for an empty lobby seat. */
  readonly name: string | null;
  readonly kind: 'human' | 'bot' | 'empty';
  /** A bot's level, also set while a bot covers for a disconnected player. */
  readonly bot: BotLevel | null;
  readonly connected: boolean;
  readonly host: boolean;
  /** Not connected because they chose to leave (a dropped connection is just `connected: false`). Missing from older servers. */
  readonly left?: boolean;
  /** The host removed this player during the game: the seat keeps their name and score, and a bot plays it to the end. Missing from older servers. */
  readonly removed?: boolean;
};

export type RoomInfo = {
  readonly code: string;
  readonly phase: 'lobby' | 'playing';
  readonly setup: GameSetup;
  readonly seats: readonly SeatInfo[];
};

export type ServerMessage =
  /** Sent after hello: who you are, the room, and (once playing) your view and the log since lastSeq. */
  | { readonly type: 'welcome'; readonly seat: Seat; readonly token: string; readonly room: RoomInfo; readonly view: PlayerView | null; readonly log: readonly LogEntry[]; readonly startedAt: number | null; /** The highest clientSeq the server has seen from this seat, so a reloaded page continues after it. */ readonly lastClientSeq: number }
  /** The room changed: lobby settings, who is seated or connected. `seat` is yours (it can change in the lobby when seats are removed). */
  | { readonly type: 'room'; readonly room: RoomInfo; readonly seat: Seat }
  /** The game started; everyone gets their first view. */
  | { readonly type: 'started'; readonly view: PlayerView; readonly startedAt: number }
  /** One accepted move, with this seat's new view. */
  | { readonly type: 'update'; readonly entry: LogEntry; readonly view: PlayerView }
  /** Your move with this clientSeq was refused. */
  | { readonly type: 'reject'; readonly clientSeq: number; readonly error: RuleError }
  /** Your move with this clientSeq was accepted (its update has been sent too). */
  | { readonly type: 'ack'; readonly clientSeq: number; readonly seq: number }
  /** The answer to a ping. */
  | { readonly type: 'pong' }
  /** Something about the request was wrong (bad message, unknown room, not the host). */
  | { readonly type: 'error'; readonly code: 'bad-message' | 'bad-request' | 'no-room' | 'room-full' | 'not-host' | 'not-in-lobby' | 'bad-token' | 'version' | 'rate-limit' | 'name-taken'; readonly message: string; /** With 'bad-token': the host removed you. (A flag, not a code of its own, so pages from before 1.11.0 also stop reconnecting.) */ readonly removed?: true };

export type { DealCount, GameAction };

// Compile-time guard: the schema and the engine's GameAction must describe the same moves.
// If a new action is added to the engine and not here (or the other way round), this fails to build.
type SchemaAction = z.infer<typeof actionSchema>;
type Same<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export const ACTION_SCHEMA_MATCHES_ENGINE: Same<SchemaAction, GameAction> = true;
