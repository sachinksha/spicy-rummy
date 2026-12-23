import { BOTS, type BotLevel } from '@spicy-rummy/bots';
import type { GameSetup } from '@spicy-rummy/engine';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { GameService } from './game/GameService.ts';
import type { GameRecord } from './game/record.ts';
import { loadSavedGame, saveGame } from './game/storage.ts';
import { ROOM_PATH } from './game/online.ts';
import { useRoute } from './game/useRoute.ts';
import { GameScreen } from './ui/GameScreen.tsx';
import { OnlineRoom } from './ui/OnlineRoom.tsx';
import { SetupScreen, type BotChoice } from './ui/SetupScreen.tsx';
import { newSeed } from './game/seed.ts';
import { APP_VERSION, BUILD, gameIdFrom, track, withRef } from './telemetry/index.ts';
import { MoreProjects } from './ui/MoreProjects.tsx';
import { SupportDialog } from './ui/SupportDialog.tsx';
import { supportAvailable, supportFor } from './ui/support.ts';
import { REPO_URL } from './ui/projects.ts';
import { OpenSiteDialog, type SiteDialog } from './ui/siteDialogs.ts';
import { useProjectList } from './ui/useProjectList.ts';
import { Modal } from './ui/Modal.tsx';
import { PrivacyDialog } from './ui/Privacy.tsx';
import { ReportDialog } from './ui/ReportProblem.tsx';
import { useScrollToTopOnChange } from './ui/scrollToTop.ts';
import type { GameInfo } from './telemetry/gameEvents.ts';

const MIXED: BotLevel[] = ['easy', 'medium', 'hard'];

/** Seat 0 is you; bots fill the rest. Mixed cycles easy, medium, hard. */
function botsFor(players: number, choice: BotChoice) {
  return Array.from({ length: players }, (_, seat) => BOTS[choice === 'mixed' ? MIXED[(seat - 1 + 3) % 3]! : choice]);
}

export function App() {
  const [path, navigate] = useRoute();
  const room = ROOM_PATH.exec(path)?.[1]?.toUpperCase();
  const [dialog, setDialog] = useState<SiteDialog | 'support' | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  // Support is a gift to the developer, never part of the game: it isn't offered while cards are dealt.
  // Nor is the footer: during a game its links are in the game's Menu.
  const [playing, setPlaying] = useState(false);
  const projects = useProjectList();
  const support = supportFor(projects, 'Spicy Rummy');
  const showSupport = supportAvailable(support) && !room && !playing;
  // Moving between screens (setup, a game, an online room) starts at the top of the page.
  useScrollToTopOnChange(room ? `room:${room}` : playing ? 'game' : 'setup');
  return (
    <OpenSiteDialog value={setDialog}>
      {room ? (
        <OnlineRoom key={room} code={room} onLeave={() => navigate('/')} onPlaying={setPlaying} />
      ) : (
        <OfflineGame onOnline={(code) => navigate(`/r/${code}`)} onPlaying={setPlaying} />
      )}
      {!playing && (
        <footer className="site-footer">
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: 'source', place: 'footer' })}>
            Source on GitHub
          </a>
          <span aria-hidden="true">·</span>
          <span>
            Made by{' '}
            <a href={withRef(projects.author.home)} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: 'home', place: 'footer' })}>
              {projects.author.name}
            </a>
          </span>
          <span aria-hidden="true">·</span>
          <span>GPL-3.0</span>
          {showSupport && (
            <>
              <span aria-hidden="true">·</span>
              <button type="button" className="link" onClick={() => setDialog('support')}>
                Support the developer
              </button>
            </>
          )}
          <span aria-hidden="true">·</span>
          <button type="button" className="link" onClick={() => setDialog('projects')}>
            More by Sachin
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" className="link" onClick={() => setDialog('report')}>
            Report a problem
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" className="link" onClick={() => setDialog('privacy')}>
            Privacy
          </button>
          <span aria-hidden="true">·</span>
          <span className="footer-version" title={`Build ${BUILD}`}>
            v{APP_VERSION}
          </span>
          <p className="site-footer-note">Free to play. No real money, no betting, no prizes: just a card game for fun.</p>
        </footer>
      )}
      {dialog === 'privacy' && <PrivacyDialog onClose={closeDialog} />}
      {dialog === 'report' && <ReportDialog onClose={closeDialog} />}
      {dialog === 'support' && showSupport && <SupportDialog config={support} onClose={closeDialog} />}
      {dialog === 'projects' && (
        <Modal title="More by Sachin" onClose={closeDialog}>
          <div className="modal-body">
            <MoreProjects place="footer" heading={false} />
          </div>
        </Modal>
      )}
    </OpenSiteDialog>
  );
}

/** Playing against bots in this browser, saved after every move. */
function OfflineGame({ onOnline, onPlaying }: { onOnline: (code: string) => void; onPlaying: (playing: boolean) => void }) {
  const [service, setService] = useState<GameService | null>(null);
  // Read once per visit to the setup screen; a finished game can't be resumed.
  const [saved, setSaved] = useState<GameRecord | null>(() => loadSavedGame());

  useEffect(() => onPlaying(service !== null), [service, onPlaying]);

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

  const info = useMemo<GameInfo | undefined>(
    () => (service ? { mode: 'bots', gameId: gameIdFrom(service.seed), bots: service.toRecord().bots } : undefined),
    [service],
  );

  if (!service) {
    return (
      <>
        <SetupScreen
          saved={saved}
          onStart={(setup: GameSetup, choice: BotChoice) => setService(new GameService({ setup, seed: newSeed(), bot: botsFor(setup.players, choice) }))}
          onResume={(record) => setService(GameService.fromRecord(record))}
          onOnline={onOnline}
        />
        <MoreProjects />
      </>
    );
  }
  return (
    <GameScreen
      key={service.startedAt}
      service={service}
      info={info}
      onNewGame={() => {
        setSaved(loadSavedGame());
        setService(null);
      }}
    />
  );
}
