# 0004: Online protocol: full views, idempotent moves, one shared client interface

**Status:** accepted (milestone 8a)

## Context

Milestone 8 moves the game onto a server so friends can play on the home network
(decisions in the architecture doc: Node + `ws`, home network first, seated players only).
The browser must not be able to cheat, a dropped connection must cost nothing, and the
existing UI should not need rewriting.

## Decision

- **`packages/protocol`** holds everything both sides share: message types, zod schemas for
  client messages, `LogEntry`, `describeAction`, and the `GameClient` interface.
- **The UI talks to `GameClient`.** `GameService` (offline, bots in the browser) and
  `RemoteGameService` (online, over a WebSocket) both implement it. `dispatch` may return a
  promise, so screens `await` it either way. Seat names come through a React context, so
  "You / Bot 2" offline and real names online use the same components.
- **Every update carries the seat's whole `PlayerView`**, not a diff. A view is a few KB; the
  server already computes it with `viewFor`; and a lost or repeated message can never leave a
  client out of step. Diffs are a later optimisation only if measurements ask for it.
- **Moves carry a `clientSeq`.** The server remembers the answer per seat and replies to a
  repeat with the same ack or reject, so the client can resend everything unanswered after
  a reconnect without a move being applied twice.
- **Log entries carry a `seq`.** A client that sees a gap, or reconnects, says hello with the
  last seq it has and receives only what it missed.
- **Untrusted input is parsed first.** Client messages go through zod before anything else;
  the engine then decides legality. A compile-time check fails the build if the action schema
  and the engine's `GameAction` type ever drift apart.
- **No game record online during play.** It contains the seed, which would reveal every
  hand. The client's `recordText()` returns null; the server can offer it after the game.

## Consequences

- The server can be written against `GameClient`-shaped expectations and tested with real
  sockets in process (8b).
- Optimistic UI (showing a discard before the server answers) is not built yet; moves wait
  for the ack, which is milliseconds on a home network. Revisit if it feels slow.
- Reconnect pauses grow from 0.5 s to 8 s with jitter, so a restarted server isn't hit by
  every client at once.
