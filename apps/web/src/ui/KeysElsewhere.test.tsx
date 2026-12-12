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

  it('leaves N alone while typing in another dialog over the deal result', () => {
    const s = new GameService({ setup: { players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES }, seed: 'keys-1', schedule: () => null, cancel: () => {} });
    for (let i = 0; i < 2; i++) {
      const turn = s.getView(0).turn;
      act(() => void s.dispatch({ type: 'drop', player: turn }));
    }
    const onNext = vi.fn<() => void>();
    render(
      <>
        <DealResult view={s.getView(0)} onNext={onNext} onNewGame={() => {}} />
        <div role="dialog" aria-modal="true" aria-label="Report a problem">
          <textarea aria-label="What happened" />
          <p>Some text</p>
        </div>
      </>,
    );
    fireEvent.keyDown(screen.getByLabelText('What happened'), { key: 'n' });
    fireEvent.keyDown(screen.getByText('Some text'), { key: 'n' });
    expect(onNext).not.toHaveBeenCalled();
  });

  it('keeps Enter on the home page from starting a game behind an open dialog', () => {
    const onStart = vi.fn<() => void>();
    render(
      <>
        <SetupScreen onStart={onStart} />
        <div role="dialog" aria-modal="true" aria-label="Privacy" />
      </>,
    );
    fireEvent.keyDown(document.body, { key: 'Enter' });
    expect(onStart).not.toHaveBeenCalled();
  });
});
