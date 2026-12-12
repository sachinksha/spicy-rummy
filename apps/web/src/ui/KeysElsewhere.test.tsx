import { DEFAULT_HOUSE_RULES } from '@spicy-rummy/engine';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameService } from '../game/GameService.ts';
import { DealResult } from './DealResult.tsx';
import { SetupScreen } from './SetupScreen.tsx';

afterEach(cleanup);

describe('keys outside the game', () => {
  it('starts a game with Enter on the home page, but not while a field has focus', () => {
    const onStart = vi.fn<() => void>();
    render(<SetupScreen onStart={onStart} />);
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledTimes(1);
    const radio = screen.getAllByRole('radio')[0]!;
    radio.focus();
    fireEvent.keyDown(radio, { key: 'Enter' });
    expect(onStart).toHaveBeenCalledTimes(1);
  });

  it('goes to the next deal with N, with Next deal focused for Enter', () => {
    const s = new GameService({ setup: { players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES }, seed: 'keys-1', schedule: () => null, cancel: () => {} });
    // Two players drop: the third wins the deal.
    for (let i = 0; i < 2; i++) {
      const turn = s.getView(0).turn;
      act(() => void s.dispatch({ type: 'drop', player: turn }));
    }
    const view = s.getView(0);
    expect(view.status).toBe('between-deals');
    const onNext = vi.fn<() => void>();
    render(<DealResult view={view} onNext={onNext} onNewGame={() => {}} />);
    expect(document.activeElement?.textContent).toContain('Next deal');
    fireEvent.keyDown(document.activeElement!, { key: 'n' });
    expect(onNext).toHaveBeenCalledTimes(1);
  });
});
