// During an online game: who's here, what the connection is doing, and letting a bot play for
// someone who has gone away. There are no time limits (no one is removed automatically), so this
// is how a table keeps going. None of it moves the table or the cards when it changes: the row
// of players keeps its size, the connection banner lies over that row, and the notes come below
// the hand.

import type { BotLevel } from '@spicy-rummy/bots';
import type { Seat } from '@spicy-rummy/engine';
import type { RoomInfo, SeatInfo } from '@spicy-rummy/protocol';
import type { ConnectionStatus } from '../game/RemoteGameService.ts';

/** How someone is away: they chose to leave, or their connection dropped. Null: here, or a bot plays for them. */
export type Absence = 'left' | 'offline';

const isAway = (s: SeatInfo) => s.kind === 'human' && !s.connected;
export const absenceOf = (s: SeatInfo | undefined): Absence | null => (!s || !isAway(s) || s.bot ? null : s.left ? 'left' : 'offline');
export const absenceText = (name: string | null, absence: Absence) => `${name} ${absence === 'left' ? 'left the game' : 'lost connection'}.`;

/** Who may let a bot play for someone away: the host, or anyone while the host is away (the server checks too). */
export function canCover(room: RoomInfo, seat: Seat): boolean {
  const host = room.seats.find((s) => s.host);
  return host === undefined || host.seat === seat || isAway(host);
}

export function ConnectionBanner({ status, onPlayHere }: { status: ConnectionStatus; onPlayHere: () => void }) {
  if (status === 'open') return null;
  if (status === 'replaced') {
    return (
      <div className="conn-banner" role="alert">
        This game is open in another tab or window, and plays there now.{' '}
        <button type="button" onClick={onPlayHere}>
          Play here instead
        </button>
      </div>
    );
  }
  return (
    <div className="conn-banner" role="status">
      {status === 'failed' ? 'Disconnected from the game.' : 'Reconnecting… your seat is kept.'}
    </div>
  );
}

/** One row of players, always the same height, so someone leaving or dropping out never moves the table. */
export function Presence({ room, seat }: { room: RoomInfo; seat: Seat }) {
  return (
    <ul className="presence" aria-label="Players">
      {room.seats.map((s) => {
        const absence = absenceOf(s);
        const state = absence ?? ((s.kind === 'human' && s.bot) || s.removed ? 'bot' : null);
        return (
          <li key={s.seat} className={state ? 'away' : undefined}>
            <span className={`dot ${s.connected ? 'on' : 'off'}`} aria-hidden="true" />
            <span className="presence-name">{s.seat === seat ? 'You' : s.name}</span>
            {state && <span className="presence-state">{state}</span>}
          </li>
        );
      })}
    </ul>
  );
}

/** Below the hand: who is away, with the button that lets a bot play, and which seats a bot is covering. */
export function AwayNotes({ room, seat, except, onHandToBot }: {
  room: RoomInfo;
  seat: Seat;
  /** The player the turn line already says is away. */
  except: Seat | null;
  onHandToBot: (seat: Seat, level: BotLevel | null) => void;
}) {
  const isHost = room.seats[seat]?.host === true;
  return (
    <div className="away-notes" aria-live="polite">
      {room.seats.map((s) => {
        if (s.removed) return <p key={s.seat}>The host removed {s.name}. A bot plays the rest of the game.</p>;
        if (s.kind !== 'human' || s.seat === seat || s.seat === except) return null;
        const absence = absenceOf(s);
        if (absence) {
          return (
            <p key={s.seat}>
              {absenceText(s.name, absence)}{' '}
              {canCover(room, seat) ? (
                <button type="button" onClick={() => onHandToBot(s.seat, 'medium')}>
                  Let a bot play
                </button>
              ) : (
                'The host can let a bot play.'
              )}
            </p>
          );
        }
        if (!s.bot) return null;
        return (
          <p key={s.seat}>
            A bot is playing for {s.name}
            {s.connected ? '.' : ' until they come back.'}{' '}
            {isHost && (
              <button type="button" onClick={() => onHandToBot(s.seat, null)}>
                Give seat back
              </button>
            )}
          </p>
        );
      })}
    </div>
  );
}
