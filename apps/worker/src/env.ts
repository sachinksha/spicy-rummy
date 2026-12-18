import type { RoomObject } from './room-object.ts';

export interface Env {
  readonly ROOMS: DurableObjectNamespace<RoomObject>;
  readonly ROOM_LIMIT: RateLimit;
  readonly ASSETS: Fetcher;
}
