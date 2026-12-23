# Spicy Rummy: code walkthrough

*Written December 2026. This file is the source of truth; edit it here, alongside the code.*

## How to read this

This walkthrough follows one move, **you discard a card**, from the click to every player's screen, offline and online. Each stop names the files to open; read them side by side with this page. The rules it cites (R19, P4) are in the [rulebook](rulebook.md), and the design decisions behind them are in the [architecture doc](architecture.md).

| Package | What it owns | Depends on |
| --- | --- | --- |
| `packages/engine` | The rules: cards, deals, turns, melds, scoring, per-player views. Pure TypeScript, no React, no DOM, no clock. | nothing |
| `packages/bots` | The exact hand solver, outs counting, easy, medium and hard bots, a tournament runner. | engine |
| `packages/protocol` | What browser and server say to each other: zod message schemas, log text, the `GameClient` interface. | engine |
| `apps/web` | Vite + React. Offline `GameService`, online `RemoteGameService`, the table, lobby and rules. | engine, bots, protocol |
| `apps/server` | Node + `ws`. Rooms, seat tokens, server-side bots, logs on disk. | engine, bots, protocol |

Dependencies only point down the table: the engine knows nothing about anything above it. That one rule is what lets the same engine run in the browser, on the server, in bots and in tests.

To watch the move happen while you read: `npm run dev` for an offline game, or `npm run build && npm run server` and open two browsers for an online one. `npm test` runs all 285 tests in about 20 seconds.

## The big idea: a move is data, a game is its log

Every design choice in this codebase follows from three rules. Learn these and the rest of the code reads as consequences.

1. **A move is a plain object.** Clicking Discard doesn't call `discardCard()`; it builds `{ type: 'discard', player: 0, card: 41 }`, a `GameAction`. The same object is what a bot returns, what goes over the WebSocket, and what is written to disk.
2. **The engine is a pure function.** `applyGameAction(state, action)` returns a new state or an error, and changes nothing. Randomness comes from a seed, never `Math.random()`, so the same seed and the same actions always produce the same game.
3. **Nobody outside the engine sees the whole state.** `viewFor(state, seat)` cuts out what that seat may see. The UI, the bots and the network only ever handle a `PlayerView`.

Together these make the game **event-sourced**: the seed plus the list of actions *is* the game. Saving, resuming, copying a game record, catching up after a reconnect and restarting the server are all the same operation: replay the log through the engine. Undo needs no special state either; it's just another action (`undoDiscard`) the rules allow for a short window (P4).

The price is that every piece of state must be derivable from actions. For example, the time of a move isn't part of the action; whoever applies it (the browser offline, the room online) stamps it on the log entry, because the engine may not read the clock.

```text
            UI                     who holds the state                    rules
 click Discard ─► GameClient ─► offline: GameService (in the browser) ─► applyGameAction
                  .dispatch     online:  RemoteGameService ─► WebSocket      (engine)
                                         ─► Room on the server ─────────►       │
 screen ◄──── subscribe ◄──── PlayerView ◄─────────── viewFor(state, seat) ◄────┘
```

Only the middle column changes between offline and online: who holds the state and where it runs. The engine and the views are the same code in both.

## Stop 1: the click

**Open:** `apps/web/src/ui/GameScreen.tsx`, `apps/web/src/game/useGame.ts`, `packages/protocol/src/client.ts`.

The screen never holds the game. It reads two things from a `GameClient` and sends actions back:

```ts
const view = usePlayerView(service);  // useSyncExternalStore(client.subscribe, client.getView)
const log = useGameLog(service);
```

`useSyncExternalStore` is React's hook for state that lives outside React. It has one demand: `getView()` must return the *same object* until something changes, or React re-renders forever. Both clients cache the view per change for exactly this reason.

When you tap a card, it goes into `selected`, which is local React state: selection, groups and drag order are *your* arrangement, not game state, so they never reach the engine. When you press Discard:

1. `canDiscard` was computed from `view.legal`, the list of moves the engine says you may make now. The button is only enabled when the selected card's discard is in that list. The UI doesn't know the rules; it asks.
2. `discardWarning(view, layout, card)` in `handLayout.ts` may ask for confirmation before a sure mistake: throwing a known joker, or breaking a pure sequence or London (P3). It's a player aid: it reads the view and never changes what is legal.
3. `send({ type: 'discard', player: view.seat, card })` calls `service.dispatch(action)` and awaits it. Offline the answer is immediate; online it's a promise that resolves when the server answers. The screen can't tell which, because both implement `GameClient`.
4. If the result is an error, the screen shows its message and its rule ID, and the rule ID opens the rules dialog at that rule.

The new view then arrives through `subscribe`, not through the return value. That's deliberate: a bot's move, another player's move and your own all reach the screen the same way. Side effects follow the log rather than your click: `CardFlights` animates the card that moved and `useSounds` plays the discard sound for whichever entries are new, so they work for every player's moves, offline and online.

**Why groups are keyed to the deal.** A card's ID is its position in the shoe, and every deal reuses the shoe. Groups stored as card IDs and kept across deals regrouped whichever IDs came back, which was a real bug. Groups now carry the deal they belong to (`dealKey`).

## Stop 2: the engine

**Open:** `packages/engine/src/game.ts`, `turn.ts`, `deal.ts`, `rng.ts`.

The action passes through two layers. `applyGameAction` in `game.ts` handles the game around the deal: is the game over, is a deal in progress, and when a deal ends, score it. Everything inside a deal goes to `applyDealAction` in `turn.ts`, a `switch` on `action.type`. Discard lands here:

```ts
function discard(deal, seat, cardId): Result<DealState> {
  if (deal.turn !== seat) return fail('R6', `It's seat ${deal.turn}'s turn`);
  if (deal.phase !== 'discard') return fail('R18', 'Draw a card before discarding');
  if (cardId === deal.takenFromOpen) return fail('R19', "You can't discard the card you just took from the open pile");
  // ...find the card, then return a NEW deal:
  return ok({ ...deal, hands, openPile, discards, turn: nextActiveSeat(deal, seat),
              phase: 'draw', takenFromOpen: null, undoable: { seat, card: cardId, ... } });
}
```

Four things to notice:

- **Errors are values, not exceptions.** `Result<T>` is `{ ok: true, value }` or `{ ok: false, error: { rule, message } }`. An illegal move is normal (a stale click, a cheating client), so it isn't exceptional. TypeScript forces every caller to check `ok` before touching `value`.
- **Every error names its rule.** `'R19'` is the rulebook's ID. Tests are named by rule too (`describe('R19 discard', …)`), so a failing test, an error on screen and a paragraph in the rulebook all point at each other.
- **Nothing is mutated.** `{ ...deal, hands: … }` builds a new object; the old state is still valid. That's what makes undo, replay and "compare before and after" (the log text, `describeAction(before, action, after)`) cheap and safe. All state types are `readonly` so the compiler enforces it.
- **Undo is state, not history.** The discard records `undoable: { seat, card }`. `undoDiscard` is legal while that field is set, and the next player's action clears it (P4). No stack of past states is kept.

**Seeded randomness.** `rng.ts` is a small seeded generator (a string hash into mulberry32). Each deal is shuffled from `${seed}/deal:${dealIndex}/attempt:${attempt}`, so deal 3 is the same whatever happened in deals 1 and 2, and a void deal's replay (attempt 1) gets a fresh shuffle. The seed is secret: whoever has it can rebuild every hand. Online it never leaves the server.

**Card IDs.** The shoe is built in a fixed order and each card's ID is its position in it (0 to 53 with one deck, 0 to 161 with three). Two 7♥s from different decks are different cards with different IDs. IDs are stable within a deal and reused across deals.

## Stop 3: hidden information

**Open:** `packages/engine/src/view.ts`.

After the engine returns the new state, nobody gets the state itself. `viewFor(state, seat)` builds what that one seat may see, and only that goes to the screen, a bot or the wire. Rummy is a game of hidden information, so this function is the security boundary of the whole system.

| In the state | In the view |
| --- | --- |
| Every player's hand | Your hand; for others, only `cardCount`, unless the rules reveal it (after a declaration, R24, or a redeal request, R16) |
| The stock, in order | `stockCount` only |
| The wild joker card | `{ state: 'hidden' }` until you've looked at it (R8) |
| `takenFromOpen` | Only for the player whose turn it is |
| The finish card after a declaration | Only once hands are being shown |
| The seed | Never |

The subtle cases are the interesting ones:

- **The wild joker leaks through more than the card.** Before you look, the view also withholds the wild rank from `meldContext`, the object that meld labels and hints use. Otherwise a hint like "this group is an impure sequence" would give the joker away. Every player aid treats wild-joker cards as plain cards until you've looked.
- **Card IDs are not opaque.** An ID is the card's position in the *unshuffled* shoe, so ID 41 is always the same rank and suit. Sending another player's card IDs would reveal their hand as surely as sending the cards. Moves that name cards (discard, declare, show) only name cards that are public at that moment.
- **`legal` is per seat.** The view carries the moves *this* player can make right now. That's how the UI enables buttons without knowing the rules, and how bots choose moves without being able to cheat.

**Why it was built this way from day one.** Offline, everything runs in your browser, so a determined player could read the state anyway. The point was discipline: if the UI and bots only ever consume a `PlayerView`, then moving the engine to a server changes *where* `viewFor` runs, not what any client does. That's exactly what milestone 8 turned out to be.

## Stop 4a: offline, the GameService

**Open:** `apps/web/src/game/GameService.ts`, `storage.ts`, `record.ts`, `App.tsx`.

Offline, `service.dispatch(action)` runs entirely in the browser, in five steps:

```ts
dispatch(action) {
  const result = applyGameAction(this.#game, action);   // 1. ask the engine
  if (!result.ok) return result;                         //    illegal: nothing changes
  this.#game = result.value;                             // 2. keep the new state
  this.#log = [...this.#log, { seq, at: now(), action, text: describeAction(before, action, after, nameOf) }];  // 3. log it
  this.#version += 1;                                    // 4. invalidate cached views, tell React
  for (const listener of this.#listeners) listener();
  this.#scheduleBots();                                  // 5. wake whichever bot is next
}
```

- **Views are cached by version.** `getView()` returns the cached `PlayerView` until `#version` changes, which is what `useSyncExternalStore` needs (Stop 1).
- **Log text is computed once, from before and after.** `describeAction` lives in the protocol package because the server writes the same lines. It needs both states: "Bot 2 picked up the 7♥" can only be written by looking at what was on the pile before.
- **Bots are paced, not instant.** `#scheduleBots` sets a timer for the next bot seat: 700 ms normally, 3 seconds right after you discard. That longer pause *is* the undo window (P4) as you experience it; the engine allows `undoDiscard` until the next player acts, and the bot simply waits before acting. Each timer re-checks `#nextBotSeat()` when it fires, because the game may have moved on.
- **A bot goes through the same `dispatch`.** It gets `getView(seat)` for its own seat, picks a move, and dispatches it like you do. If a bot ever returns an illegal move, the service logs it and plays the first legal move instead, so a bot bug can't freeze the table.
- **Saving is free.** `App.tsx` subscribes and writes `service.toRecord()` (setup, seed, bot levels, timestamped actions) to `localStorage` after every change. Resuming is `GameService.fromRecord`, which replays every action through the engine, so a tampered save fails on its first illegal move instead of producing an impossible game. "Copy game record" is the same record, compressed into a short code (`SR1-…`, deflate plus URL-safe base64, in `recordCode.ts`) so players copy a few hundred characters instead of a JSON blob; loading takes the code or plain JSON.

Time, timers and the clock are injected (`now`, `schedule`, `cancel`, `botDelayMs`), so tests run a whole game with no real waiting.

## Stop 4b: online, through the server

**Open:** `packages/protocol/src/messages.ts`, `apps/web/src/game/RemoteGameService.ts`, `apps/server/src/server.ts`, `room.ts`, `store.ts`.

Online, the screen calls the same `dispatch`, but the game lives on the server. The discard makes a round trip:

1. **The browser sends it with a number.** `RemoteGameService.dispatch` wraps the action as `{ type: 'act', action, clientSeq: 7 }`, stores it in `#pending` and returns a promise. If the socket is down, the message just waits in `#pending`.
2. **The server distrusts it.** `server.ts` checks the rate limit, then `parseClientMessage` runs the frame through zod schemas. Shape errors are answered with an error message; nothing malformed gets further. A compile-time check (`ACTION_SCHEMA_MATCHES_ENGINE`) fails the build if the schema and the engine's `GameAction` type ever drift apart.
3. **The socket is tied to a seat.** Only after a `hello` with a valid seat token does the connection belong to seat 0, and the room then refuses an `act` whose `action.player` isn't that seat. A client can send any move it likes; it can only move for itself.
4. **The Room is the single writer.** `Room.#act` checks whether this `clientSeq` was already answered (if so, it resends the same answer), then calls `#apply`, the *one* place game state changes, for people and server bots alike. Node runs it to completion before the next message is read, so two players' moves can never interleave halfway: no locks, no races.
5. **It's stored before anyone hears about it.** `#apply` appends the move as one line of JSON to `<CODE>.log` with a synchronous write. Room settings live in `<CODE>.json`, rewritten atomically (write a temp file, then rename).
6. **Everyone gets their own update.** For each connected seat, the room sends `{ type: 'update', entry, view }`, where `view` is `viewFor(state, thatSeat)` and the log text was written for that reader ("You discarded the 7♥" for you, "Asha discarded the 7♥" for others).
7. **The sender gets an ack.** `{ type: 'ack', clientSeq: 7, seq: 118 }` resolves the promise from step 1. A refused move gets `reject` with the rule ID instead, and the screen shows it.

The client checks every update's `seq`. If it jumps (say, from 116 to 118), the client missed one and says `hello` again with the last seq it has; the server replies with just the missing entries. So the client's log is always a gap-free copy of the server's.

**What runs where.** Bots run on the server online (same `#scheduleBots` idea as offline, with the same undo-window pause). The browser has no seed, no state and no other hands, only its seat's views. That's why "Copy game record" is offline only: online, the record would reveal the seed.

## Stop 5: the bots

**Open:** `packages/bots/src/bot.ts`, `solver.ts`, `outs.ts`, `tournament.ts`; `docs/decisions/0002-bots-on-main-thread.md`.

After your discard, the next seat is a bot. Its whole interface is one method:

```ts
interface Bot { readonly id: string; readonly label: string; choose(view: PlayerView): GameAction | null }
```

A bot gets the same `PlayerView` you get and returns the same kind of action you send. It can't cheat because it never has anything to cheat with, and the engine treats its move exactly like yours.

**One skeleton, three strategies.** `makeBot` handles everything that has a right answer: show your best grouping after someone declares, ask for a redeal when allowed, look at the wild joker as soon as possible, and declare whenever the solver finds a win. A `Strategy` decides only the judgment calls: draw from the open pile or the stock, which card to throw, and whether to drop.

| Bot | Takes from the open pile | Throws |
| --- | --- | --- |
| Easy | Only jokers | A random card that isn't in a meld |
| Medium | Cards that join a meld | Its least connected, highest-value spare card |
| Hard | Strictly better cards only | The card whose loss leaves the most outs, weighing melds, pure sequences and what the next player might want |

**The solver** (`solver.ts`) is exact, not heuristic. It enumerates every valid meld in the hand as a bitmask, pruning a subset as soon as its natural cards can't share a suit or rank, then searches disjoint combinations with branch-and-bound: a branch stops when melding every remaining card couldn't beat the best found. The same three functions power the bots, Auto-arrange, the "you could save N points" check and the declaration check (P2).

**Outs** (`outs.ts`) count, for each loose card, the unseen cards that would put it into a meld, counting only what this player can see (their hand, the open pile, known pickups). The hard bot uses them to choose its discard. The P3 discard hint used to show them too, but outs alone often pointed the wrong way, so the hint now only catches sure mistakes.

**Measuring, not guessing.** `tournament.ts` plays seeded bot-vs-bot games with seats rotating, so a weight change can be judged by results (`npm run tournament -w @spicy-rummy/bots -- 60`). Bots run on the main thread offline and on the server's single thread online (ADR 0002). Milestone 5 measured the hard bot at p99 5 ms per move, under one 16 ms frame, so a Web Worker wasn't worth its cost. The 8d load test is where that assumption is under most pressure (Stop 6).

## Stop 6: when things go wrong

**Open:** `RemoteGameService.ts` (`#open`, `onclose`, the `welcome` case), `room.ts` (`hello`, `#act`, the constructor), `rooms.ts` (`sweep`), `limits.ts`, `server.ts`.

The hardest case is the one tested in `server.test.ts`: you press Discard, and the Wi-Fi dies before the answer arrives. Did the discard happen? The client can't know, so the design makes the question unnecessary.

| What fails | What happens | The mechanism |
| --- | --- | --- |
| The socket drops | The client retries after 0.5 s, doubling to 8 s, with ±25% jitter so a whole table doesn't reconnect at the same instant | `onclose` in `RemoteGameService` |
| A move was sent but never answered | After reconnecting, the client resends everything in `#pending` with the same `clientSeq`. The server either applies it (it never arrived) or replays its stored answer (it did). Either way it happens exactly once | idempotency by `clientSeq` in `Room.#act` |
| Updates were missed | `hello` carries `lastSeq`; `welcome` returns only the log entries after it, plus the current view | `Room.hello` |
| The page was reloaded | The seat token in `localStorage` says hello as the same seat; `welcome.lastClientSeq` tells the new page where its numbering continues | `savedToken`, `lastClientSeq` |
| The server restarts | Each room is rebuilt by replaying its move log through the engine. The answer memory is rebuilt too, so a resend from before the restart is still recognised | `Room` constructor, `#restoring` |
| The server crashes mid-write | A half-written last line in the log is ignored on load. The meta file is written to a temp file and renamed, so it's never half-written | `FileRoomStore` |
| A laptop sleeps without closing the socket | The server pings every 30 s and drops a socket that misses a pong | heartbeat in `server.ts` |
| A player leaves for good | The host (or, while the host is away, any player) can hand their seat to a bot; it is theirs again when they come back, or when the host takes it back | `leave`, `handToBot`, `hello` |
| A client floods the server | 10 messages a second per socket (bursts of 40), then dropped; 50 drops in a row closes the socket. 1 new room a minute per IP (bursts of 5), at most 1000 rooms | token buckets in `limits.ts` |
| Rooms pile up | Rooms nobody is in are removed after a day, or a week for a game left halfway; swept at start-up and hourly | `RoomRegistry.sweep` |

The pattern to take away: **at-least-once delivery plus idempotent handling gives exactly-once effects.** The client may send a move twice; the server guarantees it counts once. The same idea runs payment APIs (idempotency keys) and message queues.

**How far one process goes.** The 8d load test (`npm run loadtest -w @spicy-rummy/server`) runs 100 rooms of 3 deals at once, with hard bots on the server, over real sockets with moves written to disk. All 100 games finished in 16.8 s; 99% of moves were acknowledged within 62 ms; the event loop was blocked at most 35 ms; memory peaked at 270 MB. The bots' solver is what sets those numbers, because it runs on the same thread that answers players. Moving bots to a worker thread is the fix if that ever matters.

## How it is tested

The 285 tests follow the architecture: most of the weight sits on the pure engine, where tests are fast and exact, and each layer above is tested through its own seam.

| Package | Tests | How |
| --- | --- | --- |
| `packages/engine` | 145 | Plain function calls on rigged states: a hand written as `'3H 4H 5H 6H 9C JK …'`, a deal forced into a phase. Named by rule ID. |
| `apps/web` | 73 | `GameService` with fake timers; `RemoteGameService` against a fake socket (`SocketLike`); hint and layout logic as plain functions; a few screens rendered with Testing Library. |
| `apps/server` | 29 | `Room` driven directly with fake connections and a fake clock; `server.test.ts` over real sockets: whole games, a mid-turn drop with a resend, a restart from disk, rate limits, bad input. |
| `packages/bots` | 28 | Solver results on known hands, outs counts, each bot playing legal moves to the end of a game. |
| `packages/protocol` | 10 | Schemas accept every engine action and reject malformed ones. |

Three habits do most of the work:

- **Inject what's impure.** The clock, timers, randomness, the socket and storage are all passed in (`now`, `schedule`, `connect`, `store`). Tests swap them for fakes, so a full game runs in milliseconds with no waiting and no flakiness.
- **Let a bot be the player.** Integration tests don't script moves; they let `mediumBot.choose(view)` pick each move from the view the client actually received, over the real protocol. That plays thousands of varied, legal moves per run.
- **Write the failing test first for bugs.** The stray-groups bug got a test that failed on the old code before the fix (it groups all 13 cards and checks that IDs recur across deals). A test that passes without the fix proves nothing.

What isn't automated yet: browser checks. Drag-and-drop, animations, layout at phone width and the two-browser online flow were checked with throwaway Playwright scripts during development, but none live in the repo. Adding a small Playwright suite for the lobby and one online game would be a good next step.

## Interview angles

A principal-level answer names the choice, what it cost, and when you'd change it. Each row is a question this codebase lets you answer from experience.

| Question | What this code did | The trade-off to say out loud |
| --- | --- | --- |
| How do you manage complex client state? | Game state lives outside React in a client object; React subscribes with `useSyncExternalStore`. UI-only state (selection, groups) stays in components. | No Redux: one store per game is enough, and the engine already is the reducer. A larger app with many shared slices might want a library for devtools and conventions. |
| Optimistic updates or wait for the server? | Waits for the ack. The view only changes when the server's update arrives. | On a home network the round trip is a few ms, so correctness wins. Over the internet I'd predict locally with the same engine and roll back on reject, since the engine runs in both places. |
| How do you keep clients in sync? | Server is the single writer; every update has a sequence number; a gap triggers a catch-up from `lastSeq`. | Sending the full view each time is simple and self-healing but costs bandwidth. Diffs or patches only pay off at much larger state sizes. |
| How do you handle unreliable networks? | `clientSeq` idempotency, resend on reconnect, backoff with jitter, heartbeat. | At-least-once plus idempotency gives exactly-once effects. The server keeps the last 64 answers per seat; a client that resends something older gets told it was already handled. |
| How do you protect hidden information? | `viewFor` is the only way state leaves the engine; the seed never leaves the server. | Being strict offline seemed pointless at the time, since you can't hide state from its own browser. It made the move online nearly free. |
| Why event sourcing? | The seed plus the action log is the game: saves, records, reconnects and restarts all replay it. | Replay time grows with the log. A 3-deal game is about 130 moves (measured in the load test), so it's milliseconds; a long-lived system would add snapshots every N events. |
| WebSockets, SSE or polling? | WebSockets, one per player, with the `ws` library. | Moves go both ways at low latency, so SSE plus POST would work but means two channels. Polling wastes requests and adds delay. |
| How do you scale it? | One Node process measured at 100 simultaneous rooms with hard bots, p99 ack 62 ms. | Rooms don't share state, so you shard by room code and route each socket to its room's process. Bots move to worker threads first, since they are what blocks the loop. |
| How do you type the wire? | zod schemas for untrusted input; a compile-time check that schema and engine types match; `PROTOCOL_VERSION` in hello. | Runtime validation is non-negotiable for client input. Server-to-client messages are only lightly checked, since the server is ours. |
| How do you test real-time code? | Inject clock, timers, sockets and storage; drive integration tests with bots over real sockets. | Fakes make tests fast and deterministic but can drift from reality, so a few tests use real sockets and a real disk. |
| How do you draw module boundaries? | Workspace packages with one-way dependencies; the engine has no dependencies at all. | More packages mean more build config. Here the boundary paid for itself the day the engine moved to the server unchanged. |

Four decisions that went the other way and why, worth telling as stories: bots stayed on the main thread (measured p99 5 ms, ADR 0002); discard hints stopped blocking and started informing (the game can't know your plan); classic declarations, drops and the 80-point cap went from settings to fixed rules (fewer options and one code path; the meld check still lives in `checkDeclaration`, which decides whether a declaration was wrong); and saved games are never migrated: when a rule changes, older saves may stop replaying, a deliberate trade for an engine with no compatibility code.

## Exercises

Each one is small and touches several layers. Do them on a branch; `npm test` tells you when you've broken a rule.

- [ ] **Trace a reject.** Online, try to discard the card you just took from the open pile. Find where the button stops you, then write a test in server.test.ts that sends the move anyway and follow it to the server's `reject` with rule R19.
- [ ] **Add a log line.** Make the game log say "Asha has 2 cards left" when a hand drops to 2. Decide where it belongs: `describeAction` (shared by offline and online) or the screen. Why does it matter?
- [ ] **Add a house rule.** Add "draw two from the stock on the first turn" as an option. You'll touch `HouseRules`, `DEFAULT_HOUSE_RULES`, `turn.ts`, the protocol schema (the compile-time check will remind you), `RULE_OPTIONS` and the rulebook. Count the layers it took.
- [ ] **Break replay on purpose.** Change how `startDeal` shuffles, then try to resume a saved game. Explain what failed and why changing the engine is a migration problem for event-sourced data.
- [ ] **Optimistic discard.** In `RemoteGameService`, apply the discard to a local copy of the view before the ack and roll back on reject. What can the client compute without the full state, and what can't it?
- [ ] **Move bots to a worker.** Put `Bot.choose` behind a `worker_threads` worker on the server and rerun `npm run loadtest -w @spicy-rummy/server -- 100 3 100 hard`. Compare event-loop delay before and after.
- [ ] **Write the first Playwright test.** Two browser contexts join a room, the host seats a bot, and both play until one deal ends.
