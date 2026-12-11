// The game's analytics events, built from what the player's screen already has: their
// PlayerView and the move log. Raw facts only (who won a deal, the points, how long it took);
// questions like "do hard bots win more?" are answered later by queries in game-telemetry.
// game-telemetry's docs/schema.md describes each event.

import { BOT_VERSION, type BotLevel } from '@spicy-rummy/bots';
import type { PlayerView } from '@spicy-rummy/engine';
import type { GameClient, LogEntry } from '@spicy-rummy/protocol';
import { useEffect, useRef } from 'react';
import { setPageState, setReportContext, telemetry, track } from './index.ts';

/** About this game, from whoever started it (offline App or the online room). */
export type GameInfo = {
  readonly mode: 'bots' | 'online';
  readonly gameId: string;
  /** Bot level per seat; null for a person. */
  readonly bots: readonly (BotLevel | null)[];
};

/** Share of finished bot games whose whole record (setup, seed, moves) is sent, for replaying later. */
export const RECORD_SAMPLE = 0.2;

/** Games already reported as started on this page, so a remount (React strict mode, reconnects) doesn't repeat it. */
const started = new Set<string>();

/** When the deal at `historyIndex` started, and how many moves it took. A deal starts at the game start or a nextDeal. */
export function dealSpan(log: readonly LogEntry[], startedAt: number, historyIndex: number): { startAt: number; endAt: number; moves: number } {
  let deals = 0;
  let from = 0;
  let startAt = startedAt;
  for (let i = 0; i < log.length && deals < historyIndex; i += 1) {
    if (log[i]!.action.type === 'nextDeal') {
      deals += 1;
      startAt = log[i]!.at;
      from = i + 1;
    }
  }
  let to = from;
  while (to < log.length && log[to]!.action.type !== 'nextDeal') to += 1;
  return { startAt, endAt: log[to - 1]?.at ?? startAt, moves: to - from };
}

export function gameStartData(view: PlayerView, log: readonly LogEntry[], info: GameInfo): Record<string, unknown> {
  return {
    gameId: info.gameId,
    mode: info.mode,
    seat: view.seat,
    players: view.setup.players,
    deals: view.setup.deals,
    rules: view.setup.rules,
    bots: info.bots,
    botVersion: BOT_VERSION,
    resumed: log.length > 0,
    dealIndex: view.dealIndex,
  };
}

export function dealEndData(view: PlayerView, log: readonly LogEntry[], startedAt: number, info: GameInfo, historyIndex: number): Record<string, unknown> {
  const deal = view.history[historyIndex]!;
  const { outcome } = deal;
  const span = dealSpan(log, startedAt, historyIndex);
  return {
    gameId: info.gameId,
    mode: info.mode,
    seat: view.seat,
    dealIndex: deal.dealIndex,
    attempt: deal.attempt,
    counted: deal.counted,
    outcome: outcome.kind,
    rule: outcome.kind === 'void' ? outcome.rule : null,
    winner: 'winner' in outcome ? outcome.winner : null,
    wrongSeat: outcome.kind === 'wrong-declaration' ? outcome.seat : null,
    points: deal.score.seats.map((s) => s.points),
    roles: deal.score.seats.map((s) => s.role),
    // The view still shows the deal that just ended until the next one starts.
    dropped: view.seats.map((s) => s.dropped),
    sawJoker: view.seats.map((s) => s.sawWildJoker),
    totals: view.totals,
    durationMs: span.endAt - span.startAt,
    moves: span.moves,
  };
}

export function gameEndData(view: PlayerView, log: readonly LogEntry[], startedAt: number, info: GameInfo): Record<string, unknown> {
  return {
    gameId: info.gameId,
    mode: info.mode,
    seat: view.seat,
    winners: view.winners,
    totals: view.totals,
    dealsWon: view.dealsWon,
    dealsPlayed: view.history.length,
    durationMs: (log.at(-1)?.at ?? startedAt) - startedAt,
    moves: log.length,
  };
}

export function leaveData(view: PlayerView, log: readonly LogEntry[], startedAt: number, info: GameInfo, now: number): Record<string, unknown> {
  return {
    gameId: info.gameId,
    mode: info.mode,
    seat: view.seat,
    dealIndex: view.dealIndex,
    phase: view.phase,
    status: view.status,
    totals: view.totals,
    moves: log.length,
    durationMs: now - startedAt,
    idleMs: now - (log.at(-1)?.at ?? startedAt),
  };
}

/** Reports the game's start, each deal's end and the game's end, and keeps the page state current. */
export function useGameTelemetry(client: GameClient, view: PlayerView, log: readonly LogEntry[], info: GameInfo | undefined): void {
  const reportedDeals = useRef<number | null>(null);
  const reportedEnd = useRef<boolean | null>(null);
  // The newest view and log, for the report context (read later, when a report is sent).
  const latest = useRef({ view, log });
  useEffect(() => {
    latest.current = { view, log };
  });

  useEffect(() => {
    if (!info) return;
    const { gameId } = info;
    const { view: v, log: l } = latest.current;
    if (!started.has(gameId)) {
      started.add(gameId);
      track('game_start', gameStartData(v, l, info));
    }
    setReportContext(() => {
      const { view: cv, log: cl } = latest.current;
      let record: unknown = null;
      try {
        record = client.recordText ? JSON.parse(client.recordText()) : null;
      } catch {
        // No record.
      }
      return {
        game: { gameId, mode: info.mode, dealIndex: cv.dealIndex, phase: cv.phase, status: cv.status, turn: cv.turn, seat: cv.seat },
        // Actions, not the log's text: online, the text has other players' names.
        log: cl.slice(-25).map((e) => ({ seq: e.seq, at: e.at, action: e.action })),
        record,
      };
    });
    return () => {
      setReportContext(null);
      setPageState({ screen: 'setup' });
    };
  }, [client, info]);

  useEffect(() => {
    if (!info) return;
    setPageState({ screen: 'game', mode: info.mode, gameId: info.gameId, dealIndex: view.dealIndex, phase: view.status === 'playing' ? view.phase : view.status, moves: log.length });

    // Deals already over when this screen opened (a resumed game) were reported before.
    reportedDeals.current ??= view.history.length;
    reportedEnd.current ??= view.status === 'finished';
    for (let i = reportedDeals.current; i < view.history.length; i += 1) track('deal_end', dealEndData(view, log, client.startedAt, info, i));
    reportedDeals.current = view.history.length;

    if (view.status === 'finished' && !reportedEnd.current) {
      reportedEnd.current = true;
      track('game_end', gameEndData(view, log, client.startedAt, info));
      if (client.recordText && Math.random() < RECORD_SAMPLE) {
        try {
          track('game_record', { gameId: info.gameId, record: JSON.parse(client.recordText()) as unknown });
        } catch {
          // Not sent.
        }
      }
      void telemetry().flush();
    }
  }, [view, log, client, info]);
}

/** The player left an unfinished game ("New game" or "Leave room"). */
export function trackLeave(client: GameClient, info: GameInfo | undefined): void {
  if (!info) return;
  const view = client.getView();
  if (view.status === 'finished') return;
  track('game_leave', leaveData(view, client.getLog(), client.startedAt, info, Date.now()));
  void telemetry().flush();
}
