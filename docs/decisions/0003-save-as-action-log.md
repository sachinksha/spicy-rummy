# 0003: Saves and game records are the action log, replayed

**Status:** accepted (milestone 6)

## Context

Milestone 6 needs save/resume in the browser and a "Copy game record" button for sharing
and bug reports. Two options: store a snapshot of `GameState`, or store how to rebuild it.

## Decision

A record is `{ app, version, setup, seed, humanSeat, bots, startedAt, actions: [{ at, action }] }`.
Resuming creates the game from `setup` + `seed` and replays every action through
`applyGameAction`. The same record is what gets saved to `localStorage` after each move and
what the copy button hands out.

Why replay instead of a snapshot:

- **Small and stable.** A finished 3-deal game is a few KB. `GameState` can change shape freely
  between versions; actions are the public API and change far less.
- **Self-checking.** Every move is validated again on load, so a corrupted or edited record
  fails loudly ("Move 12 in the record is not legal") instead of producing an impossible table.
- **The same idea as the server later.** An online room is an action log too; reconnecting is
  replaying, and the log doubles as an audit trail.

## Costs

- Load time grows with game length. A long game is a few hundred actions, which replays in
  milliseconds; snapshots can be added as a cache if that ever matters.
- The seed reveals every hidden card. Fine offline. Online, the server keeps the seed and the
  log, and clients only get their `PlayerView`.
- `version` must be bumped when an action's meaning changes; old records are then refused with
  a clear message rather than replayed wrongly.
