import type { PlayerView } from '@my-rummy/engine';
import type { GameClient, LogEntry } from '@my-rummy/protocol';
import { useSyncExternalStore } from 'react';

export function usePlayerView(client: GameClient): PlayerView {
  return useSyncExternalStore(client.subscribe, client.getView);
}

export function useGameLog(client: GameClient): readonly LogEntry[] {
  return useSyncExternalStore(client.subscribe, client.getLog);
}
