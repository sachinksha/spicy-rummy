# 0005: Analytics and bug reports: raw events, a shared free collector, no personal data

**Status:** accepted (December 2026)

## Context

To learn how the game is played (how many people, where, on which devices, which setups, who
wins, where games are abandoned) and to find bugs players hit, the game needs to record what
happens. It must stay free to run, cost players almost nothing in data and battery, keep
working as the game changes, and serve the author's other games (Ludo, Star Hop) too.

## Decision

- **One collector for every game:** [game-telemetry](https://github.com/sachinksha/game-telemetry),
  a Cloudflare Worker with a D1 (SQLite) database, both on the free plan. Cloudflare says
  which country a request comes from, so the Worker stores the country and drops the IP
  address. Browsers never write to a database directly.
  - *Not Firebase from the browser:* no country without an IP lookup, an open write rule
    invites spam, no SQL, and reads are rationed.
  - *Not the Fly server:* it sleeps when idle, so every batch would wake it, and the Vercel
    copy and the other games would depend on it.
- **Raw facts, interpreted later.** Events say what happened (a deal ended, seat 2 won, in
  4 minutes), not what it means. The questions are answered by SQL in game-telemetry's
  `queries/`, which can change without new data. Because the game is event-sourced
  (ADR 0001, 0003), 20% of finished bot games also send their whole record, which replays
  exactly and can answer questions nobody has thought of yet.
- **Versioned three ways:** the event `schema`, the app's version and git commit, and
  `botVersion` (`BOT_VERSION` in `packages/bots`). Bump `BOT_VERSION` whenever a bot plays
  differently, so win rates from before and after are never mixed.
- **A queue on the device.** Events wait in memory and localStorage and go in batches: every
  20 events, every minute, at the end of a game, and with `sendBeacon` when the tab is
  hidden. A crash or closed tab loses nothing, and the next visit sends what is left.
- **Game events come from the player's view.** `useGameTelemetry` in `GameScreen` reports
  start, each deal's end and the game's end from the `PlayerView` and log, so offline and
  online games are reported the same way. Leaving is recorded from the explicit "New game" /
  "Leave room" actions, not from unmounting (strict mode and reconnects remount).
- **Privacy:** no names, typed text, cookies or accounts. A random id in localStorage tells
  visits apart. A Privacy dialog in the footer explains this and has an opt-out. Global
  Privacy Control, Do Not Track and automated browsers turn collection off.
- **Bug reports** ("Report a problem" in the footer) go to the same collector, with a
  category (stopped me playing / looked wrong / idea), the recent events and errors, and the
  game record when the player leaves "Attach this game" on. A report replays with "Load a
  game record". If it can't be sent, the form links to a prefilled email to support@sachinkiranshah.com.
- **Cross-promotion:** the start screen lists the author's other projects from the shared
  `projects.json` in game-telemetry. Links carry `?ref=spicy-rummy`, so arrivals can be
  traced.

## Consequences

- Only production builds send to the collector (`DEFAULT_ENDPOINT` in
  `apps/web/src/telemetry/index.ts`); development and tests send nothing unless
  `VITE_TELEMETRY_URL` is set.
- Online games are reported by every player in them, so queries count a deal once per
  `(gameId, dealIndex, attempt)`.
- `telemetry/telemetry.ts` is a copy of game-telemetry's `client/telemetry.ts`; update it
  from there, never edit it here.
- Event fields are documented in game-telemetry's `docs/schema.md`. Change that file with
  the events.
