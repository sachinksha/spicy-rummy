import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { installCardBack } from '../game/cardBack.ts';
import { storageKey } from '../game/localKeys.ts';
import { soundEnabled } from '../game/sound.ts';
import { SettingsButton } from './Settings.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
  delete document.documentElement.dataset.cardBack;
});

describe('settings', () => {
  it('picks a card back for every face-down card, remembered on this device', () => {
    installCardBack();
    expect(document.documentElement.dataset.cardBack).toBe('maroon');
    render(<SettingsButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Navy lattice' }));
    expect(document.documentElement.dataset.cardBack).toBe('navy');
    expect(localStorage.getItem(storageKey('card-back'))).toBe('navy');
    expect((screen.getByRole('radio', { name: 'Navy lattice' }) as HTMLInputElement).checked).toBe(true);
  });

  it('turns sound off, and the button says so', () => {
    render(<SettingsButton />);
    fireEvent.click(screen.getByRole('button', { name: 'Settings' }));
    fireEvent.click(screen.getByRole('checkbox', { name: 'Sound effects' }));
    expect(soundEnabled()).toBe(false);
    expect(screen.getByRole('button', { name: 'Settings, sound off' })).toBeTruthy();
  });
});
