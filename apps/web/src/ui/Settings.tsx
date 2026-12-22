import { useCallback, useState, useSyncExternalStore } from 'react';
import { CARD_BACKS, cardBack, onCardBack, setCardBack } from '../game/cardBack.ts';
import { onSoundSetting, setSoundEnabled, soundEnabled, unlockAudio } from '../game/sound.ts';
import { Modal } from './Modal.tsx';

/** This device's display and sound preferences: sound effects and the design on the card backs. */
export function SettingsDialog({ onClose }: { onClose: () => void }) {
  const sound = useSyncExternalStore(onSoundSetting, soundEnabled);
  const back = useSyncExternalStore(onCardBack, cardBack);
  return (
    <Modal title="Settings" onClose={onClose}>
      <div className="modal-body settings">
        <label className="settings-switch">
          <input
            type="checkbox"
            checked={sound}
            onChange={(e) => {
              unlockAudio();
              setSoundEnabled(e.target.checked);
            }}
          />
          Sound effects
        </label>
        <fieldset className="settings-backs">
          <legend>Card back</legend>
          <div className="back-choices">
            {CARD_BACKS.map((b) => (
              <label key={b.id} className="back-choice">
                <input type="radio" name="card-back" checked={back === b.id} onChange={() => setCardBack(b.id)} />
                <span className="card back" data-back={b.id} aria-hidden="true" />
                <span className="back-name">{b.name}</span>
              </label>
            ))}
          </div>
        </fieldset>
        <p className="settings-note">Saved on this device.</p>
      </div>
    </Modal>
  );
}

/** The ⚙ button that opens the settings; the sound state shows on it so a muted game is obvious. */
export function SettingsButton() {
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const sound = useSyncExternalStore(onSoundSetting, soundEnabled);
  return (
    <>
      <button type="button" className="settings-button" onClick={() => setOpen(true)} aria-label={`Settings${sound ? '' : ', sound off'}`} title="Settings">
        <span aria-hidden="true">⚙</span>
        {!sound && <span className="settings-muted" aria-hidden="true">🔇</span>}
      </button>
      {open && <SettingsDialog onClose={close} />}
    </>
  );
}
