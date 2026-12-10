// On the setup screen: create a room for friends on the same Wi-Fi, or join one by code.

import { useState } from 'react';
import { createRoom, roomExists } from '../game/online.ts';

export function PlayOnline({ onOnline }: { onOnline: (code: string) => void }) {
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
      <legend>Play with friends on your Wi-Fi</legend>
      <div className="online-row">
        <button type="button" className="primary" disabled={busy} onClick={create}>
          Create a room
        </button>
        <span className="online-or">or</span>
        <label className="sr-only" htmlFor="room-code">
          Room code
        </label>
        <input
          id="room-code"
          className="room-code-input"
          placeholder="Room code"
          value={code}
          maxLength={8}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          onChange={(e) => setCode(e.target.value.replace(/[^a-z0-9]/gi, '').toUpperCase())}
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
    </fieldset>
  );
}
