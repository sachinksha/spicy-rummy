// "Outs": how many unseen cards would put a card into a meld. Used by the hard bot's
// discard choice and by the P3 discard hint, so the hint reasons the same way the
// strongest bot does, and with only what this player can see.

import { decksFor, RANKS, SUITS, type Card, type CardId, type PlayerView } from '@spicy-rummy/engine';
import { formedMelds } from './solver.ts';

/** One card of every face, used to ask "would this card help?". Ids are far from real ones. */
export const PROBES: readonly Card[] = [
  ...SUITS.flatMap((suit, s) => RANKS.map((rank, r): Card => ({ id: -1 - (s * 13 + r), kind: 'normal', rank, suit, deck: 0 }))),
  { id: -100, kind: 'joker', deck: 0 },
];

/** How many copies of a face this player can't see: the shoe minus their hand, the open pile and known pickups. */
export function unseenCopies(view: PlayerView): (probe: Card) => number {
  const decks = decksFor(view.setup.players);
  const seen = [...view.hand, ...view.openPile, ...view.openPickups.filter((p) => p.seat !== view.seat).map((p) => p.card)];
  const key = (c: Card) => (c.kind === 'joker' ? 'JK' : `${c.rank}${c.suit}`);
  const counts = new Map<string, number>();
  for (const c of seen) counts.set(key(c), (counts.get(key(c)) ?? 0) + 1);
  return (probe) => Math.max(0, (probe.kind === 'joker' ? 2 * decks : decks) - (counts.get(key(probe)) ?? 0));
}

export type CardOuts = {
  /** Unseen copies of every face that would put this card into a meld. */
  readonly outs: number;
  /** Those faces (one card each), for explaining the number. */
  readonly helpers: readonly Card[];
};

/**
 * For every card in the hand that is in no meld: which single unseen card would make it part
 * of one. That includes joining a pair into a set or run, extending a run you already have
 * (a 6♥ next to your 8♥ 9♥ 10♥ waits for a 7♥), and any joker. Melds are found the same way
 * as after a declaration (R26), so a probe counts only if the best arrangement really uses it.
 * Cards already in a meld are left out: their question is what breaking the meld costs.
 */
export function looseCardOuts(view: PlayerView): Map<CardId, CardOuts> {
  const ctx = view.meldContext;
  const { leftover } = formedMelds(view.hand, ctx);
  const unseen = unseenCopies(view);
  const result = new Map<CardId, { outs: number; helpers: Card[] }>(leftover.map((c) => [c.id, { outs: 0, helpers: [] }]));
  if (leftover.length === 0) return result;
  for (const probe of PROBES) {
    const copies = unseen(probe);
    if (copies === 0) continue;
    const melded = new Set(formedMelds([...view.hand, probe], ctx).groups.flatMap((g) => g.map((c) => c.id)));
    if (!melded.has(probe.id)) continue; // the probe itself must be used, or it didn't help these cards
    for (const card of leftover) {
      if (!melded.has(card.id)) continue;
      const entry = result.get(card.id)!;
      entry.outs += copies;
      entry.helpers.push(probe);
    }
  }
  return result;
}
