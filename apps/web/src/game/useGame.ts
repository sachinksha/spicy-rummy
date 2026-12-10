import type { PlayerView } from '@spicy-rummy/engine';
import type { GameClient, LogEntry } from '@spicy-rummy/protocol';
import { useSyncExternalStore } from 'react';

export function usePlayerView(client: GameClient): PlayerView {
  return useSyncExternalStore(client.subscribe, client.getView);
}

export function useGameLog(client: GameClient): readonly LogEntry[] {
  return useSyncExternalStore(client.subscribe, client.getLog);
}
