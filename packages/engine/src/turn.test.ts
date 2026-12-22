import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { buildShoe, decksFor, type CardId } from './cards.ts';
import { allCards, HAND_SIZE, startDeal, type DealState } from './deal.ts';
import { DEFAULT_HOUSE_RULES, type GameSetup } from './rules.ts';
import { applyDealAction, legalDealActions, type DealAction, type Result } from './turn.ts';

const setup = (players: number): GameSetup => ({ players, deals: 5, rules: DEFAULT_HOUSE_RULES });

/** A 3-player deal where seat 1 (after dealer 0) is to play. */
const fresh = (): DealState => startDeal(setup(3), 'turn-tests', 1, 0);

function must(result: Result<DealState>): DealState {
  if (!result.ok) throw new Error(`${result.error.rule}: ${result.error.message}`);
  return result.value;
}

function play(deal: DealState, ...actions: DealAction[]): DealState {
  return actions.reduce((d, a) => must(applyDealAction(d, a)), deal);
}

const ruleOf = (result: Result<DealState>) => (result.ok ? 'ok' : result.error.rule);
const firstCard = (deal: DealState, seat: number): CardId => deal.hands[seat]![0]!.id;

describe('R6 turn order', () => {
  it('starts with the player after the dealer and passes clockwise', () => {
    let deal = fresh();
    expect(deal.turn).toBe(1);
    deal = play(deal, { type: 'draw', player: 1, from: 'stock' }, { type: 'discard', player: 1, card: firstCard(deal, 1) });
    expect(deal.turn).toBe(2);
    deal = play(deal, { type: 'draw', player: 2, from: 'stock' }, { type: 'discard', player: 2, card: firstCard(deal, 2) });
    expect(deal.turn).toBe(0);
  });

  it('rejects moves out of turn', () => {
    expect(ruleOf(applyDealAction(fresh(), { type: 'draw', player: 2, from: 'stock' }))).toBe('R6');
  });
});

describe('R18 draw', () => {
  it('takes the top stock card into the hand', () => {
    const before = fresh();
    const top = before.stock.at(-1)!;
    const after = play(before, { type: 'draw', player: 1, from: 'stock' });
    expect(after.hands[1]).toHaveLength(HAND_SIZE + 1);
    expect(after.hands[1]).toContainEqual(top);
    expect(after.stock).toHaveLength(before.stock.length - 1);
    expect(after.phase).toBe('discard');
  });

  it('takes the top open-pile card into the hand', () => {
    const before = fresh();
    const top = before.openPile.at(-1)!;
    const after = play(before, { type: 'draw', player: 1, from: 'open' });
    expect(after.hands[1]).toContainEqual(top);
    expect(after.openPile).toHaveLength(0);
    expect(after.openPickups).toEqual([{ seat: 1, card: top }]); // public record of pickups
  });

  it('allows only one draw per turn', () => {
    const deal = play(fresh(), { type: 'draw', player: 1, from: 'stock' });
    expect(ruleOf(applyDealAction(deal, { type: 'draw', player: 1, from: 'stock' }))).toBe('R18');
  });

  it('requires a draw before a discard', () => {
    const deal = fresh();
    expect(ruleOf(applyDealAction(deal, { type: 'discard', player: 1, card: firstCard(deal, 1) }))).toBe('R18');
  });

  it('marks that the player has had a turn (used by R28)', () => {
    const deal = play(fresh(), { type: 'draw', player: 1, from: 'stock' });
    expect(deal.hadTurn).toEqual([false, true, false]);
  });
});

describe('R19 discard', () => {
  it('moves the card to the top of the open pile and brings the hand back to 13', () => {
    let deal = play(fresh(), { type: 'draw', player: 1, from: 'stock' });
    const card = firstCard(deal, 1);
    deal = play(deal, { type: 'discard', player: 1, card });
    expect(deal.hands[1]).toHaveLength(HAND_SIZE);
    expect(deal.openPile.at(-1)?.id).toBe(card);
  });

  it("rejects discarding the card just taken from the open pile", () => {
    const before = fresh();
    const taken = before.openPile.at(-1)!.id;
    const deal = play(before, { type: 'draw', player: 1, from: 'open' });
    expect(ruleOf(applyDealAction(deal, { type: 'discard', player: 1, card: taken }))).toBe('R19');
    expect(legalDealActions(deal, 1)).not.toContainEqual({ type: 'discard', player: 1, card: taken });
  });

  it('allows discarding a card just drawn from the stock', () => {
    const before = fresh();
    const drawn = before.stock.at(-1)!.id;
    const deal = play(before, { type: 'draw', player: 1, from: 'stock' });
    expect(ruleOf(applyDealAction(deal, { type: 'discard', player: 1, card: drawn }))).toBe('ok');
  });

  it("rejects a card that isn't in the hand", () => {
    const deal = play(fresh(), { type: 'draw', player: 1, from: 'stock' });
    expect(ruleOf(applyDealAction(deal, { type: 'discard', player: 1, card: firstCard(deal, 2) }))).toBe('R19');
  });
});

describe('P4 undo discard', () => {
  const afterDiscard = () => {
    const deal = play(fresh(), { type: 'draw', player: 1, from: 'stock' });
    const card = firstCard(deal, 1);
    return { deal: play(deal, { type: 'discard', player: 1, card }), card };
  };

  it('returns the card and the turn to the discarder before the next player acts', () => {
    const { deal, card } = afterDiscard();
    const undone = play(deal, { type: 'undoDiscard', player: 1 });
    expect(undone.turn).toBe(1);
    expect(undone.phase).toBe('discard');
    expect(undone.hands[1]!.map((c) => c.id)).toContain(card);
    expect(undone.openPile.at(-1)?.id).not.toBe(card);
  });

  it('closes once the next player acts', () => {
    const { deal } = afterDiscard();
    const next = play(deal, { type: 'draw', player: 2, from: 'stock' });
    expect(ruleOf(applyDealAction(next, { type: 'undoDiscard', player: 1 }))).toBe('P4');
  });

  it('only lets the discarder undo', () => {
    const { deal } = afterDiscard();
    expect(ruleOf(applyDealAction(deal, { type: 'undoDiscard', player: 2 }))).toBe('P4');
  });

  it('keeps the R19 restriction after an undo', () => {
    const before = fresh();
    const taken = before.openPile.at(-1)!.id;
    let deal = play(before, { type: 'draw', player: 1, from: 'open' });
    const other = deal.hands[1]!.find((c) => c.id !== taken)!.id;
    deal = play(deal, { type: 'discard', player: 1, card: other }, { type: 'undoDiscard', player: 1 });
    expect(ruleOf(applyDealAction(deal, { type: 'discard', player: 1, card: taken }))).toBe('R19');
  });
});

describe('R20 stock runs out', () => {
  /** Moves the whole stock under the open pile, keeping every card in play. */
  const emptyStock = (deal: DealState): DealState => ({ ...deal, stock: [], openPile: [...deal.stock, ...deal.openPile] });

  it('rebuilds the stock from the open pile, keeping its top card', () => {
    const before = emptyStock(fresh());
    const top = before.openPile.at(-1)!;
    const after = play(before, { type: 'draw', player: 1, from: 'stock' });
    expect(after.reshuffles).toBe(1);
    expect(after.openPile).toEqual([top]);
    expect(after.stock).toHaveLength(before.openPile.length - 2); // minus the kept top card and the drawn card
    expect(after.phase).toBe('discard');
  });

  it('makes the deal void when the stock runs out a second time', () => {
    let deal = play(emptyStock(fresh()), { type: 'draw', player: 1, from: 'stock' });
    deal = play(deal, { type: 'discard', player: 1, card: firstCard(deal, 1) });
    deal = play(emptyStock(deal), { type: 'draw', player: 2, from: 'stock' });
    expect(deal.phase).toBe('over');
    expect(deal.outcome).toEqual({ kind: 'void', rule: 'R20' });
    expect(legalDealActions(deal, 2)).toEqual([]);
  });

  it('does not reshuffle when the player draws from the open pile instead', () => {
    const deal = play(emptyStock(fresh()), { type: 'draw', player: 1, from: 'open' });
    expect(deal.reshuffles).toBe(0);
  });
});

describe('invariants under random legal play', () => {
  it('every legal action applies, cards are conserved, and hands stay 13 or 14', () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 2, max: 6 }),
        fc.string(),
        fc.array(fc.nat(), { minLength: 1, maxLength: 400 }),
        (players, seed, choices) => {
          let deal = startDeal(setup(players), seed, 1, 0);
          const shoeIds = buildShoe(decksFor(players)).map((c) => c.id);

          for (const choice of choices) {
            const legal = Array.from({ length: players }, (_, s) => legalDealActions(deal, s)).flat();
            if (legal.length === 0) break;
            const result = applyDealAction(deal, legal[choice % legal.length]!);
            expect(result.ok).toBe(true);
            if (!result.ok) return;
            deal = result.value;

            expect(allCards(deal).map((c) => c.id).sort((a, b) => a - b)).toEqual(shoeIds);
            // An R16 redeal can come out of turn, voiding the deal while the player to move holds 14.
            const midTurnRedeal = deal.outcome?.kind === 'void' && deal.outcome.rule === 'R16';
            deal.hands.forEach((hand, seat) => {
              const mover = seat === deal.turn;
              const allowed = mover && midTurnRedeal ? [HAND_SIZE, HAND_SIZE + 1] : [mover && deal.phase === 'discard' ? HAND_SIZE + 1 : HAND_SIZE];
              expect(allowed).toContain(hand.length);
            });
          }
        },
      ),
      { numRuns: 200 },
    );
  });

  it('replaying the same actions gives the same state', () => {
    const actions: DealAction[] = [];
    let deal = fresh();
    for (let i = 0; i < 60; i++) {
      const legal = legalDealActions(deal, deal.turn).filter((a) => a.type !== 'drop'); // keep everyone in for 60 moves
      const action = legal[(i * 7) % legal.length]!;
      actions.push(action);
      deal = play(deal, action);
    }
    expect(play(fresh(), ...actions)).toEqual(deal);
  });
});

describe('R30 discard history', () => {
  it('records who threw each card, who took it, and forgets an undone discard', () => {
    let deal = fresh();
    expect(deal.discards).toHaveLength(1);
    expect(deal.discards[0]!.seat).toBeNull(); // the card turned up at the start
    deal = play(deal, { type: 'draw', player: 1, from: 'stock' });
    const thrown = deal.hands[1]![0]!;
    deal = play(deal, { type: 'discard', player: 1, card: thrown.id });
    expect(deal.discards.at(-1)).toMatchObject({ card: thrown, seat: 1, takenBy: null });
    deal = play(deal, { type: 'undoDiscard', player: 1 });
    expect(deal.discards).toHaveLength(1);
    deal = play(deal, { type: 'discard', player: 1, card: thrown.id });
    const next = deal.turn;
    deal = play(deal, { type: 'draw', player: next, from: 'open' });
    expect(deal.discards.at(-1)).toMatchObject({ seat: 1, takenBy: next });
  });
});

describe('R17 drops', () => {
  const withDrops = (players = 3): DealState => startDeal(setup(players), 'drops', 1, 0);

  it('is a first drop before the first draw, and play skips that seat afterwards', () => {
    let deal = withDrops();
    expect(legalDealActions(deal, 1)).toContainEqual({ type: 'drop', player: 1 });
    deal = play(deal, { type: 'drop', player: 1 });
    expect(deal.dropped).toEqual([null, 'first', null]);
    expect(deal.turn).toBe(2);
    deal = play(deal, { type: 'draw', player: 2, from: 'stock' }, { type: 'discard', player: 2, card: firstCard(deal, 2) });
    expect(deal.turn).toBe(0);
    deal = play(deal, { type: 'draw', player: 0, from: 'stock' }, { type: 'discard', player: 0, card: firstCard(deal, 0) });
    expect(deal.turn).toBe(2); // seat 1 is skipped
  });

  it('is a middle drop after the first draw, and only before drawing', () => {
    let deal = withDrops();
    deal = play(deal, { type: 'draw', player: 1, from: 'stock' });
    expect(ruleOf(applyDealAction(deal, { type: 'drop', player: 1 }))).toBe('R17');
    deal = play(deal, { type: 'discard', player: 1, card: firstCard(deal, 1) });
    deal = play(deal, { type: 'draw', player: 2, from: 'stock' }, { type: 'discard', player: 2, card: firstCard(deal, 2) });
    deal = play(deal, { type: 'draw', player: 0, from: 'stock' }, { type: 'discard', player: 0, card: firstCard(deal, 0) });
    deal = play(deal, { type: 'drop', player: 1 });
    expect(deal.dropped[1]).toBe('middle');
  });

  it('ends the deal when only one player is left, who wins it', () => {
    let deal = withDrops();
    deal = play(deal, { type: 'drop', player: 1 }, { type: 'drop', player: 2 });
    expect(deal.phase).toBe('over');
    expect(deal.outcome).toEqual({ kind: 'others-dropped', winner: 0 });
  });

  it('closes the previous player\'s undo window (P4)', () => {
    let deal = withDrops();
    deal = play(deal, { type: 'draw', player: 1, from: 'stock' }, { type: 'discard', player: 1, card: firstCard(deal, 1) });
    deal = play(deal, { type: 'drop', player: 2 });
    expect(deal.undoable).toBeNull();
  });
});
