import { DEFAULT_HOUSE_RULES, newGame, parseCards } from '@my-rummy/engine';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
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
