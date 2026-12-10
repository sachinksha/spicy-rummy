// Bots choose one action from what they can see. They never touch GameState,
// so a bot can't play with knowledge a human wouldn't have.

import { actsAsJoker, cardPoints, isPrintedJoker, type Card, type GameAction, type NormalCard, type PlayerView } from '@my-rummy/engine';
import { arrangeHand, findDeclaration } from './arrange.ts';

export interface Bot {
  readonly id: string;
  /** Returns the bot's move, or null when it has nothing to do right now. */
  choose(view: PlayerView): GameAction | null;
}

/**
 * Placeholder bot for milestone 4: looks at the wild joker when it can, declares when the
 * greedy arranger finds a win, takes the open card only if it helps, and discards its least
 * connected, highest-value card. Milestone 5 replaces it with easy/medium/hard bots.
 */
export const simpleBot: Bot = {
  id: 'simple',
  choose(view) {
    const { seat, legal, hand, meldContext: ctx } = view;

    // R24: show the best arrangement after someone else declares.
    if (view.phase === 'showing') {
      if (view.declaration?.seat === seat || view.seats[seat]?.shownGroups) return null;
      const { groups } = arrangeHand(hand, ctx);
      return { type: 'showHand', player: seat, groups: groups.map((g) => g.map((c) => c.id)) };
    }

    if (legal.some((a) => a.type === 'requestRedeal')) return { type: 'requestRedeal', player: seat };
    if (legal.some((a) => a.type === 'seeWildJoker')) return { type: 'seeWildJoker', player: seat };

    if (view.phase === 'draw' && view.turn === seat) {
      const top = view.openPile.at(-1);
      const takeOpen = top !== undefined && legal.some((a) => a.type === 'draw' && a.from === 'open') && helps(hand, top, view);
      return { type: 'draw', player: seat, from: takeOpen ? 'open' : 'stock' };
    }

    if (view.phase === 'discard' && view.turn === seat) {
      const win = findDeclaration(hand, ctx);
      if (win) return { type: 'declare', player: seat, ...win };

      const discards = legal.filter((a): a is Extract<GameAction, { type: 'discard' }> => a.type === 'discard');
      const { leftover } = arrangeHand(hand, ctx);
      const pool = leftover.length > 0 ? leftover : hand;
      const candidates = discards.map((a) => hand.find((c) => c.id === a.card)!).filter((c) => pool.includes(c) && !actsAsJoker(c, ctx));
      const choice = (candidates.length > 0 ? candidates : discards.map((a) => hand.find((c) => c.id === a.card)!))
        .map((card) => ({ card, score: connections(card, hand) * 100 - cardPoints(card, ctx) }))
        .sort((a, b) => a.score - b.score)[0];
      return choice ? { type: 'discard', player: seat, card: choice.card.id } : null;
    }

    return null;
  },
};

/** How many cards in hand could meld with this one: same rank, or same suit within 2 ranks. */
function connections(card: Card, hand: readonly Card[]): number {
  if (isPrintedJoker(card)) return 99;
  return hand.filter((other) => other.id !== card.id && other.kind === 'normal' && near(card, other)).length;
}

const near = (a: NormalCard, b: NormalCard) => a.rank === b.rank || (a.suit === b.suit && Math.abs(a.rank - b.rank) <= 2);

/** Takes the open card if it's a joker, or if it fits a meld (adding it doesn't grow the leftover). */
function helps(hand: readonly Card[], top: Card, view: PlayerView): boolean {
  if (actsAsJoker(top, view.meldContext)) return true;
  const before = arrangeHand(hand, view.meldContext).leftover.length;
  const after = arrangeHand([...hand, top], view.meldContext).leftover.length;
  return after <= before;
}
