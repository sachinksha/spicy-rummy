import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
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

  it('hides Support during a deal', () => {
    localStorage.clear();
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
    expect(screen.queryByRole('button', { name: 'Support the developer' })).toBeNull();
    localStorage.clear();
  });
});
