import { useSyncExternalStore } from 'react';
import { fourColourSuits, onSuitColours, setFourColourSuits } from '../game/suitColours.ts';

/** Switches between four-colour suits (clubs green, diamonds blue) and the classic red and black. */
export function SuitColoursToggle() {
  const on = useSyncExternalStore(onSuitColours, fourColourSuits);
  return (
    <button
      type="button"
      className="suit-colours-toggle"
      aria-pressed={on}
      aria-label="Four-colour suits"
      title={on ? 'Four-colour suits: clubs green, diamonds blue' : 'Classic red and black suits'}
      onClick={() => setFourColourSuits(!on)}
    >
      <span className="sct-club" aria-hidden="true">♣</span>
      <span className="sct-diamond" aria-hidden="true">♦</span>
    </button>
  );
}
