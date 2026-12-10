import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Celebration, CELEBRATION_MS } from './Celebration.tsx';

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('Celebration', () => {
  it('cheers a game win with a banner and confetti, then clears itself', () => {
    vi.useFakeTimers();
    const onDone = vi.fn<() => void>();
    render(<Celebration moment="gameWon" onDone={onDone} />);
    const layer = screen.getByTestId('celebration');
    expect(layer.getAttribute('aria-hidden')).toBe('true');
    expect(layer.textContent).toContain('You won!');
    expect(layer.querySelectorAll('.confetti-burst').length).toBeGreaterThan(0);
    expect(layer.querySelectorAll('.confetti-rain').length).toBeGreaterThan(0);
    act(() => vi.advanceTimersByTime(CELEBRATION_MS.gameWon));
    expect(onDone).toHaveBeenCalledOnce();
  });

  it('bursts for a deal win and drifts quietly at the end of a lost game', () => {
    const { unmount } = render(<Celebration moment="dealWon" onDone={() => {}} />);
    expect(screen.getByTestId('celebration').textContent).toContain('Deal won!');
    expect(document.querySelectorAll('.confetti-rain')).toHaveLength(0);
    unmount();
    render(<Celebration moment="gameOver" onDone={() => {}} />);
    expect(screen.getByTestId('celebration').textContent).toContain('Game over');
    expect(document.querySelectorAll('.confetti-burst')).toHaveLength(0);
  });

  it('shows nothing when you lose a deal', () => {
    render(<Celebration moment="dealLost" onDone={() => {}} />);
    expect(screen.queryByTestId('celebration')).toBeNull();
  });

  it('shows a still banner without particles for reduced motion', () => {
    vi.stubGlobal('matchMedia', (q: string) => ({ matches: q.includes('reduce') }));
    render(<Celebration moment="gameWon" onDone={() => {}} />);
    expect(screen.getByTestId('celebration').textContent).toContain('You won!');
    expect(document.querySelectorAll('.confetti')).toHaveLength(0);
    vi.unstubAllGlobals();
  });
});
