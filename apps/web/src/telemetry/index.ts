// Spicy Rummy's analytics: the shared client (telemetry.ts, copied from
// https://github.com/sachinksha/game-telemetry) set up for this app. ADR 0005 explains what is
// collected and why; game-telemetry's docs/schema.md lists every event.
//
// Off unless an endpoint is configured (VITE_TELEMETRY_URL, or the default below), and off in
// tests, automated browsers, for players who opt out, and for browsers that ask not to be tracked.

import { IS_APP } from '../platform.ts';
import { createTelemetry, hash, type EventData, type Telemetry } from './telemetry.ts';

export const APP_ID = 'spicy-rummy';
export const APP_VERSION: string = import.meta.env.APP_VERSION ?? '0.0.0';
/** Website or Android app. The app's address is https://localhost, so its host alone can't tell. */
export const PLATFORM = IS_APP ? 'android' : 'web';
export const BUILD: string = import.meta.env.BUILD ?? 'dev';
/** Where players write for help, deletion requests, or when a report can't be sent. */
export const SUPPORT_EMAIL = 'support@sachinkiranshah.com';

/** The shared collector (game-telemetry on Cloudflare). Production builds only, so development never mixes into real data. */
const DEFAULT_ENDPOINT = 'https://game-telemetry.game-telemetry.workers.dev';
export const TELEMETRY_URL: string = import.meta.env.VITE_TELEMETRY_URL ?? (import.meta.env.PROD ? DEFAULT_ENDPOINT : '');

/** What the player is looking at, sent when the tab is hidden (app_hidden) and attached to bug reports. */
export type PageState = { screen: 'setup' | 'game' | 'lobby' | 'room'; mode?: 'bots' | 'online'; gameId?: string; dealIndex?: number; phase?: string; moves?: number };

let page: PageState = { screen: 'setup' };
/** Extra context for a bug report from the screen that is showing (the game record, recent log). */
let reportContext: (() => EventData) | null = null;

export function setPageState(state: PageState): void {
  page = state;
}

export function setReportContext(provide: (() => EventData) | null): void {
  reportContext = provide;
}

export function currentReportContext(): EventData {
  try {
    return { platform: PLATFORM, page, ...reportContext?.() };
  } catch {
    return { platform: PLATFORM, page };
  }
}

let instance: Telemetry | null = null;

/** The app's one telemetry client, made on first use. */
export function telemetry(): Telemetry {
  instance ??= createTelemetry({
    endpoint: TELEMETRY_URL,
    app: APP_ID,
    appVersion: APP_VERSION,
    build: BUILD,
    sessionData: () => ({ platform: PLATFORM }),
    pageState: () => ({ ...page }),
  });
  return instance;
}

export function track(type: string, data?: EventData): void {
  try {
    telemetry().track(type, data);
  } catch {
    // Analytics must never break the game.
  }
}

/** A short id for a game that stays the same when it is resumed, without revealing the seed. */
export const gameIdFrom = (secret: string): string => hash(`${APP_ID}/${secret}`) + hash(`${secret}/${APP_ID}`);

/** Adds ?ref=spicy-rummy to links to other projects, so their analytics can see where players came from. */
export function withRef(url: string): string {
  try {
    const u = new URL(url);
    if (u.hostname === 'github.com') return url;
    u.searchParams.set('ref', APP_ID);
    return u.toString();
  } catch {
    return url;
  }
}
