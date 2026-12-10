# 0001. A pure rules engine driven by an action log

Date: 2026-12-10 · Status: accepted

## Context

Spicy Rummy needs bots now and online play later, undo of a discard (P4), a timed game log (P5), and hidden information that must never leak, including a wild joker that each player sees at a different time (R8).

## Decision

- All rules live in `packages/engine` as pure functions: `legalActions(state, seat)` and `apply(state, action)`.
- A game is stored as `setup + seed + log of actions`; state is derived by replaying the log, with a snapshot at the start of each deal.
- Undo appends a compensating `undoDiscard` action instead of deleting history.
- Players and bots receive `viewFor(state, seat)`, never `GameState`.

## Consequences

- Replays, bug reports and save/resume come for free; a game record is a few kilobytes of JSON.
- Moving to an authoritative server later changes where the engine runs, not how clients talk to it.
- Cost: every state change must be expressed as an action, and the engine must stay free of time and randomness side effects. Rebuild cost is bounded by per-deal snapshots.

## Alternatives considered

- **Mutable game object with methods.** Simpler at first, but undo, replay and network sync each need their own mechanism.
- **Redux store as the engine.** Similar reducer model, but ties the rules to a UI library the server doesn't need.
