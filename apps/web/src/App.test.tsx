import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from './App.tsx';

afterEach(cleanup);

describe('App', () => {
  it('links to the source on GitHub and the author’s home page', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: 'Source on GitHub' })).toHaveProperty('href', 'https://github.com/sachinksha/spicy-rummy');
    expect(screen.getByRole('link', { name: 'Sachin Kiran Shah' })).toHaveProperty('href', 'https://sachinkiranshah.com/?ref=spicy-rummy');
    expect(screen.getByText('GPL-3.0')).toBeTruthy();
  });

  it('offers support for the developer from the footer, before a game starts', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Support the developer' }));
    const dialog = screen.getByRole('dialog', { name: 'Support the developer' });
    expect(dialog.textContent).toContain('sachinksha@okicici');
    expect(dialog.textContent).toContain('doesn’t unlock anything');
    expect(screen.getByRole('link', { name: 'Support on Ko-fi' })).toHaveProperty('href', 'https://ko-fi.com/sachinkiranshah');
  });

  it('swaps the footer for the Menu during a game', () => {
    localStorage.clear();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
    expect(screen.queryByRole('contentinfo')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    expect(screen.getByRole('link', { name: 'Source on GitHub' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Privacy' }));
    expect(screen.getAllByRole('dialog')).toHaveLength(1); // the menu made way for it
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));

    vi.stubGlobal('confirm', () => true);
    fireEvent.click(screen.getByRole('button', { name: 'Menu' }));
    fireEvent.click(screen.getByRole('button', { name: /^New game/ }));
    expect(screen.getByRole('contentinfo')).toBeTruthy();
    vi.unstubAllGlobals();
    localStorage.clear();
  });

  it('hides Support during a deal', () => {
    localStorage.clear();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
    expect(screen.queryByRole('button', { name: 'Support the developer' })).toBeNull();
    localStorage.clear();
  });
});
