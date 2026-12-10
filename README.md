# My Rummy

A web version of my own 13-card Indian Rummy variant, played against bots first and with friends online later. Built in TypeScript and React as a system-design learning project.

- **Rulebook (spec):** https://claude.ai/artifact/1pYrqxkTEuuSR8x9xYQWpb (rules R1–R30, player aids P1–P5)
- **Architecture:** https://claude.ai/artifact/EkrxxMv38S3hhAa6iJstaV

## Layout

```text
packages/engine   pure rules engine: deals, turns, melds, scoring, game, per-player views (no React, no DOM)
packages/bots     exact hand solver, easy/medium/hard bots, tournament; bots only see a PlayerView
apps/web          Vite + React table: GameService (log, bot pacing) and the UI
docs/decisions    short records of design trade-offs
```

## Commands

```sh
npm install
npm run dev        # web app at http://localhost:5173
npm test           # all tests (Vitest)
npm run typecheck  # tsc -b across the workspace
npm run lint       # oxlint
```

## Conventions

- Every rule in the rulebook has an ID. Code comments and test names cite it (`describe('R19 discard', …)`), so a failing test points at the rule.
- The engine never calls `Math.random()` or reads the clock. Randomness comes from a seed; time is stamped by the game service.
- The UI and bots only ever see a `PlayerView`, never the full game state.

Compare bot strength (seats rotate, seeded):

```sh
npm run tournament -w @my-rummy/bots -- 60
```
