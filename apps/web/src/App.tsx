import type { GameSetup } from '@my-rummy/engine';
import { useEffect, useState } from 'react';
import { GameService } from './game/GameService.ts';
import { GameScreen } from './ui/GameScreen.tsx';
import { SetupScreen } from './ui/SetupScreen.tsx';

export function App() {
  const [service, setService] = useState<GameService | null>(null);

  useEffect(() => () => service?.dispose(), [service]);

  if (!service) {
    return <SetupScreen onStart={(setup: GameSetup) => setService(new GameService({ setup, seed: crypto.randomUUID() }))} />;
  }
  return <GameScreen key={service.startedAt} service={service} onNewGame={() => setService(null)} />;
}
