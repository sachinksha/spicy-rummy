// Scoring one deal. Rulebook: R23 (wrong declaration), R25 (card values), R26 (counting a
// loser's hand), R27 (80-point cap), R28 (point multipliers), R29 (settling up).

import type { Card, CardId } from './cards.ts';
import { meldContextFor, type DealState, type Seat } from './deal.ts';
import { actsAsJoker, classifyGroup, countsAsPure, isSequence, type MeldContext } from './melds.ts';
import { isSpecialDeal, type GameSetup } from './rules.ts';

export const POINT_CAP = 80; // R27
export const WRONG_DECLARATION_PENALTY = 80; // R23
export const DROP_PENALTY = { first: 20, middle: 40 } as const; // R17

/** R25: A, K, Q, J = 10; 2–10 = face value; printed jokers and (once seen) wild jokers = 0. */
export function cardPoints(card: Card, ctx: MeldContext): number {
  if (actsAsJoker(card, ctx)) return 0;
  if (card.kind === 'joker') return 0;
  return card.rank === 1 || card.rank >= 11 ? 10 : card.rank;
}

/**
 * R26: the points a loser's hand is worth before the cap. Only valid melds protect cards,
 * and only when the hand has the sequences R22 asks for.
 */
export function countLoserHand(hand: readonly Card[], groups: readonly (readonly CardId[])[], ctx: MeldContext): number {
  const byId = new Map(hand.map((c) => [c.id, c]));
  const melds = groups
    .map((ids) => ids.map((id) => byId.get(id)).filter((c): c is Card => c !== undefined))
    .map((cards) => ({ cards, kind: classifyGroup(cards, ctx) }))
    .filter((m) => m.kind !== 'invalid');

  const pure = melds.filter((m) => countsAsPure(m.kind));
  const sequences = melds.filter((m) => isSequence(m.kind));

  let protectedCards: Card[];
  if (pure.length === 0) {
    protectedCards = []; // no pure sequence: all 13 cards count
  } else if (sequences.length >= 2) {
    protectedCards = melds.flatMap((m) => m.cards); // only unmelded cards count
  } else {
    protectedCards = pure[0]!.cards; // pure sequence but no second sequence: everything except it counts
  }

  const safe = new Set(protectedCards.map((c) => c.id));
  return hand.filter((c) => !safe.has(c.id)).reduce((sum, c) => sum + cardPoints(c, ctx), 0);
}

export type Multiplier = { readonly rule: 'R28'; readonly reason: 'special-deal' | 'winner-never-saw-joker' | 'never-had-turn'; readonly factor: number };

export type SeatScore = {
  readonly seat: Seat;
  readonly role: 'winner' | 'loser' | 'wrong-declaration' | 'dropped';
  /** Card points before the cap (R26); 0 for the winner. */
  readonly raw: number;
  /** After the 80-point cap (R27). */
  readonly capped: number;
  readonly multipliers: readonly Multiplier[];
  /** Points added to the game total (R29). */
  readonly points: number;
};

export type DealScore = { readonly seats: readonly SeatScore[] };

/**
 * R29: points for every seat once a deal is over. A void deal (R16, R20) scores 0 for everyone.
 * Throws if the deal hasn't ended.
 */
export function scoreDeal(deal: DealState, setup: Pick<GameSetup, 'deals' | 'rules'>): DealScore {
  const outcome = deal.outcome;
  if (deal.phase !== 'over' || !outcome) throw new Error('Only a finished deal can be scored');
  const seats = deal.hands.map((_, seat) => seat);
  const zero = (seat: Seat, role: SeatScore['role'] = 'loser'): SeatScore => ({ seat, role, raw: 0, capped: 0, multipliers: [], points: 0 });

  // R17: a dropped player pays the fixed drop penalty, never multiplied (R28).
  const dropScore = (seat: Seat): SeatScore | null => {
    const kind = deal.dropped[seat];
    if (!kind) return null;
    const p = DROP_PENALTY[kind];
    return { seat, role: 'dropped', raw: p, capped: p, multipliers: [], points: p };
  };

  if (outcome.kind === 'void') return { seats: seats.map((s) => zero(s)) };

  if (outcome.kind === 'wrong-declaration') {
    // R23: the declarer takes 80, everyone else 0 (players who dropped still pay their drop, R17). Fixed penalties are never multiplied (R28).
    return {
      seats: seats.map((s) =>
        s === outcome.seat
          ? { seat: s, role: 'wrong-declaration', raw: WRONG_DECLARATION_PENALTY, capped: WRONG_DECLARATION_PENALTY, multipliers: [], points: WRONG_DECLARATION_PENALTY }
          : (dropScore(s) ?? zero(s)),
      ),
    };
  }

  const winner = outcome.winner;
  const special = isSpecialDeal(setup, deal.dealIndex);
  // R28: never in a one-deal game, even with the wild joker kept hidden.
  const winnerNeverSaw = setup.deals > 1 && deal.wildJoker !== null && !deal.sawWildJoker[winner];

  return {
    seats: seats.map((seat): SeatScore => {
      if (seat === winner) return zero(seat, 'winner');
      const dropped = dropScore(seat);
      if (dropped) return dropped;
      const raw = countLoserHand(deal.hands[seat] ?? [], deal.shown[seat] ?? [], meldContextFor(deal, seat));
      const capped = setup.rules.noCap ? raw : Math.min(raw, POINT_CAP);

      const multipliers: Multiplier[] = [];
      if (special) multipliers.push({ rule: 'R28', reason: 'special-deal', factor: 2 });
      if (winnerNeverSaw) multipliers.push({ rule: 'R28', reason: 'winner-never-saw-joker', factor: 2 });
      if (!deal.hadTurn[seat]) multipliers.push({ rule: 'R28', reason: 'never-had-turn', factor: 0.5 });

      const factor = multipliers.reduce((f, m) => f * m.factor, 1);
      return { seat, role: 'loser', raw, capped, multipliers, points: Math.ceil(capped * factor) };
    }),
  };
}
