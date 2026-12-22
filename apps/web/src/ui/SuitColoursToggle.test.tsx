import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { installSuitColours } from '../game/suitColours.ts';
import { storageKey } from '../game/localKeys.ts';
import { Card } from './Card.tsx';
import { SuitColoursToggle } from './SuitColoursToggle.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
  document.documentElement.classList.remove('four-colour');
});

describe('suit colours', () => {
  it('is four-colour by default, and the switch goes back to red and black and is remembered', () => {
    installSuitColours();
    expect(document.documentElement.classList.contains('four-colour')).toBe(true);
    render(<SuitColoursToggle />);
    const toggle = screen.getByRole('button', { name: 'Four-colour suits' });
    expect(toggle.getAttribute('aria-pressed')).toBe('true');
    fireEvent.click(toggle);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
    expect(document.documentElement.classList.contains('four-colour')).toBe(false);
    expect(localStorage.getItem(storageKey('suit-colours'))).toBe('two');
  });

  it('marks each card with its suit, for the colour rules', () => {
    render(<Card card={{ kind: 'normal', id: 1, rank: 7, suit: 'C' } as never} />);
    expect(screen.getByRole('img', { name: '7 of clubs' }).classList.contains('suit-C')).toBe(true);
  });
});
