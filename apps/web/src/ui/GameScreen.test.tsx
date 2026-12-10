import { DEFAULT_HOUSE_RULES, newGame, parseCards } from '@spicy-rummy/engine';
import { mediumBot } from '@spicy-rummy/bots';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameService } from '../game/GameService.ts';
import { GameScreen } from './GameScreen.tsx';

afterEach(cleanup);

/** A service whose bots never move (the scheduler drops timers), starting on the human's turn. */
function service(deals: 2 | 3 = 3): GameService {
  for (let i = 0; i < 50; i++) {
    const s = new GameService({ setup: { players: 3, deals, rules: DEFAULT_HOUSE_RULES }, seed: `ui-${i}`, schedule: () => null, cancel: () => {} });
    if (s.getView(0).turn === 0) return s;
  }
  throw new Error('No seed found');
}

describe('GameScreen', () => {
  it('shows 13 ungrouped cards and the draw prompt at the start', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    expect(screen.getByText('Ungrouped (13)')).toBeTruthy();
    expect(screen.getByText(/Your turn: draw/)).toBeTruthy();
  });

  it('shows no wild joker in the first deal of a 3-deal game (R7)', () => {
    render(<GameScreen service={service(3)} onNewGame={() => {}} />);
    expect(screen.getByLabelText('No wild joker this deal')).toBeTruthy();
  });

  it('keeps the wild joker face down in a 2-deal game (R8)', () => {
    render(<GameScreen service={service(2)} onNewGame={() => {}} />);
    expect(screen.getByLabelText('Wild joker, face down')).toBeTruthy();
  });

  it('draws from the stock, then labels groups after auto-arrange (P1)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    expect(screen.getByText('Ungrouped (14)')).toBeTruthy();
    fireEvent.click(screen.getByText('Auto-arrange'));
    expect(screen.queryByText('Ungrouped (14)')).toBeNull();
  });

  it('keeps Declare disabled until the groups are a valid declaration (P2)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    expect((screen.getByText('Declare') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('table feedback: grouping and drawn card', () => {
  it('highlights the card just drawn from the stock (point 5)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    expect(screen.queryByLabelText(/just drawn/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    expect(screen.getAllByLabelText(/just drawn/)).toHaveLength(1);
  });

  it('removes a single selected card from its group (point 2)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    const hand = () => within(screen.getByRole('region', { name: 'Your hand' }));
    const cards = () => hand().getAllByRole('button', { pressed: false }).filter((b) => b.classList.contains('card'));
    fireEvent.click(cards()[0]!);
    fireEvent.click(cards()[0]!);
    fireEvent.click(screen.getByText('Group selected'));
    expect(screen.getByText('Ungrouped (11)')).toBeTruthy();
    expect(screen.queryByText('Remove from group')).toBeNull();
    fireEvent.click(hand().getAllByRole('button').find((b) => b.classList.contains('card'))!); // first card is in the group
    fireEvent.click(screen.getByText('Remove from group'));
    expect(screen.getByText('Ungrouped (12)')).toBeTruthy();
  });
});

describe('P3 hints after a declaration', () => {
  // Bot 1 has declared; you hold a hand whose best grouping leaves 26 points.
  function showing(hints = true): GameService {
    const setup = { players: 3, deals: 2 as const, rules: { ...DEFAULT_HOUSE_RULES, hints } };
    const g = newGame(setup, 'hint-test');
    const hand = parseCards('5H 6H 7H 8H 9H 10H JH QH KC 2D 3S 4C 7C', 5000);
    const game = {
      ...g,
      deal: { ...g.deal, hands: [hand, g.deal.hands[1]!.slice(0, 13), g.deal.hands[2]!], phase: 'showing' as const, declaration: { seat: 1, groups: [] }, shown: [null, [], null] },
    };
    return new GameService({ setup, seed: 'hint-test', game, schedule: () => null, cancel: () => {} });
  }

  it('shows your points, the best possible, and fills in the best grouping', () => {
    render(<GameScreen service={showing()} onNewGame={() => {}} />);
    expect(screen.getByText(/Your groups leave/).textContent).toContain('91');
    expect(screen.getByText(/The best grouping leaves/).textContent).toContain('26');
    fireEvent.click(screen.getByText('Use best grouping'));
    expect(screen.getByText(/That is the lowest possible/)).toBeTruthy();
  });

  it('asks before showing a hand that could cost fewer points', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const svc = showing();
    render(<GameScreen service={svc} onNewGame={() => {}} />);
    fireEvent.click(screen.getByText('Show hand'));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('save 65 points'));
    expect(svc.getView(0).seats[0]!.shownGroups).toBeNull();
    confirm.mockRestore();
  });

  it('only shows your own points when hints are off', () => {
    render(<GameScreen service={showing(false)} onNewGame={() => {}} />);
    expect(screen.getByText(/Your groups leave/)).toBeTruthy();
    expect(screen.queryByText('Use best grouping')).toBeNull();
  });
});

describe('GameScreen between deals', () => {
  it('starts every deal with an empty layout, not groups left over from the last deal', () => {
    const s = service(2);
    render(<GameScreen service={s} onNewGame={() => {}} />);
    const cards = screen.getByText('Ungrouped (13)').closest('.group')!.querySelectorAll('[data-card-id]');
    for (const c of [...cards]) fireEvent.click(within(c as HTMLElement).getByRole('button'));
    fireEvent.click(screen.getByRole('button', { name: 'Group selected' }));
    expect(screen.queryByText('Ungrouped (13)')).toBeNull();
    const firstHand = new Set(s.getView(0).hand.map((c) => c.id));

    // Every seat plays as the medium bot until the second deal starts.
    for (let i = 0; i < 3000 && s.getView(0).dealIndex === 0; i++) {
      const first = s.getView(0);
      const seat = first.status === 'between-deals' ? 0 : first.phase === 'showing' ? first.seats.find((x) => x.shownGroups === null)!.seat : first.turn;
      const view = s.getView(seat);
      const action = view.status === 'between-deals' ? { type: 'nextDeal' as const } : mediumBot.choose(view);
      if (!action) break;
      act(() => void s.dispatch(action));
    }
    expect(s.getView(0).dealIndex).toBe(1);
    // The bug needs card ids from the old groups to come back in the new hand; make sure they do.
    expect(s.getView(0).hand.some((c) => firstHand.has(c.id))).toBe(true);
    expect(screen.getByText('Ungrouped (13)')).toBeTruthy();
  });
});

describe('R16 redeal note', () => {
  // You hold three doubles at the start of your first turn.
  function withDoubles(decks: 2 | 3): GameService {
    const setup = { players: 3, deals: 3 as const, decks, rules: DEFAULT_HOUSE_RULES };
    const g = newGame(setup, 'redeal-note');
    const hand = parseCards('4H 4H 9C 9C KS KS 2D 5D 7S JC QH 3S 8D', 5000);
    const game = { ...g, deal: { ...g.deal, turn: 0, phase: 'draw' as const, hands: [hand, g.deal.hands[1]!, g.deal.hands[2]!] } };
    return new GameService({ setup, seed: 'redeal-note', game, schedule: () => null, cancel: () => {} });
  }

  it('offers the redeal with 3 decks', () => {
    render(<GameScreen service={withDoubles(3)} onNewGame={() => {}} />);
    expect(screen.getByText('Ask for redeal (three doubles)')).toBeTruthy();
    expect(screen.queryByText(/a redeal needs 3 decks/)).toBeNull();
  });

  it('explains why there is no redeal with fewer decks (a game saved with 2 decks)', () => {
    render(<GameScreen service={withDoubles(2)} onNewGame={() => {}} />);
    expect(screen.queryByText('Ask for redeal (three doubles)')).toBeNull();
    expect(screen.getByText(/a redeal needs 3 decks/)).toBeTruthy();
  });
});
