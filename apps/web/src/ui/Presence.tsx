// During an online game: a banner while reconnecting, who's connected, and (for the host)
// letting a bot play for someone who has gone away. There are no time limits (no one is
// removed automatically), so this is how a table keeps going.

import type { BotLevel } from '@spicy-rummy/bots';
import type { Seat } from '@spicy-rummy/engine';
import type { RoomInfo } from '@spicy-rummy/protocol';
import type { ConnectionStatus } from '../game/RemoteGameService.ts';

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

export function Presence({ room, seat, onHandToBot }: { room: RoomInfo; seat: Seat; onHandToBot: (seat: Seat, level: BotLevel | null) => void }) {
  const isHost = room.seats[seat]?.host === true;
  return (
    <ul className="presence" aria-label="Players">
      {room.seats.map((s) => (
        <li key={s.seat}>
          <span className={`dot ${s.connected ? 'on' : 'off'}`} aria-hidden="true" />
          {s.seat === seat ? 'You' : s.name}
          {s.kind === 'human' && s.bot && <span className="tag level">bot playing</span>}
          {!s.connected && s.kind === 'human' && <span className="sr-only"> (offline)</span>}
          {isHost && s.kind === 'human' && s.seat !== seat && (s.bot ? (
            <button type="button" className="link" onClick={() => onHandToBot(s.seat, null)}>
              Give seat back
            </button>
          ) : (
            !s.connected && (
              <button type="button" className="link" onClick={() => onHandToBot(s.seat, 'medium')}>
                Let a bot play
              </button>
            )
          ))}
        </li>
      ))}
    </ul>
  );
}
