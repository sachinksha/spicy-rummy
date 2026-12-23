// On the setup screen: the way back to an online room this device still has a seat in, for when
// the page or the app was closed (or Android shut it down in the background) and the link isn't at hand.

import { useEffect, useState } from 'react';
import { lastRoom, rememberRoom, roomExists } from '../game/online.ts';

export function RejoinRoom({ onOnline }: { onOnline: (code: string) => void }) {
  const [code, setCode] = useState(lastRoom);
  const [found, setFound] = useState(false);
  useEffect(() => {
    if (!code) return;
    let live = true;
    // Rooms are cleared some time after the last person leaves, so ask before offering it.
    roomExists(code).then(
      (exists) => {
        if (!live) return;
        if (!exists) rememberRoom(null);
        setFound(exists);
      },
      () => {}, // no connection: say nothing, and ask again next time
    );
    return () => {
      live = false;
    };
  }, [code]);
  if (!code || !found) return null;
  return (
    <div className="resume">
      <div>
        <strong>Online game</strong>
        <small>You have a seat in room {code}</small>
      </div>
      <button
        type="button"
        onClick={() => {
          rememberRoom(null);
          setCode(null);
        }}
      >
        Dismiss
      </button>
      <button type="button" className="primary" onClick={() => onOnline(code)}>
        Rejoin
      </button>
    </div>
  );
}
