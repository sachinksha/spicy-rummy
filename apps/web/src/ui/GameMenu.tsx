// The game's one Menu: everything a player needs only now and then, so the game screen can stay
// clear. It also carries the site footer's links, since the footer isn't shown during a game.

import { useContext } from 'react';
import { IS_TOUCH } from '../game/useShortcuts.ts';
import { APP_VERSION, BUILD, track } from '../telemetry/index.ts';
import { Modal } from './Modal.tsx';
import { OpenSiteDialog, type SiteDialog } from './siteDialogs.ts';
import { REPO_URL } from './projects.ts';

type GameMenuProps = {
  onClose: () => void;
  onRules: () => void;
  onSettings: () => void;
  onKeys: () => void;
  /** Online, for the host: see who is here and remove someone. */
  onPlayers?: (() => void) | undefined;
  onLeave: () => void;
  leaveLabel: string;
  /** What leaving keeps or throws away. */
  leaveDetail: string;
};

export function GameMenu({ onClose, onRules, onSettings, onKeys, onPlayers, onLeave, leaveLabel, leaveDetail }: GameMenuProps) {
  const openSite = useContext(OpenSiteDialog);
  // The menu goes away first, so the next dialog is never stacked on it.
  const go = (act: () => void) => () => {
    onClose();
    act();
  };
  const site = (dialog: SiteDialog) => go(() => openSite(dialog));
  return (
    <Modal title="Menu" onClose={onClose}>
      <div className="modal-body game-menu">
        <button type="button" onClick={go(onRules)}>
          Rules
        </button>
        <button type="button" onClick={go(onSettings)}>
          Settings
        </button>
        {!IS_TOUCH && (
          <button type="button" onClick={go(onKeys)}>
            Keyboard shortcuts
          </button>
        )}
        {onPlayers && (
          <button type="button" onClick={go(onPlayers)}>
            Players
            <small>Remove someone from the game</small>
          </button>
        )}
        <button type="button" onClick={site('report')}>
          Report a problem
        </button>
        <button type="button" className="danger" onClick={go(onLeave)}>
          {leaveLabel}
          <small>{leaveDetail}</small>
        </button>
        <p className="game-menu-links">
          <button type="button" className="link" onClick={site('projects')}>
            More by Sachin
          </button>
          <button type="button" className="link" onClick={site('privacy')}>
            Privacy
          </button>
          <a href={REPO_URL} target="_blank" rel="noopener noreferrer" onClick={() => track('link_click', { target: 'source', place: 'menu' })}>
            Source on GitHub
          </a>
          <span>GPL-3.0</span>
          <span title={`Build ${BUILD}`}>v{APP_VERSION}</span>
        </p>
      </div>
    </Modal>
  );
}
