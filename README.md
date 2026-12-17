# Spicy Rummy

A web version of my own 13-card Indian Rummy variant, played against bots or with friends online or on the same Wi-Fi. Built in TypeScript and React as a system-design learning project.

It is free to play and always will be: no real money, no betting, no prizes, no in-app purchases.

**Play it: [rummy.sachinkiranshah.com](https://rummy.sachinkiranshah.com)**. Play against bots, or press **Create a room** and share the link with friends. The old addresses (spicy-rummy.fly.dev and spicy-rummy.vercel.app) redirect there, room links included.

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
npm test           # unit tests (Vitest)
npm run e2e        # browser tests (Playwright; first time: npx playwright install chromium)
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

The same server runs on [Fly.io](https://fly.io) at [rummy.sachinkiranshah.com](https://rummy.sachinkiranshah.com) (a custom domain on the `spicy-rummy` Fly app), as one app that serves the game and its online rooms. `Dockerfile` builds it (the web app, and the server bundled into one file) and `fly.toml` configures it: Singapore region (the closest to India), one small machine, a 1 GB volume at `/data` for saved rooms. The machine stops when nobody is connected and starts again on the next visit, taking a few seconds; rooms reload from the volume. This fits in Fly's Free plan ($5 of usage a month). `CANONICAL_ORIGIN` and `REDIRECT_HOSTS` in `fly.toml` make the server redirect page requests for spicy-rummy.fly.dev to the custom domain (not WebSockets or `/api/info`, so open games and health checks carry on). The Vercel project now only redirects (`vercel.json`). A build served without a game server checks `/api/info`, and where there's none it links to the online site (`ONLINE_URL`, set by `VITE_ONLINE_URL`) instead of showing rooms.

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

### Where it runs

| | Fly.io | Vercel | Your machine |
|---|---|---|---|
| Address | rummy.sachinkiranshah.com | spicy-rummy.vercel.app (redirects to Fly) | `npm run server` |
| Against bots | yes | redirects | yes |
| Online rooms | yes | redirects | yes, on your network |
| Deploys | push to `main` (CI, after checks) | push to `main` (Vercel) | n/a |

Games against bots run entirely in the browser: they use no server and cost nothing anywhere.

### Analytics and bug reports

The game sends anonymous usage events (setups, deal and game results, abandoned games, errors, device, country and region, never names or IP addresses) and players' bug reports to [game-telemetry](https://github.com/sachinksha/game-telemetry), a free Cloudflare Worker shared by the author's games. The footer has **Privacy** (what's collected, and an opt-out) and **Report a problem**. Why it works this way: [ADR 0005](docs/decisions/0005-analytics.md). Production builds send to `DEFAULT_ENDPOINT` in `apps/web/src/telemetry/index.ts`; development and tests send nothing unless `VITE_TELEMETRY_URL` is set (for example to a local `npm run dev` of game-telemetry).

### Limits and costs on Fly (December 2026)

Estimates, not measured on Fly: the load test below ran on a laptop.

- **Games at once:** many rooms share the one machine (up to 6 players each). The code caps the server at 1000 rooms, but the machine (256 MB, a share of one CPU) runs out first. The laptop load test ran 100 rooms with hard bots in about 270 MB, so expect roughly **20–40 games at once** to stay smooth. Past that it may slow down or restart. Rooms are saved, so a restart loses no games; players see a brief reconnect. Hard bots cost the most, because their solver runs on the server's main thread.
- **Other limits:** each device can create 1 room a minute (bursts of 5), and each player can send 10 messages a second. Rooms nobody is in are removed after a day, or a week for a game left halfway.
- **Storage:** a 5-deal room is very roughly 100 KB on the 1 GB volume. Thousands would fit, and old rooms are removed anyway.
- **Data:** every move sends each player their view of the table, a few MB per online game. Fly charges $0.12/GB for traffic to India, so 100 games cost cents.
- **Cost:** the Free plan includes $5 of usage a month. The machine is about $2.19 a month if it ran all month, but it's only billed while running, and it stops when nobody is connected. The volume is $0.15 a month. Casual play stays well under $5; past it, Fly bills the card on file and nothing is switched off.
- **Cold start:** after a quiet spell, the first visit waits while the machine starts. To keep that short, the image runs the server as one bundled file (`npm run build:server`) instead of about 30 TypeScript sources. In the container on a laptop, limited to a quarter of a CPU, Node took about 0.8 s to start listening, down from 2.9 s.
- **Distance:** the server is in Singapore (Fly has no Mumbai region), adding roughly 50–80 ms per move from India. That's fine for a card game.
- **Deploys:** every push to `main`, docs included, restarts the machine. Players in a game reconnect within seconds.
- **If it outgrows this:** first raise `memory` in `fly.toml` to 512 MB, about $1 a month more. After that, move bots off the main thread (`docs/architecture.md`, 8d).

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

## Versions

Each release has a version number (`version` in the root package.json) and a git tag like `v1.2.0`. The game shows it in the footer, with the exact commit in its tooltip. Every push to `main` still deploys; the commit tells those deploys apart, and the version names the releases worth naming.

- **Patch** (1.0.**1**): fixes only.
- **Minor** (1.**1**.0): something new or changed that players would notice.
- **Major** (**2**.0.0): breaks something players had: saved games, or online play against players still on the older version.

To release, with everything committed: `npm version patch` (or `minor`, `major`) updates the root package.json, commits and tags it; then `git push --follow-tags`. Pushing a tag on its own never deploys.

Analytics record both the version (`app_version`) and the commit (`build`), so a release can be compared with the one before it, for example to see whether it fixed an error (see game-telemetry's `queries/`).

## Licence

Copyright (C) 2026 Sachin Kiran Shah.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE).

Third-party libraries keep their own licences. The Ubuntu Sans font is © Canonical Ltd and is used under the [Ubuntu Font Licence 1.0](https://ubuntu.com/legal/font-licence), bundled from `@fontsource-variable/ubuntu-sans`. Card sounds are from [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney, CC0 (see [apps/web/src/sounds/CREDITS.md](apps/web/src/sounds/CREDITS.md)).
