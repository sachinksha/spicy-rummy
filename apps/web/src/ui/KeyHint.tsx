import { useCallback, useState } from 'react';
import { readStored, writeStored } from '../game/localKeys.ts';
import { IS_TOUCH } from '../game/useShortcuts.ts';

/**
 * The key for a button, printed on it so players find out the game takes keys. Only where
 * there is a keyboard; hidden from screen readers, which get aria-keyshortcuts instead.
 */
export function KeyHint({ k }: { k: string }) {
  if (IS_TOUCH) return null;
  return (
    <kbd className="key-hint" aria-hidden="true">
      {k}
    </kbd>
  );
}

const TIP_KEY = 'keys-tip';

function tipWanted(): boolean {
  if (IS_TOUCH) return false;
  try {
    return readStored(TIP_KEY) !== 'done';
  } catch {
    return true;
  }
}

/**
 * The one-line tip for the keys no button shows (moving between cards, selecting). Shown on
 * devices with a keyboard until the player closes it or moves through the hand by key.
 */
export function useKeysTip(): { shown: boolean; done: () => void } {
  const [shown, setShown] = useState(tipWanted);
  const done = useCallback(() => {
    setShown(false);
    try {
      writeStored(TIP_KEY, 'done');
    } catch {
      // Storage blocked: the tip comes back next visit.
    }
  }, []);
  return { shown, done };
}

export function KeysTip({ onClose }: { onClose: () => void }) {
  return (
    <p className="keys-tip">
      <span>
        <kbd>←</kbd> <kbd>→</kbd> pick a card · <kbd>Space</kbd> select · <kbd>?</kbd> all keys
      </span>
      <button type="button" className="link" onClick={onClose} aria-label="Hide keyboard tip">
        ×
      </button>
    </p>
  );
}
