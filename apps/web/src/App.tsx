import { BOTS, type BotLevel } from '@my-rummy/bots';
import type { GameSetup } from '@my-rummy/engine';
import { useEffect, useState } from 'react';
import { GameService } from './game/GameService.ts';
import { GameScreen } from './ui/GameScreen.tsx';
import { SetupScreen, type BotChoice } from './ui/SetupScreen.tsx';

const MIXED: BotLevel[] = ['easy', 'medium', 'hard'];

/** Seat 0 is you; bots fill the rest. Mixed cycles easy, medium, hard. */
function botsFor(players: number, choice: BotChoice) {
  return Array.from({ length: players }, (_, seat) => BOTS[choice === 'mixed' ? MIXED[(seat - 1 + 3) % 3]! : choice]);
}

export function App() {
  const [service, setService] = useState<GameService | null>(null);

  useEffect(() => () => service?.dispose(), [service]);

  if (!service) {
    return <SetupScreen onStart={(setup: GameSetup, choice: BotChoice) => setService(new GameService({ setup, seed: crypto.randomUUID(), bot: botsFor(setup.players, choice) }))} />;
  }
  return <GameScreen key={service.startedAt} service={service} onNewGame={() => setService(null)} />;
}
