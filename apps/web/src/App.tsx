import { BOTS, type BotLevel } from '@my-rummy/bots';
import type { GameSetup } from '@my-rummy/engine';
import { useEffect, useState } from 'react';
import { GameService } from './game/GameService.ts';
import type { GameRecord } from './game/record.ts';
import { loadSavedGame, saveGame } from './game/storage.ts';
import { GameScreen } from './ui/GameScreen.tsx';
import { SetupScreen, type BotChoice } from './ui/SetupScreen.tsx';

const MIXED: BotLevel[] = ['easy', 'medium', 'hard'];

/** Seat 0 is you; bots fill the rest. Mixed cycles easy, medium, hard. */
function botsFor(players: number, choice: BotChoice) {
  return Array.from({ length: players }, (_, seat) => BOTS[choice === 'mixed' ? MIXED[(seat - 1 + 3) % 3]! : choice]);
}

export function App() {
  const [service, setService] = useState<GameService | null>(null);
  // Read once per visit to the setup screen; a finished game can't be resumed.
  const [saved, setSaved] = useState<GameRecord | null>(() => loadSavedGame());

  useEffect(() => {
    if (!service) return;
    // Save after every accepted move: the record is just setup, seed and actions.
    saveGame(service.toRecord());
    const unsubscribe = service.subscribe(() => saveGame(service.toRecord()));
    return () => {
      unsubscribe();
      service.dispose();
    };
  }, [service]);

  if (!service) {
    return (
      <SetupScreen
        saved={saved}
        onStart={(setup: GameSetup, choice: BotChoice) => setService(new GameService({ setup, seed: crypto.randomUUID(), bot: botsFor(setup.players, choice) }))}
        onResume={(record) => setService(GameService.fromRecord(record))}
      />
    );
  }
  return (
    <GameScreen
      key={service.startedAt}
      service={service}
      onNewGame={() => {
        setSaved(loadSavedGame());
        setService(null);
      }}
    />
  );
}
