import { Modal } from './Modal.tsx';

/** Every key the game answers to, in the order a turn uses them. */
export const SHORTCUTS: readonly { keys: readonly string[][]; what: string }[] = [
  { keys: [['←'], ['→']], what: 'Move between cards' },
  { keys: [['↑'], ['↓']], what: 'Jump to the group before or after' },
  { keys: [['Home'], ['End']], what: 'First or last card' },
  { keys: [['Space'], ['Enter']], what: 'Select or unselect the card' },
  { keys: [['Esc']], what: 'Unselect all' },
  { keys: [['S']], what: 'Draw from the stock' },
  { keys: [['O']], what: 'Take the open card' },
  { keys: [['G']], what: 'Make a new group' },
  { keys: [['1'], ['9']], what: 'Add to group 1–9' },
  { keys: [['Shift', '←'], ['Shift', '→']], what: 'Slide the card along, into the next group at either end' },
  { keys: [['U']], what: 'Take out of its group' },
  { keys: [['Shift', 'U']], what: 'Break up the whole group' },
  { keys: [['A']], what: 'Auto-arrange' },
  { keys: [['X'], ['Delete']], what: 'Discard' },
  { keys: [['Z']], what: 'Undo discard' },
  { keys: [['D']], what: 'Declare, or show your hand after someone declares' },
  { keys: [['W']], what: 'See the wild joker' },
  { keys: [['Q']], what: 'Drop out of the deal' },
  { keys: [['R']], what: 'Ask for a redeal (three doubles)' },
  { keys: [['V']], what: 'View all discards' },
  { keys: [['F']], what: 'Out of the deal against bots: skip to the result' },
  { keys: [['?']], what: 'This list' },
  { keys: [['N'], ['Enter']], what: 'After a deal: next deal, or a new game at the end' },
];

export function ShortcutsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal title="Keyboard shortcuts" onClose={onClose}>
      <p className="shortcuts-note">Group, take out and discard act on the selected cards, or on the card under the cursor when nothing is selected.</p>
      <dl className="shortcuts">
        {SHORTCUTS.map(({ keys, what }) => (
          <div key={what}>
            <dt>
              {keys.map((combo, i) => (
                <span key={combo.join('+')}>
                  {i > 0 && (keys.length === 2 && combo[0] === '9' ? '–' : ' ')}
                  {combo.map((k, j) => (
                    <span key={k}>
                      {j > 0 && '+'}
                      <kbd>{k}</kbd>
                    </span>
                  ))}
                </span>
              ))}
            </dt>
            <dd>{what}</dd>
          </div>
        ))}
      </dl>
    </Modal>
  );
}
