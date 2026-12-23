// Before the game: who's here, the settings, and (for the host) seating bots and starting.

import type { BotLevel } from '@spicy-rummy/bots';
import type { Seat } from '@spicy-rummy/engine';
import type { ClientMessage, RoomInfo, SeatInfo } from '@spicy-rummy/protocol';
import { useEffect, useState } from 'react';
import { lanAddresses, shareLink } from '../game/online.ts';
import { canShare, share } from '../platform.ts';
import { DealPlan } from './DealPlan.tsx';
import { describeSetup, GameSettings } from './GameSettings.tsx';
import { RulesButton } from './Rules.tsx';

type RoomMessage = Exclude<ClientMessage, { type: 'hello' | 'act' | 'ping' | 'leave' }>;

export function Lobby({ room, seat, error, onSend, onLeave }: { room: RoomInfo; seat: Seat; error: string | null; onSend: (m: RoomMessage) => void; onLeave: () => void }) {
  const isHost = room.seats[seat]?.host === true;
  const people = room.seats.filter((s) => s.kind === 'human').length;
  const ready = room.seats.every((s) => s.kind !== 'empty');
  const [lan, setLan] = useState<string[]>([]);
  const [copied, setCopied] = useState(false);
  useEffect(() => {
    void lanAddresses().then(setLan);
  }, []);
  const link = shareLink(room.code, lan);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // No clipboard (plain http on another device): the link is on screen to type or select.
    }
  };

  const remove = (s: SeatInfo) => {
    if (confirm(`Remove ${s.name}? A bot takes the seat. To let someone else in, set that seat to “Waiting for a friend”.`)) onSend({ type: 'remove', seat: s.seat });
  };

  return (
    <div className="setup lobby">
      <div className="lobby-head">
        <h1>
          Room <span className="room-code">{room.code}</span>
        </h1>
        <div className="lobby-actions">
          <RulesButton />
          <button type="button" onClick={onLeave}>
            Leave
          </button>
        </div>
      </div>

      <div className="share">
        <p>Friends open this link, or enter the code on the start screen:</p>
        <div className="share-row">
          <code className="share-link">{link}</code>
          <button type="button" onClick={copy}>
            {copied ? 'Copied' : 'Copy link'}
          </button>
          {canShare() && (
            <button type="button" onClick={() => void share({ title: 'Join my Spicy Rummy game', url: link })}>
              Share
            </button>
          )}
        </div>
      </div>

      <fieldset>
        <legend>Seats, clockwise</legend>
        <ul className="lobby-seats">
          {room.seats.map((s) => (
            <li key={s.seat} className={`lobby-seat kind-${s.kind}`}>
              <span className={`dot ${s.connected ? 'on' : 'off'}`} aria-label={s.kind === 'empty' ? 'empty' : s.connected ? 'connected' : 'offline'} />
              <span className="lobby-name">
                {s.kind === 'empty' ? 'Empty seat' : s.name}
                {s.seat === seat && <span className="tag">you</span>}
                {s.host && <span className="tag">host</span>}
              </span>
              {isHost && s.kind !== 'human' ? (
                <select
                  aria-label={`Seat ${s.seat + 1}`}
                  value={s.bot ?? ''}
                  onChange={(e) => onSend({ type: 'setBot', seat: s.seat, level: (e.target.value || null) as BotLevel | null })}
                >
                  <option value="">Waiting for a friend</option>
                  <option value="easy">Easy bot</option>
                  <option value="medium">Medium bot</option>
                  <option value="hard">Hard bot</option>
                </select>
              ) : isHost && !s.host ? (
                <button type="button" className="lobby-remove" aria-label={`Remove ${s.name}`} onClick={() => remove(s)}>
                  Remove
                </button>
              ) : (
                s.kind === 'bot' && <span className="tag level">{s.bot}</span>
              )}
            </li>
          ))}
        </ul>
      </fieldset>

      {isHost ? (
        <GameSettings idPrefix="lobby" setup={room.setup} minPlayers={Math.max(2, people)} playersLegend="Seats (people plus bots)" onChange={(setup) => onSend({ type: 'configure', setup })} />
      ) : (
        <p className="lobby-settings">{describeSetup(room.setup)}</p>
      )}
      <DealPlan setup={room.setup} />

      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {isHost ? (
        <button type="button" className="primary" disabled={!ready} onClick={() => onSend({ type: 'start' })}>
          {ready ? 'Start game' : 'Fill every seat to start'}
        </button>
      ) : (
        <p className="lobby-wait">Waiting for the host to start the game…</p>
      )}
    </div>
  );
}
