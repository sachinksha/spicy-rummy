// Turns an accepted action into a line for the game log (P5) and the screen-reader
// announcement. Only public information: a stock draw never names the card. Runs wherever
// the game state lives: in the browser offline, on the server online.

import { cardLabel, type Card, type CardId, type GameAction, type GameState, type Seat } from '@spicy-rummy/engine';

export const seatName = (seat: Seat, humanSeat = 0): string => (seat === humanSeat ? 'You' : `Bot ${seat}`);

/** How to name each seat in log lines: "You"/"Bot 2" offline, player names online. */
export type SeatNamer = (seat: Seat) => string;

/** A log entry: one accepted action, when it was accepted, and its line of text (P5). */
export type LogEntry = {
  readonly seq: number;
  /** ms since epoch, stamped when the action was accepted. The engine never reads the clock. */
  readonly at: number;
  readonly action: GameAction;
  readonly text: string;
};

const findCard = (game: GameState, id: CardId): Card | undefined =>
  [...game.deal.hands.flat(), ...game.deal.openPile].find((c) => c.id === id);

export function describeAction(before: GameState, action: GameAction, after: GameState, nameOf: SeatNamer = (s) => seatName(s)): string {
  if (action.type === 'nextDeal') {
    const replay = after.dealIndex === before.dealIndex;
    return `Deal ${after.dealIndex + 1} of ${after.setup.deals}${replay ? ' replayed' : ''} started; ${nameOf(after.dealer)} dealt`;
  }

  const who = nameOf(action.player);
  switch (action.type) {
    case 'draw': {
      if (action.from === 'stock') return after.deal.reshuffles > before.deal.reshuffles ? `${who} drew from the stock after it was reshuffled` : `${who} drew from the stock`;
      const card = before.deal.openPile.at(-1);
      return `${who} took ${card ? cardLabel(card) : 'a card'} from the open pile`;
    }
    case 'discard': {
      const card = findCard(before, action.card);
      return `${who} discarded ${card ? cardLabel(card) : 'a card'}`;
    }
    case 'undoDiscard':
      return `${who} took back the discard`;
    case 'seeWildJoker':
      return `${who} looked at the wild joker`;
    case 'requestRedeal':
      return `${who} asked for a redeal with three doubles`;
    case 'drop': {
      const kind = after.deal.dropped[action.player];
      const text = `${who} dropped (${kind === 'first' ? 'first drop, 20' : 'middle drop, 40'})`;
      return after.deal.outcome?.kind === 'others-dropped' ? `${text}; ${nameOf(after.deal.outcome.winner)} won the deal` : text;
    }
    case 'declare':
      return after.deal.outcome?.kind === 'wrong-declaration' ? `${who} made a wrong declaration` : `${who} declared`;
    case 'showHand':
      return `${who} showed ${who === 'You' ? 'your' : 'their'} hand`;
  }
}
