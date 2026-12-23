# Spicy Rummy — Architecture

*First written December 2026, before the code; milestone 8 (online play) is now built. This file is the source of truth; edit it here, alongside the code.*

Spicy Rummy is built around one pure TypeScript rules engine: a function `apply(state, action) → state` that knows every rule in the [rulebook](rulebook.md) and nothing about screens, networks or bots. Everything else (the React table, the bots, undo, the game log, and the online server) is a client of that engine. Rule IDs (R1–R29, P1–P5) appear in code comments and test names, so every rule can be traced to the code that implements it.

## Goals and constraints

| Requirement | What it forces in the design |
| --- | --- |
| Bots now, online friends later | Humans, bots and remote players all submit the same `Action` objects to the same engine |
| Hidden cards and a hidden wild joker (R8) | The full state never reaches a player; each player gets a **view** built for them |
| Undo a discard (P4) | Moves are kept as an ordered log, not just the latest state |
| Game log with times (P5) | Every log entry carries a timestamp |
| House rules (R7, R8, P3) | One typed `HouseRules` object passed into the engine; no rule reads a global |
| Reproducible bugs | Shuffles use a seeded random number generator, so a seed plus the log replays any game exactly |
| Learning goal | Each layer is small and swappable, so trade-offs can be explained and changed |

Out of scope for now: accounts, matchmaking, spectators, real money, and mobile apps. A phone-sized browser layout is in scope.

## At a glance

```text
 You (React UI) ─┐                         ┌──────────────────────────────┐
 Bots ───────────┼── Action ──►  game      │  engine                      │
 Friends online ─┘               service ──►  apply(state, action)        │
         ▲                       (log,     │  legalActions(state, seat)   │
         └──── PlayerView ◄───── timing) ◄─┤  viewFor(state, seat)        │
                                           └──────────────────────────────┘
```

Every player, human or bot, sends Actions and receives only its own PlayerView. The game service owns the log and timing; the engine owns the rules. A remote friend plugs into the same service, which then runs on the server.

## Rules engine

The engine is a package with no dependencies on React, the DOM or the network. It runs the same way in the browser, in tests, in a bot worker and on a future server.

**State.** One plain, serialisable object holds everything about a game, including hidden cards:

```ts
type GameState = {
  rules: HouseRules;            // fixed at setup
  seed: string;                 // drives every shuffle
  players: PlayerState[];       // hand, seat, score, sawWildJoker, hadFirstTurn
  deal: DealState;              // stock, openPile, wildJoker, finishSlot, turn, phase
  dealIndex: number;            // 0-based; first and last deals are special (R7, R28)
  totals: number[];             // game totals per player (R29)
  status: 'playing' | 'finished';
};
```

Cards are values like `{ id: 57, rank: 7, suit: 'H', deck: 1 }` or `{ id: 104, joker: true }`. The `id` is unique across all decks, so two 7♥ from different decks can be told apart for Londons and doubles (R13, R16).

**Actions.** Every move is a small object:

```ts
type Action =
  | { type: 'requestRedeal'; player: Seat }          // R16
  | { type: 'drop'; player: Seat }                   // R17, house rule
  | { type: 'draw'; player: Seat; from: 'stock' | 'open' }  // R18
  | { type: 'discard'; player: Seat; card: CardId }  // R19
  | { type: 'undoDiscard'; player: Seat }            // P4
  | { type: 'seeWildJoker'; player: Seat }           // R8
  | { type: 'declare'; player: Seat; finish: CardId; groups: CardId[][] } // R21
  | { type: 'showHand'; player: Seat; groups: CardId[][] }  // R24
  | { type: 'nextDeal' };
```

**The reducer.** Two pure functions do all the work:

- `legalActions(state, seat)` lists what a player may do now. The UI uses it to enable buttons; bots pick from it; a server uses it to reject cheating.
- `apply(state, action)` returns a new state, or an error naming the rule that blocks the move (for example `R19: can't discard the card just taken from the open pile`).

A deal moves through phases: `dealing → turn(draw) → turn(discard) → … → showing → scored`. Each phase allows only certain actions, so the deal is a small state machine; that makes illegal moves impossible to express rather than checked in many places.

**Meld logic** lives in its own module: `classifyGroup(cards, ctx)` returns pure sequence, impure sequence, set, London or invalid, and `checkDeclaration(groups, ctx)` applies R22. The context says which rank is wild and whether the player has seen it, so the same function serves P1 labels, P2, bots and scoring.

**Randomness.** A seeded generator (for example a small PCG or mulberry32 implementation) shuffles from `seed + dealIndex`. The engine never calls `Math.random()`, so tests can set up exact hands and any game can be replayed.

## Hidden information

No player, human or bot, ever receives the full `GameState`. A projection function builds what one seat may know:

```ts
function viewFor(state: GameState, seat: Seat): PlayerView
```

| Data | Owner sees | Others see |
| --- | --- | --- |
| Hand | Every card | Card count only |
| Stock | Count only | Count only |
| Open pile | Top card (and pile history, as at a real table) | Same |
| Wild joker (R8) | Rank, once they have looked | Face down, plus who has looked |
| Wild joker in the first and last deals | Absent (R7) | Absent |
| Requester's hand on a redeal (R16) | Every card | Every card |
| Hands after a declaration (R24) | Every card | Every card |

**Knowledge is part of the state.** `sawWildJoker` is stored per player. Every meld check takes a context built from the viewer's knowledge, so a player who hasn't looked gets plain-card labels and hints (P1–P3), and the UI can't leak the joker even by accident. Scoring uses each loser's own knowledge too (R14, R25).

**Why this matters for online play.** With bots in the same browser, cheating is impossible to stop anyway; the point is discipline. If the UI and bots only ever consume `PlayerView`, then moving the engine to a server later changes where `viewFor` runs, not what the clients do. Bots get the same view as humans, so a bot can never play with knowledge a human wouldn't have.

**Undo and hidden cards.** Only a discard is undoable (P4), and only before the next player acts. A draw is never undone because the drawn stock card has been seen; this rule exists precisely to keep information from leaking backwards.

## Action log

The source of truth is the setup plus an append-only list of entries; the current state is derived by replaying them. This is event sourcing at the scale of one game.

```ts
type LogEntry = { seq: number; at: number; action: Action };  // at = ms since epoch
type GameRecord = { setup: GameSetup; seed: string; log: LogEntry[] };

const state = record.log.reduce((s, e) => apply(s, e.action), initialState(record.setup, record.seed));
```

What the log gives for free:

- **Undo (P4).** `undoDiscard` is appended as its own entry, a compensating action, rather than deleting the old one. The log stays append-only, which keeps the history honest and makes online sync simpler: clients never have to reconcile a rewritten past.
- **Game log and timer (P5).** Each entry's `at` gives turn times, deal durations and game duration. Time is stamped by the game service when an action is accepted, never read inside the reducer, so the engine stays pure and replays are exact.
- **Replay and bug reports.** A saved `GameRecord` (a few kilobytes of JSON) reproduces a game step by step. A "copy game record" button turns any odd moment into a test case; it copies the record as a short compressed code (`SR1-…`), and loading also accepts plain JSON.
- **Save and resume.** The record goes to `localStorage` (IndexedDB if it grows) after every action; a reload rebuilds the state.

**Cost.** Replaying from the start each time is fine for one game (a 7-deal game is under a thousand actions). The engine keeps the latest state in memory and stores a snapshot at the start of each deal, so a rebuild never replays more than one deal. That is the usual snapshot-plus-log trade-off, and it's worth being able to explain.

## Bots

A bot is a function from what it can see to one legal action:

```ts
interface Bot {
  id: string;                       // 'easy', 'medium', 'hard'
  choose(view: PlayerView, legal: Action[], rng: Rng): Action | Promise<Action>;
}
```

The bot never touches `GameState`, so it can't cheat, and the engine treats its action exactly like a human's. A **seat controller** decides who acts for each seat: the local human, a bot, or a remote player. Swapping a bot for a friend is a change of controller, not of rules.

| Level | Plays like | Approach |
| --- | --- | --- |
| Easy | A newcomer | Keeps pairs and near-sequences, discards the highest unconnected card, never looks at the wild joker |
| Medium | A regular | Scores each card by how many melds it can join; takes open-pile cards that complete or extend groups; looks at the wild joker as soon as it can |
| Hard | A careful player | Also tracks discards to estimate what opponents collect, avoids feeding them, and weighs R28 (holding off on the wild joker for a doubled win) |

**Running bots.** Easy and medium are fast enough on the main thread. Hard moves into a Web Worker if it needs search, which keeps the table responsive and is a good concurrency topic to explain. The game service adds the 3-second pause before a bot acts after a human discard, leaving room for undo (P4); bots themselves don't know about time.

**Hints reuse the bot brain.** P3 asks "is the open-pile card useful?" and "is this discard risky?" The medium bot's card-scoring function already answers both, so hints are a thin layer over it.

## UI

React renders a `PlayerView` and sends `Action`s; it holds no rules of its own.

**Two kinds of state, kept apart.**

| State | Lives in | Examples |
| --- | --- | --- |
| Game state | The game service (engine + log) | Hands, piles, turn, scores |
| UI state | React, per player | How cards are grouped in your hand, selected card, open panels, animation |

The grouping of your hand (P1) is UI state: rearranging cards isn't a move, so it never enters the log. The groups are sent only with `declare` or `showHand`, where the engine re-checks them.

**Connecting React to the game.** A small `GameService` exposes `subscribe`, `getView(seat)` and `dispatch(action)`. Components read it through React's `useSyncExternalStore`, with selectors so a card only re-renders when its own data changes. No Redux or similar library is needed; the engine already is the reducer. The same interface (`GameClient`) also wraps the WebSocket connection: `RemoteGameService`.

**Component outline.**

- `App` → `SetupScreen` (players, deals, house rules) or `GameScreen`
- `GameScreen` → `Table` (opponents' seats with card counts and the seen-joker marker, stock, open pile, wild joker, finish slot), `Hand` (groups with live labels, P1), `ActionBar` (draw, discard, see joker, redeal, declare with the P2 indicator), `ScoreBoard`, `GameLog` (P5)
- `DealResult` overlay after each deal: every hand, its melds, and the points with multipliers shown (R26–R28)

**Libraries.** [dnd-kit](https://dndkit.com) for dragging cards between groups (it supports keyboard and touch), [Motion](https://motion.dev) for card movement, and plain CSS with custom properties for theming. Cards are SVG, so they stay sharp at any size.

**Accessibility.** Every action is reachable by keyboard, cards have readable names ("7 of hearts"), and an ARIA live region announces opponents' moves ("Bot 2 drew from the stock and discarded the K♠"). That is the same text as the game log.

## Online play

```text
browser (seat 0)                      server: Room (single writer)              other browsers
  act {discard, clientSeq: 7} ───────►  engine.apply → append to <CODE>.log
                                        update {seq 118, entry, own view} ────► each seat
  ◄──────────── ack {clientSeq 7, seq 118}
  ✕ Wi-Fi drops before the ack
  reconnect: hello {token, lastSeq 117} ►
  ◄──────────── welcome {view, log after 117}
  resend act {clientSeq: 7} ──────────►  already answered: same ack, not applied twice
```

Online play moves the game service and engine onto a small Node server; the browser keeps the same UI and swaps its local `GameService` for one that talks over a WebSocket.

- **Authoritative server.** Only the server holds `GameState` and calls `apply`. Browsers send Actions and receive views, so a modified client can't peek at hands or the wild joker (R8).
- **Same code both sides.** The engine package runs on the server unchanged. The browser can still run `legalActions` on its own view to enable buttons instantly.
- **Optimistic UI, carefully.** Rearranging your hand is instant because it's local UI state. Moves that reveal new cards (a stock draw) must wait for the server; a discard can be shown immediately and rolled back if the server rejects it.
- **Reconnection.** Log entries carry a sequence number. A returning client says which entry it saw last and gets a fresh view, so dropped connections cost nothing.
- **One tab per seat.** A newer connection for a seat (another tab, or the same player on another device) replaces the old one, and the server closes the old socket with code 4000 (`CLOSE_REPLACED`). The old client must not reconnect by itself: it would replace the new one, which would reconnect too, and the two tabs would take the seat from each other forever (they did, until this was fixed). It shows "open in another tab" with **Play here instead**. The same lesson came from the Ludo and Star Hop online play.
- **Heartbeat.** The server pings every socket every 30 s at the WebSocket level, which clears dead sockets on the server but is invisible to page code: a browser answers those pings itself. So the client also sends its own `ping` every 5 s and the server answers `pong`. Hearing nothing at all for 15 s means the link is dead even if the browser still calls the socket open (a phone that slept, a network that changed), and the client drops it and reconnects at once. It counts silence, not turn length, so a long wait for other players never matters. Silence only counts once the server has answered a ping on that connection, so a newer page against an older server never loops.
- **Silent players on Cloudflare.** A phone that freezes or loses the app often never closes its socket, so waiting for a close event can mean waiting forever. The Durable Object can't ping by itself while it sleeps, so its alarm checks when each socket last pinged, and after 70 s of silence counts the player as away and closes the socket (code 4002; a page that wakes up reconnects). 70 s, not 15, because browsers slow a long-hidden tab to one timer a minute. The alarm doesn't rebuild the room unless someone has gone. Until 1.10.1 there was no such check, and a disconnect that woke a sleeping room was lost too, because the rebuilt room didn't know the player had been there.
- **Removing a player.** `remove` (host only) turns the seat into a bot's and keeps the token's hash in `RoomMeta.removed`, so that device is told why it can't come back, even after a restart. During a game the seat keeps the player's name, so scores and the log still make sense. The refusal is the old `bad-token` code with a `removed` flag: pages from before 1.11.0 don't know a new code and would reconnect forever.
- **Seat numbers move.** Shrinking the lobby can move a person to another seat. Whoever holds the socket (the Node server, or the Durable Object's attachment) is told through `Connection.moved`, or it would keep sending that person's moves in for their old seat.
- **Waking up.** When the page becomes visible or the network comes back, a client partway through a retry pause (up to 8 s) retries at once. A client that thinks it is connected sends a ping, and reconnects if nothing comes back within 3 s.
- **Bots on the server.** In a mixed game, bots run where the state lives, using the same `Bot` interface.

Likely stack: Node with the `ws` library or PartyKit/Cloudflare Durable Objects (one object per game room fits this model well). That choice is deferred to milestone 8.

## Milestone 8 plan: playing with friends online

The goal is a private table for friends: one person creates a room, shares a link, friends join by name, empty seats can be bots, and anyone who drops off the connection comes back to exactly where they were. There are still no time limits, so the design never has to cut a slow player off.

**What already makes this easy.** The engine is pure and deterministic, `viewFor` already decides what each seat may see, the game is an action log that replays exactly (ADR 0003), bots only take a `PlayerView`, and the UI only talks to `GameService` through `subscribe`, `getView` and `dispatch`. Online play swaps where that service runs, not how the game works.

### Stack (recommendation)

| Option | Fits because | Costs |
| --- | --- | --- |
| **Node + `ws`, one process (recommended first)** | Everything is visible and testable locally; rooms are plain objects in a `Map`; easy to explain in an interview | Scaling past one process needs sticky routing by room id |
| Cloudflare Durable Objects (or PartyKit) | One object per room is exactly our model: a single writer with its own storage, placed near players | Platform-specific APIs; harder to run and debug locally |

Start with Node + `ws` behind a small `RoomHost` interface, so moving a room into a Durable Object later changes the host, not the room logic.

### Rooms and identity

- **No accounts.** The host creates a room and gets a short code (`/r/K7QX`). Players join with a display name.
- **Seat tokens.** Joining gives a random secret token for that seat, kept in `localStorage`. The token, not the name, proves who you are on reconnect. Without it you can only watch.
- **Lobby, then game.** In the lobby the host picks players, deals and house rules, and fills empty seats with bots. Starting locks the setup; the seed is made on the server and never leaves it.
- **Leaving.** With no time limits nobody is removed automatically. The host can hand a disconnected player's seat to a bot, and that player can take it back on return. While the host is away, any player can do it (for the host's seat too); otherwise a host who left on their turn would stop the game for good. **Leave room** sends `leave` first, so the others see "left the game" rather than "lost connection".

### Protocol

JSON messages over one WebSocket, checked with schemas on both ends (a new `packages/protocol`).

| Direction | Message | Purpose |
| --- | --- | --- |
| client → server | `hello { room, token?, lastSeq }` | Join or rejoin; `lastSeq` is the last log entry seen |
| server → client | `welcome { seat, view, log since lastSeq }` | Full state for this seat |
| client → server | `act { action, clientSeq }` | A move; `clientSeq` makes retries safe |
| server → all | `update { seq, entry, view }` | One accepted move, with each seat's own view |
| server → one | `reject { clientSeq, error }` | The engine refused the move (rule id + message) |
| server → all | `presence { seats }` | Who is connected, who is a bot |

Each update carries the whole `PlayerView` (a few KB) rather than a diff: simpler, and a lost message can't leave a client out of step. Diffs are an optimisation for later if it ever matters.

### Consistency and failure

- **One writer per room.** All actions for a room go through one queue in one place, so there are no races between players.
- **Idempotent moves.** A resend with the same `clientSeq` gets the same answer instead of applying twice.
- **Optimistic only where safe.** Grouping is local; a discard shows at once and is rolled back on `reject`; a stock draw waits for the server because only it knows the card.
- **Undo (P4) online.** A discard can be undone until the next player acts. The server already enforces this, so a late undo is just a `reject`.
- **Server restart.** Each room appends accepted actions to a log on disk (a JSON-lines file, later SQLite). On start, rooms are rebuilt by replaying their logs.
- **Fairness.** The seed and other hands never reach a browser; the full game record is offered only after the game ends.

### Steps

1. **8a Protocol and client (done; ADR 0004).** `packages/protocol` (message types and schemas). Extract a `GameClient` interface from today's `GameService`, and add `RemoteGameService`, which implements it over a socket, so the UI doesn't change.
2. **8b Server (done).** `apps/server`: rooms, lobby, seat tokens, one queue per room, bots on the server, logs on disk, replay on start. Tests drive real sockets in process.
3. **8c Lobby UI (done).** Create a room, share the link, join by name, host settings, presence dots, reconnecting banner, hand a seat to a bot.
4. **8d Hardening.** Done. Reconnect test that drops the socket mid-turn and resends the unanswered move (applied exactly once). Token-bucket rate limits: 10 messages a second per socket (bursts of 40), 1 new room a minute per device (bursts of 5), at most 1000 rooms. Rooms nobody is in are removed after a day, or a week for a game left halfway. Rejoining the lobby under the same name takes back your empty seat instead of a second one. Load test, 100 rooms × 3 deals with hard server bots on one process: p99 move round trip 62 ms, event loop blocked p99 24 ms, 270 MB. Bots think on the main thread, so the solver is what sets these numbers; moving bots to a worker is the next step if tables grow. Internet hosting: first on Fly.io (one machine in Singapore, rooms on a volume), then from December 2026 on Cloudflare: a Worker and one Durable Object per room, on the free plan (ADR 0006). The README's "Hosting online" section has the setup, limits and costs.

### Decisions (agreed 2026-12-10)

- **Home network first.** The server runs on your machine and friends on the same Wi-Fi join by its local address. Hosting on the internet waits for 8d.
- **Node + `ws`** is the first stack, behind a `RoomHost` interface so Durable Objects stays possible.
- **Seated players only.** No spectators: everyone in a room holds a seat, or a bot does.

## Testing, repo layout and tooling

**Tests follow the rule IDs.** Every rule has at least one test named after it, so a failing test points straight at the rulebook:

```ts
describe('R19 discard', () => {
  it("rejects discarding the card just taken from the open pile", () => { /* … */ });
});
```

| Layer | Tool | What it checks |
| --- | --- | --- |
| Rules | Vitest | Each rule, using hands written as short strings such as "3H 4H 5H / 9C JK 9S" |
| Invariants | fast-check (property tests) | Over thousands of random games: card count is always conserved, no card is in two places, hands are always 13 between turns, replaying a log gives the same state |
| Bots | Vitest | Bot-vs-bot games always finish, and bots only ever choose legal actions |
| UI | Testing Library | Grouping labels, declare button state, hidden joker never shown before R8 |
| End to end | Playwright | A full game against bots in a real browser |

**Repo layout** (npm workspaces with TypeScript project references, so the engine can't import React by accident):

```text
spicy-rummy/
  packages/
    engine/      rules, state, actions, views, scoring, seeded RNG (no dependencies)
    bots/        hand solver, outs, bot strategies (depends on engine)
    protocol/    wire schemas, log text, the GameClient interface (depends on engine)
  apps/
    web/         Vite + React app (depends on engine, bots, protocol)
    server/      authoritative Node + ws game server (depends on engine, bots, protocol)
  docs/          rulebook, architecture, walkthrough and decision records
```

**Tooling.** TypeScript 7 in strict mode, Vite 8, React 19, Vitest, fast-check, oxlint, and GitHub Actions running type checks and tests on every push. Short decision records in `docs/decisions/` capture each trade-off (why event sourcing, why no Redux), which double as interview stories.

## Milestones

Each milestone ends with something playable or testable, and each teaches a set of topics that come up in principal frontend interviews.

| # | Milestone | Done when | Interview topics |
| --- | --- | --- | --- |
| 1 | Repo and engine core | Deal, draw, discard, stock reshuffle (R1–R20) pass their tests; a bot-free game can run in a test | Monorepo boundaries, pure functions, state machines, seeded randomness |
| 2 | Melds and declaring | `classifyGroup`, R21–R24, wild-joker knowledge (R8, R14) | Domain modelling, property-based testing |
| 3 | Scoring and the Deals format | R25–R29, multipliers, redeal and void deals | Correctness of derived data, test fixtures |
| 4 | Table UI | Play a full deal against a placeholder bot; P1 labels and the P2 indicator | External stores and `useSyncExternalStore`, render performance, drag and drop, accessibility |
| 5 | Bots | Easy and medium bots; bot-vs-bot soak test | Strategy pattern, Web Workers, simulation |
| 6 | Log, undo, hints, save | P3–P5; reload resumes a game; copy a game record | Event sourcing, snapshots, persistence |
| 7 | Polish | Animations, phone layout, settings screen, end-to-end tests | Motion, responsive design, testing pyramid |
| 8 | Online play | Two browsers play through a server | Authoritative servers, WebSockets, reconnection, optimistic UI, hidden-information security |

Milestone 1 starts now: the repo skeleton, the engine package and the first rule tests.
