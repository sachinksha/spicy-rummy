# Spicy Rummy

A web version of my own 13-card Indian Rummy variant, played against bots or with friends online or on the same Wi-Fi. Built in TypeScript and React as a system-design learning project.

It is free to play and always will be: no real money, no betting, no prizes, no in-app purchases.

**Play it: [rummy.sachinkiranshah.com](https://rummy.sachinkiranshah.com)**. Play against bots, or press **Create a room** and share the link with friends. The old address spicy-rummy.vercel.app redirects there, room links included.

- **[Rulebook](docs/rulebook.md)** (the spec: rules R1–R30, player aids P1–P5). The player-facing part is bundled in the game as `apps/web/src/content/rules.md`; update it when the rulebook changes.
- **[Playing online](docs/online-play.md)**: who can do what, and what happens when someone drops or leaves.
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
npm run build:android  # build the Android app's pages (see Android app)
```

## Playing with friends online

Press **Create a room** and share the link or code. **[Who can do what online, and what happens when someone drops or leaves](docs/online-play.md)**: a short guide for hosts and guests.

## Playing with friends on your Wi-Fi

```sh
npm run build && npm run server
```

Open the address the server prints (for example `http://192.168.1.5:8787`), press **Create a room**, and share the link or the 4-letter code. Friends on the same network join from their phones; bots can fill empty seats. Rooms are saved in `apps/server/data`, so a server restart loses nothing.

In development, `npm run dev` forwards `/api` and `/ws` to the server on port 8787; start Vite with `--host` if phones should reach it.

## Hosting online (Cloudflare)

The hosted game runs on Cloudflare at [rummy.sachinkiranshah.com](https://rummy.sachinkiranshah.com), on the Workers Free plan. `apps/worker` is a Worker that serves the built web app as static assets and answers `/api/*` and `/ws`. Each room is its own Durable Object, named by its code (`apps/worker/src/room-object.ts`). It runs the same `Room` class as the Node server and keeps the room's meta and its move log in the object's own SQLite storage. The Node server (`npm run server`) is still how you play on a home network. Why it works this way: [ADR 0006](docs/decisions/0006-cloudflare-hosting.md). Until December 2026 the game ran on Fly.io, and it moved when Fly's free credit ran out.

The socket address carries the room (`/ws?room=K7QX`), so the Worker can send it to the right object before `hello`. A page from before that change gets a "please reload" error.

Deploy by hand (CI has no Cloudflare secret, as with game-telemetry and peer-signal):

```sh
npx wrangler login            # once
npm run deploy                # builds the web app with this commit's id, then wrangler deploy
npx wrangler tail spicy-rummy # live logs
```

On the first deploy, Cloudflare creates the DNS record and certificate for the custom domain (`routes` in `apps/worker/wrangler.toml`). `npm run dev -w @spicy-rummy/worker` runs it locally (after `npm run build`). `E2E_SERVER=worker npm run e2e` runs the browser tests against it, and `apps/worker/test` drives it over HTTP and WebSockets under `wrangler dev`.

### Where it runs

| | Cloudflare | Vercel | Your machine |
|---|---|---|---|
| Address | rummy.sachinkiranshah.com | spicy-rummy.vercel.app (redirects to Cloudflare) | `npm run server` |
| Against bots | yes | redirects | yes |
| Online rooms | yes | redirects | yes, on your network |
| Deploys | `npm run deploy`, by hand | push to `main` (Vercel) | n/a |

Games against bots run entirely in the browser: they use no server and cost nothing anywhere.

### Analytics and bug reports

The game sends anonymous usage events (setups, deal and game results, abandoned games, errors, device, country and region, never names or IP addresses) and players' bug reports to [game-telemetry](https://github.com/sachinksha/game-telemetry), a free Cloudflare Worker shared by the author's games. The footer, and the Menu during a game, have **Privacy** (what's collected, and an opt-out) and **Report a problem**. Why it works this way: [ADR 0005](docs/decisions/0005-analytics.md). Production builds send to `DEFAULT_ENDPOINT` in `apps/web/src/telemetry/index.ts`; development and tests send nothing unless `VITE_TELEMETRY_URL` is set (for example to a local `npm run dev` of game-telemetry).

### Limits and costs on Cloudflare (December 2026)

The free plan has daily limits that reset at 00:00 UTC. Past a limit, requests fail until the reset; nothing is billed.

- **Requests: 100,000 a day.** Opening a socket counts as one request, and 20 incoming socket messages count as one more. Each player's heartbeat (every 5 s) is the main traffic, about 36 requests an hour per player, so the plan covers roughly 2,500 player-hours a day.
- **Duration: 13,000 GB-s a day,** about 28 hours of a room object being awake. Between messages the object hibernates and costs nothing. Heartbeats are answered without waking it (`setWebSocketAutoResponse`), and bot turns keep it awake only for their delay.
- **Storage rows: 5 million reads and 100,000 writes a day.** A move writes one row, so a 5-deal game writes about 250. When a hibernated room wakes, it rebuilds itself by reading its whole log (about 200 rows late in a game). Reads are the limit to watch if many games run each day.
- **CPU:** the free plan allows about 10 ms of CPU per event. The slowest hard-bot move measured about 5 ms in Node, and a replay about 1 ms.
- **Other limits:** each address can create 5 rooms a minute (a Workers rate-limit binding), and each player can send 10 messages a second (bursts of 40). Rooms nobody is in are deleted by an alarm after a day, or after a week for a game left halfway.
- **Distance:** each room's object starts in a Cloudflare data centre near the player who created it, so there's no fixed region.
- **Deploys:** a deploy restarts the room objects, and players reconnect within seconds. Rooms reload from storage.

## Android app

The Android app (`com.sachinkiranshah.spicyrummy`) is the same web build in a WebView, made with [Capacitor](https://capacitorjs.com); the project is in `apps/web/android/`. It isn't on Google Play yet.

```sh
npm run build:android      # builds the web app into apps/web/dist-android/ and copies it into android/
cd apps/web/android
export JAVA_HOME=/opt/android-studio/jbr ANDROID_HOME=~/Android/Sdk    # Android Studio's own Java, and the SDK
./gradlew assembleDebug    # app/build/outputs/apk/debug/app-debug.apk
```

- **Settings** are in `apps/web/.env.android`, compiled in by that build. The app's page address is `https://localhost`, so `VITE_WEB_ORIGIN` points the game server and room links at the website, and `VITE_HIDE_SUPPORT` leaves out the links to pay (Google Play doesn't allow them).
- **The server** lets `https://localhost` read `/api/*` (`APP_ORIGIN` in `apps/worker/src/worker.ts`). Deploy the Worker before giving anyone an app that needs a server change.
- **What only the app does** is in `apps/web/src/platform.ts`: Back closes the open dialog, or puts the app in the background; the share menu; room links that open the app.
- **Room links** open the website. On an Android phone its join page also offers **Open in the Spicy Rummy app**, and a link (or a whole message with one in it) can be pasted where the room code goes.
- **Versions:** the app takes its version from the root package.json; 1.10.0 is version code 11000. Google Play needs a higher one for every upload.
- **Icons:** `apps/web/public/` has the website's, and `android/app/src/main/res/` the app's, both drawn from `apps/web/public/favicon.svg`.

**For Google Play**, `./gradlew bundleRelease` makes `app/build/outputs/bundle/release/app-release.aab`, signed with the upload key (the same one as Ludo's and Star Hop's) if `android/keystore.properties` exists. That file is ignored by git, like the key itself. Build it after the release commit, so the app reports the right commit.

## Browser support

Works on Android phones whose WebView or browser was last updated in 2021 (Chrome 90), and anything newer: `apps/web/src/oldBrowsers.ts` fills in functions those lack, and `cssTarget` in `apps/web/vite.config.ts` keeps the CSS readable to them. Online play hasn't been tried on one that old. Anything older is untested.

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

Each release has a version number (`version` in the root package.json) and a git tag like `v1.2.0`. The game shows it in the footer (in the Menu during a game), with the exact commit in its tooltip. Deploys don't have to be releases (`npm run deploy` ships whatever is checked out); the commit tells deploys apart, and the version names the releases worth naming.

- **Patch** (1.0.**1**): fixes only.
- **Minor** (1.**1**.0): something new or changed that players would notice.
- **Major** (**2**.0.0): breaks something players had: saved games, or online play against players still on the older version.

To release, with everything committed: `npm version patch` (or `minor`, `major`) updates the root package.json, commits and tags it; then `git push --follow-tags`. Pushing a tag on its own never deploys.

Analytics record both the version (`app_version`) and the commit (`build`), so a release can be compared with the one before it, for example to see whether it fixed an error (see game-telemetry's `queries/`).

## Licence

Copyright (C) 2026 Sachin Kiran Shah.

This program is free software: you can redistribute it and/or modify it under the terms of the GNU General Public License as published by the Free Software Foundation, either version 3 of the License, or (at your option) any later version. See [LICENSE](LICENSE).

Third-party libraries keep their own licences. The Ubuntu Sans font is © Canonical Ltd and is used under the [Ubuntu Font Licence 1.0](https://ubuntu.com/legal/font-licence), bundled from `@fontsource-variable/ubuntu-sans`. Card sounds are from [Casino Audio](https://kenney.nl/assets/casino-audio) by Kenney, CC0 (see [apps/web/src/sounds/CREDITS.md](apps/web/src/sounds/CREDITS.md)).
