import type { PlayerView } from '@my-rummy/engine';
import { useSyncExternalStore } from 'react';
import type { GameService, LogEntry } from './GameService.ts';

export function usePlayerView(service: GameService): PlayerView {
  return useSyncExternalStore(service.subscribe, () => service.getView(service.humanSeat));
}

export function useGameLog(service: GameService): readonly LogEntry[] {
  return useSyncExternalStore(service.subscribe, service.getLog);
}
