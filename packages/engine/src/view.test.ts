import { describe, expect, it } from 'vitest';
import { applyGameAction, newGame, type GameState } from './game.ts';
import { parseCards, type NormalCard } from './cards.ts';
import { DEFAULT_HOUSE_RULES } from './rules.ts';
import { viewFor } from './view.ts';

const start = (): GameState => newGame({ players: 3, deals: 3, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds: false } }, 'view-tests');

describe('hidden information', () => {
  it("never puts another player's cards in a view during play", () => {
    const game = start();
    const view = viewFor(game, 0);
    const json = JSON.stringify(view);
    for (const seat of [1, 2]) {
      for (const card of game.deal.hands[seat]!) {
        // Card ids could collide with numbers elsewhere, so look for the card object itself.
        expect(json).not.toContain(JSON.stringify(card));
      }
      expect(view.seats[seat]!.revealedHand).toBeNull();
      expect(view.seats[seat]!.cardCount).toBe(13);
    }
    expect(view.hand).toEqual(game.deal.hands[0]);
  });

  it("doesn't reveal the stock, only its size", () => {
    const game = start();
    const json = JSON.stringify(viewFor(game, 0));
    expect(json).not.toContain(JSON.stringify(game.deal.stock.at(-1)));
    expect(viewFor(game, 0).stockCount).toBe(game.deal.stock.length);
  });
});

describe('R8 the wild joker in views', () => {
  const withWild = (seen: boolean[]): GameState => {
    const g = start();
    return { ...g, deal: { ...g.deal, wildJoker: parseCards('5D', 900)[0] as NormalCard, sawWildJoker: seen } };
  };

  it('is hidden from a player who has not looked', () => {
    const view = viewFor(withWild([false, true, false]), 0);
    expect(view.wildJoker).toEqual({ state: 'hidden' });
    expect(JSON.stringify(view)).not.toContain('"id":900');
    expect(view.meldContext).toEqual({ wildRank: null, knowsWild: false }); // the rank must not leak through the context
    expect(view.seats[1]!.sawWildJoker).toBe(true); // others are told who has seen it
  });

  it('is visible but face down to a player who has looked', () => {
    const view = viewFor(withWild([false, true, false]), 1);
    expect(view.wildJoker).toMatchObject({ state: 'visible', faceUp: false });
  });

  it('is turned face up once everyone has seen it', () => {
    expect(viewFor(withWild([true, true, true]), 0).wildJoker).toMatchObject({ state: 'visible', faceUp: true });
  });
});

describe('R16 redeal reveals the requester hand', () => {
  it('shows that hand to everyone', () => {
    const g = newGame({ players: 4, deals: 3, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds: false } }, 'view-redeal');
    const seat = g.deal.turn;
    const hand = parseCards('4H 4H 9C 9C KS KS 2D 5D 7S JC QH 3S 8D', 2000);
    const rigged = { ...g, deal: { ...g.deal, hands: g.deal.hands.map((h, s) => (s === seat ? hand : h)) } };
    const result = applyGameAction(rigged, { type: 'requestRedeal', player: seat });
    if (!result.ok) throw new Error(result.error.message);
    const other = (seat + 1) % 4;
    expect(viewFor(result.value, other).seats[seat]!.revealedHand).toEqual(hand);
  });
});
