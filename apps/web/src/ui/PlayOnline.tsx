// On the setup screen: create a room for friends (online, or on the same Wi-Fi), or join one by code.
// Only where a game server answers: a static build (Vercel) links to the online site instead.

import { useState } from 'react';
import { createRoom, findRoomLink, isOnlineSite, ONLINE_URL, roomExists } from '../game/online.ts';
import { useOnlineSupport } from '../game/useOnlineSupport.ts';

/** The free server's limits, shown under the room controls when hosted. Matches ROOM_TTL in apps/server/src/rooms.ts. */
export const FREE_SERVER_NOTE = 'Free server: rooms nobody is in are cleared after a day, a game left halfway after a week.';

const onlineHost = new URL(ONLINE_URL).host;

export function PlayOnline({ onOnline }: { onOnline: (code: string) => void }) {
  const [support, retry] = useOnlineSupport();
  if (support === null) {
    return (
      <fieldset className="play-online">
        <legend>Play with friends</legend>
        <p className="online-note" role="status">
          Checking for online play…
        </p>
      </fieldset>
    );
  }
  if (!support.available) {
    return (
      <fieldset className="play-online">
        <legend>Play with friends</legend>
        {isOnlineSite() ? (
          <p className="online-note" role="alert">
            Can’t reach the game server, which playing with friends needs. Check your connection.{' '}
            <button type="button" onClick={retry}>
              Try again
            </button>
          </p>
        ) : (
          <p className="online-note">
            Online rooms aren’t available on this site. <a href={ONLINE_URL}>Open the game on {onlineHost}</a> to create a room or join one by code.
            {import.meta.env.DEV && ' (Developing? Start the game server with npm run server.)'}
          </p>
        )}
      </fieldset>
    );
  }
  return <RoomControls onOnline={onOnline} hosted={support.hosted} />;
}

function RoomControls({ onOnline, hosted }: { onOnline: (code: string) => void; hosted: boolean }) {

  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async (task: () => Promise<void>) => {
    setBusy(true);
    setError(null);
    try {
      await task();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const create = () => run(async () => onOnline(await createRoom()));
  const join = () =>
    run(async () => {
      const wanted = code.trim().toUpperCase();
      if (!(await roomExists(wanted))) throw new Error(`There is no room ${wanted}. Check the code with the host.`);
      onOnline(wanted);
    });

  return (
    // Not a nested form (it sits inside the setup form), so Enter is handled by hand.
    <fieldset className="play-online">
      <legend>Play with friends</legend>
      <div className="online-row">
        <button type="button" className="primary" disabled={busy} onClick={create}>
          Create a room
        </button>
        <span className="online-or">or</span>
        <label className="sr-only" htmlFor="room-code">
          Room code or link
        </label>
        <input
          id="room-code"
          className="room-code-input"
          placeholder="Code or link"
          value={code}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          // A pasted link, or the whole message it came in, is as good as the code.
          onChange={(e) => setCode(findRoomLink(e.target.value) ?? e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 8).toUpperCase())}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              if (code.length >= 4) void join();
            }
          }}
        />
        <button type="button" disabled={busy || code.length < 4} onClick={join}>
          Join
        </button>
      </div>
      {error && (
        <p className="error" role="alert">
          {error}
        </p>
      )}
      {hosted && <p className="online-note">{FREE_SERVER_NOTE}</p>}
    </fieldset>
  );
}
