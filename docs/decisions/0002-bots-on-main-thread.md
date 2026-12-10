# 0002: Bots run on the main thread for now

**Status:** accepted (milestone 5)

## Context

The plan put bots in a Web Worker so a slow bot could never freeze the table.
Milestone 5 measured the hard bot over 20 six-player games (4,205 moves):
median 0.38 ms, p99 5 ms, worst 42 ms (the first move, before the JIT warms up).
`GameService` already waits 700 ms before every bot move.

## Decision

Keep bots on the main thread. A worker adds message passing, a second build entry
and async bot calls, for no visible gain at these timings.

## Revisit when

A bot does real lookahead (for example sampling opponents' hidden hands), or p99
passes about 16 ms (one frame). `Bot.choose(view)` takes and returns plain data, so
moving it behind `postMessage` later changes `GameService` only.
