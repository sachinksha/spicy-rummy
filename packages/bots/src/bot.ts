// Bots choose one action from what they can see. They never touch GameState,
// so a bot can't play with knowledge a human wouldn't have.
//
// All bots share the same skeleton: ask for a redeal when allowed, look at the wild
// joker as soon as they can (R8, R28), declare whenever the solver finds a win (R22),
// and show their lowest-points grouping after someone else declares (R24, R26).
// They differ only in how they draw and what they throw away.

import { actsAsJoker, cardPoints, countsAsPure, createRng, decksFor, isSequence, isPrintedJoker, RANKS, SUITS, type Card, type GameAction, type MeldContext, type NormalCard, type PlayerView } from '@my-rummy/engine';
import { bestArrangement, formedMelds, solveDeclaration } from './solver.ts';

export interface Bot {
  readonly id: string;
  readonly label: string;
  /** Returns the bot's move, or null when it has nothing to do right now. */
  choose(view: PlayerView): GameAction | null;
}

type Strategy = {
  /** Draw from the open pile? Only asked when that draw is legal. */
  takeOpen(view: PlayerView, top: Card): boolean;
  /** Which card to throw, from the cards it may legally discard. */
  discard(view: PlayerView, options: readonly Card[]): Card;
  /** R17: leave the deal now? Only asked at the start of a turn when drops are on. */
  drop?(view: PlayerView): boolean;
};

function makeBot(id: string, label: string, strategy: Strategy): Bot {
  return {
    id,
    label,
    choose(view) {
      const { seat, legal, hand, meldContext: ctx } = view;

      if (view.phase === 'showing') {
        if (view.declaration?.seat === seat || view.seats[seat]?.shownGroups) return null;
        const { groups } = bestArrangement(hand, ctx);
        return { type: 'showHand', player: seat, groups: groups.map((g) => g.map((c) => c.id)) };
      }

      if (legal.some((a) => a.type === 'requestRedeal')) return { type: 'requestRedeal', player: seat };
      if (legal.some((a) => a.type === 'seeWildJoker')) return { type: 'seeWildJoker', player: seat };
      if (view.turn !== seat) return null;

      if (view.phase === 'draw' && strategy.drop && legal.some((a) => a.type === 'drop') && strategy.drop(view)) {
        return { type: 'drop', player: seat };
      }

      if (view.phase === 'draw') {
        const top = view.openPile.at(-1);
        const canOpen = top !== undefined && legal.some((a) => a.type === 'draw' && a.from === 'open');
        return { type: 'draw', player: seat, from: canOpen && strategy.takeOpen(view, top) ? 'open' : 'stock' };
      }

      if (view.phase === 'discard') {
        const win = solveDeclaration(hand, ctx);
        if (win) return { type: 'declare', player: seat, ...win };
        const options = legal.flatMap((a) => (a.type === 'discard' ? hand.filter((c) => c.id === a.card) : []));
        if (options.length === 0) return null;
        return { type: 'discard', player: seat, card: strategy.discard(view, options).id };
      }
      return null;
    },
  };
}

/** Easy: takes only jokers from the open pile and throws a random card that isn't in a meld. */
export const easyBot: Bot = makeBot('easy', 'Easy', {
  takeOpen: (view, top) => actsAsJoker(top, view.meldContext),
  discard(view, options) {
    const { leftover } = bestArrangement(view.hand, view.meldContext);
    const pool = options.filter((c) => leftover.includes(c) && !actsAsJoker(c, view.meldContext));
    const from = pool.length > 0 ? pool : options;
    // Deterministic "randomness": the same position always gives the same move, so games replay.
    const rng = createRng(`${view.seat}:${view.dealIndex}:${view.stockCount}:${view.hand.map((c) => c.id).join(',')}`);
    return from[rng.int(from.length)]!;
  },
});

/** How promising a hand is for R17 decisions: run partners (same suit, 1–2 apart) and jokers. */
function handShape(view: PlayerView) {
  const ctx = view.meldContext;
  const { kinds } = formedMelds(view.hand, ctx);
  const jokers = view.hand.filter((c) => actsAsJoker(c, ctx)).length;
  const naturals = view.hand.filter((c): c is NormalCard => c.kind === 'normal' && !actsAsJoker(c, ctx));
  let runPairs = 0;
  for (let i = 0; i < naturals.length; i++)
    for (let j = i + 1; j < naturals.length; j++)
      if (naturals[i]!.suit === naturals[j]!.suit && Math.abs(naturals[i]!.rank - naturals[j]!.rank) <= 2 && naturals[i]!.rank !== naturals[j]!.rank) runPairs++;
  return { hasPure: kinds.some(countsAsPure), sequences: kinds.filter(isSequence).length, jokers, runPairs };
}

/** First drop (20) on a hopeless opening: no pure sequence, no jokers, and few run partners. */
const hopelessOpening = (view: PlayerView, maxRunPairs: number) => {
  if (view.seats[view.seat]?.hadTurn) return false;
  const shape = handShape(view);
  return !shape.hasPure && shape.jokers === 0 && shape.runPairs <= maxRunPairs;
};

/** Medium: takes open cards that join a meld and throws its least connected, highest-value spare card. */
export const mediumBot: Bot = makeBot('medium', 'Medium', {
  drop: (view) => hopelessOpening(view, 1),
  takeOpen: (view, top) => joinsMeld(view, top),
  discard(view, options) {
    const { leftover } = bestArrangement(view.hand, view.meldContext);
    const pool = options.filter((c) => leftover.includes(c) && !actsAsJoker(c, view.meldContext));
    const from = pool.length > 0 ? pool : options;
    return minBy(from, (card) => connections(card, view.hand, view.meldContext) * 100 - cardPoints(card, view.meldContext));
  },
});

/**
 * Hard: tries every discard and keeps the hand with the most "outs" (unseen cards that
 * would join a meld), then the fewest points. Avoids feeding the next player cards close
 * to ones they picked up from the open pile, and only takes an open card that lowers its points.
 */
export type HardWeights = { readonly loose: number; readonly outs: number; readonly melded: number; readonly pure: number; readonly sequence: number; readonly danger: number; readonly strictOpen: boolean; readonly dropRunPairs: number; readonly middleDropTurns: number; readonly middleDropPoints: number };
export const HARD_WEIGHTS: HardWeights = { loose: 1, outs: 2, melded: 10, pure: 40, sequence: 20, danger: 6, strictOpen: true, dropRunPairs: 2, middleDropTurns: 5, middleDropPoints: 60 };

/** Builds the hard bot with given weights (exported for tuning with the tournament). */
export const makeHardBot = (w: HardWeights = HARD_WEIGHTS): Bot => makeBot('hard', 'Hard', {
  drop(view) {
    if (hopelessOpening(view, w.dropRunPairs)) return true;
    // Middle drop (40): still no pure sequence after many turns with a heavy hand.
    const turns = view.discards.filter((d) => d.seat === view.seat).length;
    return turns >= w.middleDropTurns && !handShape(view).hasPure && bestArrangement(view.hand, view.meldContext).points >= w.middleDropPoints;
  },
  takeOpen(view, top) {
    if (actsAsJoker(top, view.meldContext)) return true;
    if (!joinsMeld(view, top)) return false;
    if (!w.strictOpen) return true;
    // Taking from the open pile tells the table what you collect, so only do it when it lowers the hand's points.
    const before = bestArrangement(view.hand, view.meldContext).points;
    const after = Math.min(...view.hand.map((c) => bestArrangement([...view.hand.filter((h) => h !== c), top], view.meldContext).points));
    return after < before;
  },
  discard(view, options) {
    const ctx = view.meldContext;
    const unseen = unseenCopies(view);
    const nextSeat = (view.seat + 1) % view.seats.length;
    const wanted = view.openPickups.filter((p) => p.seat === nextSeat).map((p) => p.card);
    const safe = options.filter((c) => !actsAsJoker(c, ctx));
    return minBy(safe.length > 0 ? safe : options, (card) => {
      const rest = view.hand.filter((c) => c !== card);
      const { leftover, kinds } = formedMelds(rest, ctx);
      // Outs: unseen cards that would turn two loose cards into a meld.
      let outs = 0;
      for (const probe of PROBES) {
        if (probe.kind === 'normal' && completesPair(probe, leftover)) outs += unseen(probe);
      }
      const loosePoints = leftover.reduce((sum, c) => sum + cardPoints(c, ctx), 0);
      const hasPure = kinds.some(countsAsPure) ? 1 : 0;
      const twoSequences = kinds.filter(isSequence).length >= 2 ? 1 : 0;
      const risky = card.kind === 'normal' && wanted.some((x) => x.kind === 'normal' && near(card, x)) ? 1 : 0;
      const melded = rest.length - leftover.length; // breaking a meld frees partners that look like outs, so melds weigh more
      return w.loose * loosePoints - w.outs * outs - w.melded * melded - w.pure * hasPure - w.sequence * twoSequences + w.danger * risky;
    });
  },
});

/** Would this card make a 3-card meld with two loose cards (a run of one suit, or a set)? */
function completesPair(probe: NormalCard, loose: readonly Card[]): boolean {
  const naturals = loose.filter((c): c is NormalCard => c.kind === 'normal');
  for (let i = 0; i < naturals.length; i++) {
    for (let j = i + 1; j < naturals.length; j++) {
      const a = naturals[i]!;
      const b = naturals[j]!;
      if (a.rank === b.rank && a.suit !== b.suit && probe.rank === a.rank && probe.suit !== a.suit && probe.suit !== b.suit) return true;
      if (a.suit === b.suit && probe.suit === a.suit) {
        const ranks = [a.rank, b.rank, probe.rank].sort((x, y) => x - y);
        if (ranks[0]! + 1 === ranks[1] && ranks[1]! + 1 === ranks[2]) return true;
        if (ranks.join() === '1,12,13') return true; // Q-K-A
      }
    }
  }
  return false;
}

/** One card of every face, used to ask "would this card help?". Ids are far from real ones. */
const PROBES: readonly Card[] = [
  ...SUITS.flatMap((suit, s) => RANKS.map((rank, r): Card => ({ id: -1 - (s * 13 + r), kind: 'normal', rank, suit, deck: 0 }))),
  { id: -100, kind: 'joker', deck: 0 },
];

/** How many copies of a face this player can't see: the shoe minus their hand, the open pile and known pickups. */
function unseenCopies(view: PlayerView): (probe: Card) => number {
  const decks = decksFor(view.seats.length);
  const seen = [...view.hand, ...view.openPile, ...view.openPickups.filter((p) => p.seat !== view.seat).map((p) => p.card)];
  const key = (c: Card) => (c.kind === 'joker' ? 'JK' : `${c.rank}${c.suit}`);
  const counts = new Map<string, number>();
  for (const c of seen) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
  return (probe) => Math.max(0, (probe.kind === 'joker' ? 2 * decks : decks) - (counts.get(key(probe)) ?? 0));
}

export const hardBot: Bot = makeHardBot();

/** Kept for existing callers; the placeholder bot is now the medium bot. */
export const simpleBot: Bot = mediumBot;

export const BOTS = { easy: easyBot, medium: mediumBot, hard: hardBot } as const;
export type BotLevel = keyof typeof BOTS;

/** True if the best arrangement with this card uses it in a meld. */
function joinsMeld(view: PlayerView, top: Card): boolean {
  if (actsAsJoker(top, view.meldContext)) return true;
  return !bestArrangement([...view.hand, top], view.meldContext).leftover.some((c) => c.id === top.id);
}

/** How many other cards could meld with this one: same rank, or same suit within 2 ranks. Jokers connect to everything. */
function connections(card: Card, hand: readonly Card[], ctx: MeldContext): number {
  if (isPrintedJoker(card) || actsAsJoker(card, ctx)) return 99;
  return hand.filter((other) => other.id !== card.id && other.kind === 'normal' && near(card, other)).length;
}

const near = (a: NormalCard, b: NormalCard) => a.rank === b.rank || (a.suit === b.suit && Math.abs(a.rank - b.rank) <= 2);

function minBy<T>(items: readonly T[], score: (item: T) => number): T {
  let best = items[0] as T;
  let bestScore = score(best);
  for (const item of items.slice(1)) {
    const s = score(item);
    if (s < bestScore) [best, bestScore] = [item, s];
  }
  return best;
}
