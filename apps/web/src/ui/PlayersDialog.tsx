// The host's list of the other people in an online game, for putting someone out for good. It lives
// in the Menu, away from the cards, because it can't be undone. (Letting a bot play for someone who
// lost their connection is different: they get the seat back. That button is next to the table.)

import type { Seat } from '@spicy-rummy/engine';
import type { RoomInfo } from '@spicy-rummy/protocol';
import { Modal } from './Modal.tsx';
import { absenceOf } from './Presence.tsx';

export function PlayersDialog({ room, onRemove, onClose }: { room: RoomInfo; onRemove: (seat: Seat) => void; onClose: () => void }) {
  return (
    <Modal title="Players" onClose={onClose}>
      <div className="modal-body">
        <p>A removed player can’t come back. A bot takes their cards and score, and plays the rest of the game.</p>
        <ul className="lobby-seats">
          {room.seats.map((s) => {
            if (s.kind !== 'human' || s.host) return null;
            const state = absenceOf(s) ?? (s.bot ? 'bot playing' : null);
            return (
              <li key={s.seat} className="lobby-seat">
                <span className={`dot ${s.connected ? 'on' : 'off'}`} aria-hidden="true" />
                <span className="lobby-name">
                  {s.name}
                  {state && <span className="tag">{state}</span>}
                </span>
                <button
                  type="button"
                  className="lobby-remove"
                  aria-label={`Remove ${s.name}`}
                  onClick={() => {
                    if (!confirm(`Remove ${s.name}? A bot plays the rest of the game for them. They can’t come back.`)) return;
                    onRemove(s.seat);
                    onClose();
                  }}
                >
                  Remove
                </button>
              </li>
            );
          })}
        </ul>
      </div>
    </Modal>
  );
}
