import { DEFAULT_HOUSE_RULES } from '@spicy-rummy/engine';
import { act, cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { GameService } from '../game/GameService.ts';
import { DealResult } from './DealResult.tsx';
import { ScoreCard } from './ScoreCard.tsx';
import { SidePanel } from './SidePanel.tsx';

afterEach(cleanup);

/** Two players, bots never move; each deal ends when whoever's turn it is drops (the other wins). */
function game(deals: 1 | 3) {
  const s = new GameService({ setup: { players: 2, deals, rules: DEFAULT_HOUSE_RULES }, seed: 'score-card', schedule: () => null, cancel: () => {} });
  const dropDeal = () => act(() => void s.dispatch({ type: 'drop', player: s.getView(0).turn }));
  const next = () => act(() => void s.dispatch({ type: 'nextDeal' }));
  return { s, dropDeal, next };
}

/** What each cell of a seat's row shows on screen (seat 0 is the first body row), without screen-reader text. */
function cells(seat: number): string[] {
  return within(screen.getAllByRole('row')[seat + 1]!)
    .getAllByRole('cell')
    .map((cell) => {
      const shown = cell.cloneNode(true) as HTMLElement;
      for (const hidden of shown.querySelectorAll('.sr-only')) hidden.remove();
      return shown.textContent ?? '';
    });
}

describe('ScoreCard', () => {
  it('shows every deal of the game, blank until played, then each deal’s points and the total', () => {
    const { s, dropDeal, next } = game(3);
    const { rerender } = render(<ScoreCard view={s.getView(0)} />);
    // 1 and 3 are the joker-free, double-point ends (R28).
    expect(screen.getAllByRole('columnheader').map((h) => h.getAttribute('aria-label') ?? h.textContent)).toEqual(['Player', 'Deal 1, double points', 'Deal 2', 'Deal 3, double points', 'Total']);
    expect(cells(0)).toEqual(['–', '–', '–', '0']);

    dropDeal();
    next();
    dropDeal();
    const view = s.getView(0);
    rerender(<ScoreCard view={view} />);
    for (const seat of [0, 1]) {
      const points = view.history.filter((r) => r.counted).map((r) => r.score.seats[seat]!.points);
      const won = view.history.filter((r) => r.counted).map((r) => r.outcome.kind === 'others-dropped' && r.outcome.winner === seat);
      expect(cells(seat)).toEqual([...points.map((p, i) => `${p}${won[i] ? '★' : ''}`), '–', String(view.totals[seat])]);
    }
  });

  it('is the side panel’s score table in a game of several deals, and the plain totals in a one-deal game', () => {
    const three = game(3).s;
    const { unmount } = render(<SidePanel view={three.getView(0)} log={[]} startedAt={0} />);
    expect(screen.getByRole('columnheader', { name: 'Deal 2' })).toBeTruthy();
    unmount();
    render(<SidePanel view={game(1).s.getView(0)} log={[]} startedAt={0} />);
    expect(screen.queryByRole('columnheader', { name: /^Deal \d/ })).toBeNull();
    expect(screen.getByRole('columnheader', { name: 'Deals won' })).toBeTruthy();
  });
});

describe('DealResult score card', () => {
  it('follows the deal between deals, and leads the game-over screen', () => {
    const { s, dropDeal, next } = game(3);
    dropDeal();
    const { rerender } = render(<DealResult view={s.getView(0)} onNext={() => {}} onNewGame={() => {}} />);
    const card = () => screen.getByRole('region', { name: 'Score card' });
    const hands = () => screen.getAllByRole('table').find((t) => within(t).queryByRole('columnheader', { name: 'Hand' }))!;
    expect(hands().compareDocumentPosition(card()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    // Focused for Enter without scrolling away from the top of the dialog.
    expect(document.activeElement?.textContent).toContain('Next deal');

    next();
    dropDeal();
    next();
    dropDeal();
    expect(s.getView(0).status).toBe('finished');
    rerender(<DealResult view={s.getView(0)} onNext={() => {}} onNewGame={() => {}} />);
    expect(card().compareDocumentPosition(hands()) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(within(card()).getByText(/won the game/)).toBeTruthy();
  });

  it('is left out of a one-deal game', () => {
    const { s, dropDeal } = game(1);
    dropDeal();
    render(<DealResult view={s.getView(0)} onNext={() => {}} onNewGame={() => {}} />);
    expect(screen.queryByRole('region', { name: 'Score card' })).toBeNull();
    expect(screen.getByText(/won the game/)).toBeTruthy();
  });
});
