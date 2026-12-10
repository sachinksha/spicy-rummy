import { useSyncExternalStore } from 'react';
import { onSoundSetting, setSoundEnabled, soundEnabled, unlockAudio } from '../game/sound.ts';

/** The sound on/off switch. Also unlocks audio, which browsers keep suspended until a click. */
export function SoundToggle() {
  const on = useSyncExternalStore(onSoundSetting, soundEnabled);
  return (
    <button
      type="button"
      className="sound-toggle"
      aria-pressed={on}
      aria-label="Sound effects"
      title={on ? 'Sound on' : 'Sound off'}
      onClick={() => {
        unlockAudio();
        setSoundEnabled(!on);
      }}
    >
      {on ? '🔊' : '🔇'}
    </button>
  );
}
