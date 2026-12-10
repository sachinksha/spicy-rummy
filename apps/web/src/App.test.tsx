import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from './App.tsx';

afterEach(cleanup);

describe('App', () => {
  it('links to the source and the author on GitHub', () => {
    render(<App />);
    expect(screen.getByRole('link', { name: 'Source on GitHub' })).toHaveProperty('href', 'https://github.com/sachinksha/spicy-rummy');
    expect(screen.getByRole('link', { name: '@sachinksha' })).toHaveProperty('href', 'https://github.com/sachinksha');
    expect(screen.getByText('GPL-3.0')).toBeTruthy();
  });
});
