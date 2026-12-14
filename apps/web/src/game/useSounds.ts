// Which sound goes with what just happened. Reads the log and the view only, so it works the
// same offline and online, and replaying a saved game or reconnecting stays silent (only
// entries that arrive after the screen is up make a sound).

import type { PlayerView } from '@spicy-rummy/engine';
import type { LogEntry } from '@spicy-rummy/protocol';
import { useEffect, useRef } from 'react';
import { playSound, type SoundName } from './sound.ts';

/** The sound for one log entry. Exported for tests. */
export function soundFor(entry: LogEntry, after: PlayerView): SoundName | null {
  const a = entry.action;
  switch (a.type) {
    case 'draw':
      return a.from === 'stock' ? 'drawStock' : 'drawOpen';
    case 'undoDiscard': // the card comes back off the open pile
      return 'drawOpen';
    case 'discard':
      return 'discard';
    case 'seeWildJoker':
      return 'wild';
    case 'declare':
      return after.outcome?.kind === 'wrong-declaration' ? 'wrong' : 'declare';
    case 'drop':
      return 'drop';
    case 'requestRedeal':
    case 'nextDeal':
      return 'shuffle';
    case 'showHand':
      return null;
  }
}

/** How a deal or the game ended, from one seat's point of view: the jingle, and the effect on screen. */
export type EndMoment = Extract<SoundName, 'dealWon' | 'dealLost' | 'gameWon' | 'gameOver'>;

/** The jingle when a deal or the game ends, from this seat's point of view. */
export function endSound(before: PlayerView['status'], view: PlayerView): EndMoment | null {
  if (before === view.status) return null;
  if (view.status === 'finished') return view.winners?.includes(view.seat) ? 'gameWon' : 'gameOver';
  if (view.status === 'between-deals') {
    const o = view.history.at(-1)?.outcome;
    const won = (o?.kind === 'declared' || o?.kind === 'others-dropped') && o.winner === view.seat;
    return o?.kind === 'void' ? null : won ? 'dealWon' : 'dealLost';
  }
  return null;
}

/** The first deal is dealt with the game itself, so no log entry announces it: shuffle when a game opens before any move. */
export const opensFreshGame = (view: PlayerView, log: readonly LogEntry[]): boolean => log.length === 0 && view.status === 'playing';

export function useSounds(view: PlayerView, log: readonly LogEntry[]): void {
  const seen = useRef(log.length);
  const opened = useRef(false);
  useEffect(() => {
    if (opened.current) return;
    opened.current = true;
    if (opensFreshGame(view, log)) playSound('shuffle');
  }, [view, log]);
  const status = useRef(view.status);
  const myTurn = useRef(view.turn === view.seat && view.phase === 'draw');

  useEffect(() => {
    const fresh = log.slice(seen.current);
    seen.current = log.length;
    const sounds: SoundName[] = [];
    for (const entry of fresh) {
      const s = soundFor(entry, view);
      if (s) sounds.push(s);
    }
    const end = endSound(status.current, view);
    status.current = view.status;
    if (end) sounds.push(end);
    // A soft ping when play comes round to you (useful online, or after a slow bot).
    const nowMyTurn = view.status === 'playing' && view.turn === view.seat && view.phase === 'draw';
    if (nowMyTurn && !myTurn.current && fresh.length > 0 && !end) sounds.push('turn');
    myTurn.current = nowMyTurn;
    // Several moves can arrive at once (a reconnect catch-up): play the last two at most.
    sounds.slice(-2).forEach((s, i) => setTimeout(() => playSound(s), i * 140));
  }, [log, view]);
}
