// The online game client: the game lives on the server, and this class keeps a copy of
// this seat's view in step with it over a WebSocket. Architecture doc: "Milestone 8 plan".
//
// - Moves are sent with a clientSeq and resolve when the server answers (ack or reject).
//   Unanswered moves are sent again after a reconnect; the server answers a repeat with
//   the same result instead of applying it twice.
// - Every update carries a log seq. A gap means we missed something, so we say hello
//   again with the last seq we have and get caught up.
// - A dropped connection retries with growing pauses (0.5 s doubling to 8 s, with jitter),
//   and at once when the page comes back (wake()).
// - A heartbeat: a ping every HEARTBEAT_MS, answered by a pong. Hearing nothing for
//   SILENCE_MS means the link is dead even if the browser still calls the socket open
//   (a phone that slept, a network that changed), so we drop it and reconnect. Only once
//   the server has answered a ping on this connection: an older server never would.
// - A connection the server closed because a newer one took the seat (another tab) does
//   not reconnect by itself: the two tabs would take the seat from each other forever.
//   Its status is 'replaced' until the player picks "Play here instead" (playHere()).

import type { GameAction, PlayerView, Result, Seat } from '@spicy-rummy/engine';
import { CLOSE_REPLACED, HEARTBEAT_MS, PROTOCOL_VERSION, SILENCE_MS, type ClientMessage, type GameClient, type LogEntry, type RoomInfo, type ServerMessage } from '@spicy-rummy/protocol';

/** The part of WebSocket this class uses, so tests can pass a fake. */
export type SocketLike = {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event?: { code?: number }) => void) | null;
};

type ErrorCode = Extract<ServerMessage, { type: 'error' }>['code'];

/** 'replaced': another tab or device took this seat; this one waits for playHere(). */
export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'replaced' | 'failed';

export type RemoteOptions = {
  readonly url: string;
  readonly room: string;
  /** Your name when joining for the first time. */
  readonly name?: string;
  /** Your seat token from an earlier visit (kept in localStorage by the caller). */
  readonly token?: string;
  /** Called when the server hands out a token, so the caller can keep it. */
  readonly onToken?: (token: string) => void;
  readonly connect?: (url: string) => SocketLike;
  readonly schedule?: (fn: () => void, ms: number) => unknown;
  readonly cancel?: (handle: unknown) => void;
  readonly random?: () => number;
  /** Repeating timer for the heartbeat (swappable in tests). */
  readonly every?: (fn: () => void, ms: number) => unknown;
  readonly stopEvery?: (handle: unknown) => void;
  readonly now?: () => number;
};

/** After waking, how long to wait for any answer before calling the link dead. */
export const WAKE_CHECK_MS = 3_000;

type Pending = { readonly message: ClientMessage; readonly resolve: (result: Result<void>) => void };

export class RemoteGameService implements GameClient {
  #socket: SocketLike | null = null;
  #status: ConnectionStatus = 'connecting';
  #error: string | null = null;
  #errorCode: ErrorCode | null = null;
  #removed = false;
  #seat: Seat = 0;
  #token: string | undefined;
  #room: RoomInfo | null = null;
  #view: PlayerView | null = null;
  #log: LogEntry[] = [];
  #startedAt = 0;
  #clientSeq = 0;
  #pending = new Map<number, Pending>();
  #attempt = 0;
  #retry: unknown = null;
  #disposed = false;
  #beat: unknown = null;
  /** When we last heard anything from the server on this connection. */
  #heardAt = 0;
  /** The server answered a ping on this connection, so silence means something. */
  #pongs = false;
  #listeners = new Set<() => void>();
  readonly #opts: Required<Omit<RemoteOptions, 'name' | 'token' | 'onToken'>> & Pick<RemoteOptions, 'name' | 'onToken'>;

  constructor({ token, ...options }: RemoteOptions) {
    this.#opts = {
      connect: (url) => new WebSocket(url) as unknown as SocketLike,
      schedule: (fn, ms) => setTimeout(fn, ms),
      cancel: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
      random: Math.random,
      every: (fn, ms) => setInterval(fn, ms),
      stopEvery: (handle) => clearInterval(handle as ReturnType<typeof setInterval>),
      now: () => Date.now(),
      ...options,
    };
    this.#token = token;
  }

  /** Open the connection (and keep reconnecting) until stop(). Safe to call twice. */
  start(): void {
    if (!this.#disposed && (this.#socket || this.#retry !== null)) return;
    this.#disposed = false;
    this.#status = 'connecting';
    this.#open();
  }

  /** Close the connection and stop retrying. start() picks up again, with the same seat and log. */
  stop(): void {
    this.#disposed = true;
    this.#stopBeat();
    if (this.#retry !== null) this.#opts.cancel(this.#retry);
    this.#retry = null;
    const socket = this.#socket;
    this.#socket = null;
    socket?.close();
  }

  /** After 'replaced': take the seat back for this tab (the other one becomes 'replaced'). */
  playHere(): void {
    if (this.#status !== 'replaced' || this.#disposed) return;
    this.#attempt = 0;
    this.#setStatus('connecting');
    this.#open();
  }

  /**
   * The page is visible again, or the network is back: a phone that slept may have
   * waited out a long retry pause, so try now instead of waiting for the timer.
   */
  wake(): void {
    if (this.#disposed) return;
    if (this.#status === 'open' && this.#pongs) {
      // The socket may have died while the page slept: ask, and give it a moment to answer.
      const asked = this.#opts.now();
      const socket = this.#socket;
      this.#send({ type: 'ping' });
      this.#opts.schedule(() => {
        if (this.#socket === socket && this.#heardAt < asked) this.#dead();
      }, WAKE_CHECK_MS);
      return;
    }
    if (this.#status !== 'reconnecting' || this.#retry === null) return;
    this.#opts.cancel(this.#retry);
    this.#retry = null;
    this.#open();
  }

  // ---- GameClient ----

  get seat(): Seat {
    return this.#seat;
  }

  get startedAt(): number {
    return this.#startedAt;
  }

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Only call once the game has started (`hasView`); the lobby reads `getRoom()` instead. */
  getView = (): PlayerView => {
    if (!this.#view) throw new Error('No game view yet: the game has not started');
    return this.#view;
  };

  getLog = (): readonly LogEntry[] => this.#log;

  nameOf = (seat: Seat): string => {
    if (seat === this.#seat) return 'You';
    return this.#room?.seats[seat]?.name ?? `Seat ${seat + 1}`;
  };

  botLabel = (seat: Seat): string | null => {
    const level = this.#room?.seats[seat]?.bot;
    return level ? level[0]!.toUpperCase() + level.slice(1) : null;
  };

  dispatch(action: GameAction): Promise<Result<void>> {
    return new Promise((resolve) => {
      const clientSeq = ++this.#clientSeq;
      const message: ClientMessage = { type: 'act', action, clientSeq };
      this.#pending.set(clientSeq, { message, resolve });
      if (this.#status === 'open') this.#send(message);
    });
  }

  dispose(): void {
    this.stop();
    this.#listeners.clear();
  }

  // ---- Lobby and connection, for the room screens ----

  get hasView(): boolean {
    return this.#view !== null;
  }

  getRoom = (): RoomInfo | null => this.#room;

  getStatus = (): ConnectionStatus => this.#status;

  /** The last error from the server (unknown room, room full…), for the lobby to show. */
  getError = (): string | null => this.#error;

  /** Why the last error happened, e.g. 'bad-token' when this browser's seat link no longer works. */
  getErrorCode = (): ErrorCode | null => this.#errorCode;

  /** The host removed you from this room: your seat is gone for good. */
  wasRemoved = (): boolean => this.#removed;

  /** Lobby and table messages: configure, setBot, start, handToBot, remove. */
  sendRoomMessage(message: Exclude<ClientMessage, { type: 'hello' | 'act' | 'ping' | 'leave' }>): void {
    this.#send(message);
  }

  /** Tell the others you are leaving on purpose. Call just before stop(); your seat and token still work. */
  leave(): void {
    if (this.#status === 'open' && this.#view) this.#send({ type: 'leave' });
  }

  // ---- internals ----

  #open(): void {
    const socket = this.#opts.connect(this.#opts.url);
    this.#socket = socket;
    socket.onopen = () => {
      this.#attempt = 0;
      this.#heardAt = this.#opts.now();
      this.#pongs = false;
      this.#startBeat(socket);
      this.#hello();
    };
    socket.onmessage = (event) => {
      if (this.#socket !== socket) return;
      this.#heardAt = this.#opts.now();
      if (typeof event.data !== 'string') return;
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      this.#receive(message);
    };
    socket.onclose = (event) => {
      if (this.#socket !== socket || this.#disposed) return;
      this.#socket = null;
      this.#stopBeat();
      if (this.#status === 'failed') return;
      if (event?.code === CLOSE_REPLACED) return this.#setStatus('replaced');
      this.#retryLater();
    };
  }

  #retryLater(): void {
    this.#setStatus('reconnecting');
    const delay = Math.min(8000, 500 * 2 ** this.#attempt) * (0.75 + this.#opts.random() * 0.5);
    this.#attempt += 1;
    this.#retry = this.#opts.schedule(() => {
      this.#retry = null;
      if (!this.#disposed) this.#open();
    }, delay);
  }

  #startBeat(socket: SocketLike): void {
    this.#stopBeat();
    this.#beat = this.#opts.every(() => {
      if (this.#socket !== socket) return this.#stopBeat();
      if (this.#pongs && this.#opts.now() - this.#heardAt > SILENCE_MS) return this.#dead();
      this.#send({ type: 'ping' });
    }, HEARTBEAT_MS);
  }

  #stopBeat(): void {
    if (this.#beat !== null) this.#opts.stopEvery(this.#beat);
    this.#beat = null;
  }

  /** The link is dead though the socket may not know it yet: let it go and reconnect now. */
  #dead(): void {
    const socket = this.#socket;
    if (!socket || this.#disposed) return;
    this.#socket = null;
    this.#stopBeat();
    socket.onopen = socket.onmessage = socket.onclose = null;
    socket.close();
    this.#setStatus('reconnecting');
    this.#open();
  }

  #hello(): void {
    const lastSeq = this.#log.at(-1)?.seq ?? 0;
    this.#send({
      type: 'hello',
      version: PROTOCOL_VERSION,
      room: this.#opts.room,
      lastSeq,
      ...(this.#token ? { token: this.#token } : this.#opts.name ? { name: this.#opts.name } : {}),
    });
  }

  #send(message: ClientMessage): void {
    this.#socket?.send(JSON.stringify(message));
  }

  #receive(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome': {
        this.#seat = message.seat;
        // After a page reload this instance starts at 0; continue after what the server has seen.
        this.#clientSeq = Math.max(this.#clientSeq, message.lastClientSeq);
        if (message.token !== this.#token) {
          this.#token = message.token;
          this.#opts.onToken?.(message.token);
        }
        this.#room = message.room;
        this.#view = message.view;
        if (message.startedAt !== null) this.#startedAt = message.startedAt;
        // The server sends what we missed since lastSeq; keep what we already had.
        const have = this.#log.at(-1)?.seq ?? 0;
        this.#log = [...this.#log, ...message.log.filter((e) => e.seq > have)];
        this.#error = null;
        this.#errorCode = null;
        this.#setStatus('open');
        // Moves we sent before the connection dropped go again; the server won't apply one twice.
        for (const { message: pending } of this.#pending.values()) this.#send(pending);
        return;
      }
      case 'room':
        this.#room = message.room;
        this.#seat = message.seat;
        return this.#changed();
      case 'started':
        this.#view = message.view;
        this.#startedAt = message.startedAt;
        this.#log = [];
        return this.#changed();
      case 'update': {
        const have = this.#log.at(-1)?.seq ?? 0;
        if (message.entry.seq <= have) return; // already have it (a repeat after reconnect)
        if (message.entry.seq !== have + 1) return this.#hello(); // missed something: catch up
        this.#log = [...this.#log, message.entry];
        this.#view = message.view;
        return this.#changed();
      }
      case 'ack':
      case 'reject': {
        const pending = this.#pending.get(message.clientSeq);
        if (!pending) return;
        this.#pending.delete(message.clientSeq);
        pending.resolve(message.type === 'ack' ? { ok: true, value: undefined } : { ok: false, error: message.error });
        return;
      }
      case 'pong':
        this.#pongs = true;
        return;
      case 'error':
        this.#error = message.message;
        this.#errorCode = message.code;
        this.#removed = message.removed === true;
        // These won't fix themselves by retrying.
        if (message.code === 'no-room' || message.code === 'room-full' || message.code === 'version' || message.code === 'bad-token' || message.code === 'name-taken') {
          this.#setStatus('failed');
          this.#socket?.close();
        } else {
          this.#changed();
        }
        return;
    }
  }

  #setStatus(status: ConnectionStatus): void {
    this.#status = status;
    this.#changed();
  }

  #changed(): void {
    for (const listener of this.#listeners) listener();
  }
}
