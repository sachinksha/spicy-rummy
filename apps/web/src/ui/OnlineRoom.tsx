// /r/CODE: join (or rejoin) a room, then the lobby, then the game: all over one RemoteGameService.

import { Logo } from './Logo.tsx';
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { isOnlineSite, ONLINE_URL, rememberRoom, savedName, savedToken, saveName, saveToken, socketUrl } from '../game/online.ts';
import { useOnlineSupport } from '../game/useOnlineSupport.ts';
import { useScreenAwake } from '../game/useScreenAwake.ts';
import { RemoteGameService } from '../game/RemoteGameService.ts';
import { GameScreen } from './GameScreen.tsx';
import { Lobby } from './Lobby.tsx';
import { PlayersDialog } from './PlayersDialog.tsx';
import { useScrollToTopOnChange } from './scrollToTop.ts';
import { absenceOf, AwayNotes, canCover, ConnectionBanner, Presence } from './Presence.tsx';
import { appLink, canOpenApp } from '../platform.ts';
import { gameIdFrom, setPageState } from '../telemetry/index.ts';
import type { GameInfo } from '../telemetry/gameEvents.ts';
import type { BotLevel } from '@spicy-rummy/bots';
import type { Seat } from '@spicy-rummy/engine';

/** A room link opened where no game server answers (the Vercel build) points to the same room on the online site. */
export function OnlineRoom({ code, onLeave, onPlaying }: { code: string; onLeave: () => void; /** Whether the game itself is on screen (not the join form or the lobby). */ onPlaying: (playing: boolean) => void }) {
  const [support, retry] = useOnlineSupport();
  if (support === null) {
    return (
      <div className="setup">
        <Brand />
        <p role="status">Connecting…</p>
      </div>
    );
  }
  if (!support.available) {
    const there = `${ONLINE_URL.replace(/\/$/, '')}/r/${code}`;
    return (
      <div className="setup">
        <Brand />
        {isOnlineSite() ? (
          <>
            <p role="alert">Can’t reach the game server to open room {code}. Check your connection.</p>
            <button type="button" className="primary" onClick={retry}>
              Try again
            </button>
          </>
        ) : (
          <>
            <p>Online rooms aren’t available on this site.</p>
            <a className="button primary" href={there}>
              Open room {code} on {new URL(ONLINE_URL).host}
            </a>
          </>
        )}
        <button type="button" onClick={onLeave}>
          Back to the start
        </button>
      </div>
    );
  }
  return <Room code={code} onLeave={onLeave} onPlaying={onPlaying} />;
}

function Brand() {
  return (
    <h1 className="brand">
      <Logo />
      Spicy Rummy
    </h1>
  );
}

function Room({ code, onLeave, onPlaying }: { code: string; onLeave: () => void; onPlaying: (playing: boolean) => void }) {
  // You have a seat here already if this browser kept a token; otherwise ask for a name first.
  const [client, setClient] = useState<RemoteGameService | null>(() => {
    const token = savedToken(code);
    return token ? connect(code, { token }) : null;
  });
  const forgetSeat = useCallback(() => {
    saveToken(code, null);
    rememberRoom(null);
  }, [code]);
  const [nameError, setNameError] = useState<string | null>(null);
  // The socket follows this screen: open while it's shown, closed when you leave. (StrictMode's
  // extra mount/unmount in development just closes and reopens it.)
  useEffect(() => {
    client?.start();
    return () => client?.stop();
  }, [client]);

  if (!client) {
    return (
      <NameForm
        code={code}
        error={nameError}
        onJoin={(name) => {
          setNameError(null);
          saveName(name);
          setClient(connect(code, { name }));
        }}
        onLeave={onLeave}
      />
    );
  }
  return (
    <Connected
      client={client}
      onLeave={onLeave}
      onPlaying={onPlaying}
      forgetSeat={forgetSeat}
      onBadToken={() => {
        // The room was reset or the link belongs to someone else's browser: join fresh.
        saveToken(code, null);
        setClient(null);
      }}
      onNameTaken={(message) => {
        setNameError(message);
        setClient(null);
      }}
    />
  );
}

function connect(code: string, as: { token: string } | { name: string }): RemoteGameService {
  return new RemoteGameService({ url: socketUrl(code), room: code, ...as, onToken: (token) => saveToken(code, token) });
}

function Connected({ client, onLeave, onPlaying, forgetSeat, onBadToken, onNameTaken }: { client: RemoteGameService; onLeave: () => void; onPlaying: (playing: boolean) => void; forgetSeat: () => void; onBadToken: () => void; onNameTaken: (message: string) => void }) {
  const status = useSyncExternalStore(client.subscribe, client.getStatus);
  const room = useSyncExternalStore(client.subscribe, client.getRoom);
  const error = useSyncExternalStore(client.subscribe, client.getError);
  const errorCode = useSyncExternalStore(client.subscribe, client.getErrorCode);
  const hasView = useSyncExternalStore(client.subscribe, () => client.hasView);
  const removed = useSyncExternalStore(client.subscribe, client.wasRemoved);
  const failed = status === 'failed';
  const inGame = hasView && !failed && room !== null;
  useEffect(() => {
    onPlaying(inGame);
    return () => onPlaying(false);
  }, [inGame, onPlaying]);
  // From the lobby into the game and back: start at the top of the page.
  useScrollToTopOnChange(hasView);

  // Analytics: one id per room and start, and which seats bots play (people covered by a bot, or removed, count as people).
  const roomCode = room?.code;
  const botsKey = room?.seats.map((s) => (s.kind === 'bot' && !s.removed ? s.bot : '')).join(',') ?? '';
  const startedAt = hasView ? client.startedAt : 0;
  const info = useMemo<GameInfo | undefined>(
    () =>
      roomCode && startedAt
        ? { mode: 'online', gameId: gameIdFrom(`${roomCode}/${startedAt}`), bots: botsKey.split(',').map((b) => (b ? (b as BotLevel) : null)) }
        : undefined,
    [roomCode, startedAt, botsKey],
  );
  useEffect(() => {
    if (room && !hasView) setPageState({ screen: 'lobby', mode: 'online' });
  }, [room, hasView]);

  // So the start screen can offer the way back if this page or app is closed, until the game is over.
  const finished = useSyncExternalStore(client.subscribe, () => client.hasView && client.getView().status === 'finished');
  useEffect(() => {
    if (roomCode) rememberRoom(finished ? null : roomCode);
  }, [roomCode, finished]);

  // A phone that sleeps loses its connection, and the others wait for it.
  useScreenAwake(room !== null && !finished && !failed && status !== 'replaced');

  // A phone back from sleep, or a network that came back: reconnect now, not at the next retry.
  useEffect(() => {
    const wake = () => {
      if (document.visibilityState === 'visible') client.wake();
    };
    document.addEventListener('visibilitychange', wake);
    window.addEventListener('online', wake);
    window.addEventListener('pageshow', wake);
    return () => {
      document.removeEventListener('visibilitychange', wake);
      window.removeEventListener('online', wake);
      window.removeEventListener('pageshow', wake);
    };
  }, [client]);

  useEffect(() => {
    if (removed) {
      // Say why, instead of asking for a name again; and the start screen has nothing to rejoin.
      forgetSeat();
      return;
    }
    if (failed && errorCode === 'bad-token') onBadToken();
    if (failed && errorCode === 'name-taken') onNameTaken(error ?? 'That name is taken.');
  }, [failed, removed, errorCode, error, onBadToken, onNameTaken, forgetSeat]);

  if (failed || !room) {
    return (
      <div className="setup">
        <Brand />
        <p role={failed ? 'alert' : 'status'}>{failed ? error ?? 'Disconnected.' : status === 'reconnecting' ? 'Can’t reach the game server. Retrying…' : status === 'replaced' ? 'This room is open in another tab or window.' : 'Connecting…'}</p>
        {status === 'replaced' && (
          <button type="button" className="primary" onClick={() => client.playHere()}>
            Play here instead
          </button>
        )}
        <button type="button" onClick={onLeave}>
          Back to the start
        </button>
      </div>
    );
  }

  if (!hasView) {
    return (
      <>
        <ConnectionBanner status={status} onPlayHere={() => client.playHere()} />
        <Lobby room={room} seat={client.seat} error={error} onSend={(m) => client.sendRoomMessage(m)} onLeave={onLeave} />
      </>
    );
  }

  const handToBot = (seat: Seat, level: BotLevel | null) => client.sendRoomMessage({ type: 'handToBot', seat, level });
  const isHost = room.seats[client.seat]?.host === true;
  return (
    <GameScreen
      key={client.startedAt}
      service={client}
      info={info}
      onNewGame={() => {
        client.leave();
        onLeave();
      }}
      online={{
        absence: (seat) => absenceOf(room.seats[seat]),
        ...(canCover(room, client.seat) ? { onCover: (seat: Seat) => handToBot(seat, 'medium') } : {}),
        renderNotes: (except) => <AwayNotes room={room} seat={client.seat} except={except} onHandToBot={handToBot} />,
        ...(isHost && room.seats.some((s) => s.kind === 'human' && !s.host) ? { renderPlayers: (onClose: () => void) => <PlayersDialog room={room} onRemove={(seat) => client.sendRoomMessage({ type: 'remove', seat })} onClose={onClose} /> } : {}),
      }}
      header={
        <>
          <ConnectionBanner status={status} onPlayHere={() => client.playHere()} />
          <Presence room={room} seat={client.seat} />
        </>
      }
    />
  );
}

function NameForm({ code, error, onJoin, onLeave }: { code: string; error: string | null; onJoin: (name: string) => void; onLeave: () => void }) {
  const [name, setName] = useState(savedName);
  const trimmed = name.trim();
  return (
    <form
      className="setup"
      onSubmit={(e) => {
        e.preventDefault();
        if (trimmed) onJoin(trimmed);
      }}
    >
      {canOpenApp() && (
        <div className="open-app">
          <a className="button" href={appLink(code, location.href)}>
            Open in the Spicy Rummy app
          </a>
          <small>If nothing happens, the app isn’t installed. You can play here instead.</small>
        </div>
      )}
      <h1>
        Join room <span className="room-code">{code}</span>
      </h1>
      <label className="name-field">
        Your name
        <input value={name} onChange={(e) => setName(e.target.value)} maxLength={24} autoComplete="nickname" autoFocus />
      </label>
      {error && <p role="alert">{error}</p>}
      <button type="submit" className="primary" disabled={!trimmed}>
        Join
      </button>
      <button type="button" onClick={onLeave}>
        Back
      </button>
    </form>
  );
}
