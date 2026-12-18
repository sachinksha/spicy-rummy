# 0006: Host online rooms on Cloudflare, one Durable Object per room

**Status:** accepted (December 2026). Replaces the Fly.io hosting described in the architecture doc (8d).

## Context

The hosted game ran on Fly.io: the Node server (`apps/server`) on one small machine, with rooms
saved on a volume. Fly's welcome credit ran out, and the game must stay free to run. The other
games' servers (game-telemetry and peer-signal) already run on Cloudflare's free plan.

## Decision

- **A Worker serves the web app** as static assets and answers `/api/*` and `/ws`
  (`apps/worker/src/worker.ts`). The HTTP API and the WebSocket protocol (ADR 0004) are unchanged.
- **Each room is its own Durable Object,** named by its code (`apps/worker/src/room-object.ts`).
  The room's object is the only writer of its game, as the room was in the one Node process, so
  moves still go through `Room` one at a time. Rooms don't share anything, so no single object or
  machine limits how many games can run at once.
- **The same `Room` class.** The object provides a `RoomStore` backed by its SQLite storage (meta and
  an append-only move log) and a `Connection` per socket. The Node server keeps running it for play
  on a home network, so the rules and the protocol live in one place.
- **Hibernating sockets.** Between messages the object sleeps and costs nothing. Heartbeats are
  answered by an auto-response that doesn't wake it. On waking it rebuilds the room by replaying the
  log (ADR 0003), which takes about 1 ms, and puts each socket back on its seat from the socket's
  attachment (`Room.reattach`).
- **The room is in the socket address** (`/ws?room=CODE`), because the Worker has to pick the
  object before the first message.
- **Cleanup by alarm:** each room sets an alarm for when it would expire (`ROOM_TTL`) and deletes
  its own storage. This replaces the hourly sweep.
- **Deployed by hand** (`npm run deploy`), like the other Cloudflare projects: CI has no Cloudflare secret.

## Alternatives

- *Cloudflare Containers running the Node server as it is:* almost no code change, but it needs
  the paid Workers plan ($5 a month), and rooms would still sit in one process's memory.
- *Another free VM (Oracle, Google Cloud's e2-micro):* free, but it's a machine to patch and keep
  running, and it would still be one region and one process.

## Consequences

- The free plan's daily limits (requests, duration, storage rows) are the ceiling, not one
  machine's memory. Past a limit, requests fail until the daily reset instead of being billed. The
  README lists the limits.
- Rooms on Fly weren't moved over. Open games there ended with the move.
- The Node server's proxy and redirect options (`TRUST_PROXY`, `CANONICAL_ORIGIN`) are no longer
  used by the hosted game.
