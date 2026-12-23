import type { RoomObject } from './room-object.ts';

export interface Env {
  readonly ROOMS: DurableObjectNamespace<RoomObject>;
  readonly ROOM_LIMIT: RateLimit;
  readonly ASSETS: Fetcher;
  /** Tests: a shorter AWAY_AFTER_MS (room-object.ts). */
  readonly AWAY_AFTER_MS?: string | number;
}
