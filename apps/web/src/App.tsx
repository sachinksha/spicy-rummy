import { BOTS, type BotLevel } from '@spicy-rummy/bots';
import type { GameSetup } from '@spicy-rummy/engine';
import { useEffect, useState } from 'react';
import { GameService } from './game/GameService.ts';
import type { GameRecord } from './game/record.ts';
import { loadSavedGame, saveGame } from './game/storage.ts';
import { ROOM_PATH } from './game/online.ts';
import { useRoute } from './game/useRoute.ts';
import { GameScreen } from './ui/GameScreen.tsx';
import { OnlineRoom } from './ui/OnlineRoom.tsx';
import { SetupScreen, type BotChoice } from './ui/SetupScreen.tsx';
import { newSeed } from './game/seed.ts';

const PROFILE_URL = 'https://github.com/sachinksha';
const REPO_URL = `${PROFILE_URL}/spicy-rummy`;

const MIXED: BotLevel[] = ['easy', 'medium', 'hard'];

/** Seat 0 is you; bots fill the rest. Mixed cycles easy, medium, hard. */
function botsFor(players: number, choice: BotChoice) {
  return Array.from({ length: players }, (_, seat) => BOTS[choice === 'mixed' ? MIXED[(seat - 1 + 3) % 3]! : choice]);
}

export function App() {
  const [path, navigate] = useRoute();
  const room = ROOM_PATH.exec(path)?.[1]?.toUpperCase();
  return (
    <>
      {room ? (
        <OnlineRoom key={room} code={room} onLeave={() => navigate('/')} />
      ) : (
        <OfflineGame onOnline={(code) => navigate(`/r/${code}`)} />
      )}
      <footer className="site-footer">
        <a href={REPO_URL} target="_blank" rel="noopener noreferrer">
          Source on GitHub
        </a>
        <span aria-hidden="true">·</span>
        <span>
          Made by{' '}
          <a href={PROFILE_URL} target="_blank" rel="noopener noreferrer">
            @sachinksha
          </a>
        </span>
        <span aria-hidden="true">·</span>
        <span>GPL-3.0</span>
      </footer>
    </>
  );
}

/** Playing against bots in this browser, saved after every move. */
function OfflineGame({ onOnline }: { onOnline: (code: string) => void }) {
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
        onStart={(setup: GameSetup, choice: BotChoice) => setService(new GameService({ setup, seed: newSeed(), bot: botsFor(setup.players, choice) }))}
        onResume={(record) => setService(GameService.fromRecord(record))}
        onOnline={onOnline}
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
