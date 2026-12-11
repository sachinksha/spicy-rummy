# Spicy Rummy

A web version of my own 13-card Indian Rummy variant, played against bots or with friends online or on the same Wi-Fi. Built in TypeScript and React as a system-design learning project.

**Play it: [spicy-rummy.fly.dev](https://spicy-rummy.fly.dev)**. Play against bots, or press **Create a room** and share the link with friends.

- **[Rulebook](docs/rulebook.md)** (the spec: rules R1–R30, player aids P1–P5). The player-facing part is bundled in the game as `apps/web/src/content/rules.md`; update it when the rulebook changes.
- **[Architecture](docs/architecture.md)**: the engine, hidden information, the action log, bots, UI and online play, with the milestone plan.
- **[Code walkthrough](docs/walkthrough.md)**: one move from click to engine to server to every screen, plus interview angles and exercises.

## Layout

```text
packages/engine    pure rules engine: deals, turns, melds, scoring, game, per-player views (no React, no DOM)
packages/bots      exact hand solver, outs counting, easy/medium/hard bots, tournament; bots only see a PlayerView
packages/protocol  what browser and server say to each other: message schemas, log lines, the GameClient interface
apps/web           Vite + React: offline GameService, online RemoteGameService, the table, lobby and rules
apps/server        Node + ws game server: rooms, seat tokens, bots, logs on disk
docs               rulebook, architecture and walkthrough (the source of truth)
docs/decisions     short records of design trade-offs (ADRs)
```

## Commands

```sh
npm install
npm run dev        # web app at http://localhost:5173 (against bots; online needs the server too)
npm run server     # game server at http://localhost:8787, also serves the built app
npm test           # all tests (Vitest)
npm run typecheck  # tsc -b across the workspace
npm run lint       # oxlint
npm run build      # build the web app into apps/web/dist
```

## Playing with friends on your Wi-Fi

```sh
npm run build && npm run server
```

Open the address the server prints (for example `http://192.168.1.5:8787`), press **Create a room**, and share the link or the 4-letter code. Friends on the same network join from their phones; bots can fill empty seats. Rooms are saved in `apps/server/data`, so a server restart loses nothing.

In development, `npm run dev` forwards `/api` and `/ws` to the server on port 8787; start Vite with `--host` if phones should reach it.

## Hosting online (Fly.io)

The same server runs on [Fly.io](https://fly.io) at [spicy-rummy.fly.dev](https://spicy-rummy.fly.dev), as one app that serves the game and its online rooms. `Dockerfile` builds it and `fly.toml` configures it: Singapore region (the closest to India), one small machine, a 1 GB volume at `/data` for saved rooms. The machine stops when nobody is connected and starts again on the next visit, taking a few seconds; rooms reload from the volume. This fits in Fly's Free plan ($5 of usage a month). The Vercel deployment only serves the app: the app checks for a game server (`/api/info`), and where there's none it links to spicy-rummy.fly.dev for online play instead of showing rooms. Set `VITE_ONLINE_URL` at build time to link somewhere else.

First time:

```sh
# install flyctl: https://fly.io/docs/flyctl/install/
fly auth signup                     # or: fly auth login
fly apps create spicy-rummy         # pick another name if it's taken, and set `app` in fly.toml to match
fly volumes create rummy_data --size 1 --region sin
fly deploy --ha=false               # rooms live in one machine's memory: never run two
```

After that, every push to `main` deploys automatically once the checks pass (the `deploy` job in `.github/workflows/ci.yml`). It needs a repository secret `FLY_API_TOKEN`, made with `fly tokens create deploy -a spicy-rummy`. `fly deploy --ha=false` ships the current folder by hand, and `fly logs` shows the server's output. On Fly the server keys its room limit on the player's address that Fly's proxy reports (`TRUST_PROXY`, on automatically when `FLY_APP_NAME` is set). It also doesn't list its own network addresses.

To try the container locally: `podman build -t spicy-rummy . && podman run -p 8787:8787 -v rummy-data:/data spicy-rummy` (or `docker`).

## Conventions

- Every rule in the rulebook has an ID. Code comments and test names cite it (`describe('R19 discard', …)`), so a failing test points at the rule.
- The engine never calls `Math.random()` or reads the clock. Randomness comes from a seed; time is stamped by whoever applies the move (the game service offline, the room online).
- The UI and bots only ever see a `PlayerView`, never the full game state. Online, the server is the only place the full state exists.
- A game is its action log: saves, game records, reconnects and server restarts all replay it through the engine (ADR 0003).

Server limits and cleanup: each socket may send 10 messages a second (bursts of 40), each device may create 1 room a minute (bursts of 5), and rooms nobody is in are removed after a day (a game left halfway: a week). Load test, many tables at once on one server process:

```sh
npm run loadtest -w @spicy-rummy/server -- 100 3 100 hard   # rooms, deals, bot delay ms, server bot level
```

Compare bot strength (seats rotate, seeded):

```sh
npm run tournament -w @spicy-rummy/bots -- 60
```

## Licence

Copyright (C) 2026 Sachin Kiran Shah.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE).
