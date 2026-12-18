import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.tsx';
import { MoreProjects } from './MoreProjects.tsx';
import { BUILT_IN_PROJECTS } from './projects.ts';

afterEach(cleanup);

const LIST = {
  author: { name: 'Sachin Kiran Shah', github: 'https://github.com/sachinksha' },
  projects: [
    { id: 'spicy-rummy', kind: 'game', name: 'Spicy Rummy', blurb: 'This one', url: 'https://rummy.sachinkiranshah.com', source: '', show: true },
    { id: 'notes', kind: 'writing', name: 'Notes', blurb: 'Writing', url: 'https://github.com/sachinksha/notes', source: '', show: true },
    { id: 'ludo', kind: 'game', name: 'Ludo', blurb: 'Board game', url: 'https://ludo.example/', source: '', show: true },
    { id: 'hidden', kind: 'game', name: 'Hidden', blurb: 'Half done', url: 'https://hidden.example/', source: '', show: false },
  ],
};

describe('MoreProjects', () => {
  it('lists the other shown projects, games first, with a ref on game links', async () => {
    const fetchList = vi.fn<typeof fetch>(async () => new Response(JSON.stringify(LIST)));
    render(<MoreProjects source="https://collector.example/" fetchList={fetchList} />);
    expect(await screen.findByRole('heading', { name: 'More by Sachin' })).toBeTruthy();
    expect(fetchList).toHaveBeenCalledWith('https://collector.example/v1/projects');
    const links = screen.getAllByRole('link').map((a) => [a.textContent, a.getAttribute('href')]);
    expect(links).toEqual([
      ['Ludo', 'https://ludo.example/?ref=spicy-rummy'],
      ['Notes', 'https://github.com/sachinksha/notes'],
      // An older list without home or page fields keeps the built-in home link.
      ['About Sachin', 'https://sachinkiranshah.com/?ref=spicy-rummy'],
      ['Everything on GitHub', 'https://github.com/sachinksha'],
    ]);
  });

  it('shows the built-in list without a collector, or when the list cannot be fetched', async () => {
    const builtIn = BUILT_IN_PROJECTS.projects.filter((p) => p.show && p.id !== 'spicy-rummy').map((p) => p.name);
    expect(builtIn.length).toBeGreaterThan(0);
    render(<MoreProjects source="" />);
    expect(screen.getAllByRole('listitem').map((li) => li.querySelector('a')!.textContent)).toEqual(builtIn);
    cleanup();

    const failing = vi.fn<typeof fetch>(async () => new Response('nope', { status: 500 }));
    render(<MoreProjects source="https://collector.example" fetchList={failing} />);
    await vi.waitFor(() => expect(failing).toHaveBeenCalled());
    expect(screen.getAllByRole('listitem')).toHaveLength(builtIn.length);
    cleanup();

    // A blocked request (ad blocker) rejects instead.
    const blocked = vi.fn<typeof fetch>(async () => Promise.reject(new TypeError('Failed to fetch')));
    render(<MoreProjects source="https://collector.example" fetchList={blocked} />);
    await vi.waitFor(() => expect(blocked).toHaveBeenCalled());
    expect(screen.getAllByRole('listitem')).toHaveLength(builtIn.length);
  });
});

describe('footer dialogs', () => {
  it('opens the report form, which offers an email when it cannot send', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
    expect(screen.getByRole('dialog', { name: 'Report a problem' })).toBeTruthy();
    expect(screen.queryByLabelText(/Attach this game/)).toBeNull();
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: 'Cards overlap on my phone' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const fallback = await screen.findByRole('link', { name: 'Email it to support@sachinkiranshah.com' });
    expect(fallback.getAttribute('href')).toContain('mailto:support@sachinkiranshah.com?subject=Spicy%20Rummy%3A%20Cards%20overlap%20on%20my%20phone');
  });

  it('says the game involves no real money', () => {
    render(<App />);
    expect(screen.getByText(/No real money, no betting, no prizes/)).toBeTruthy();
  });

  it('lists the other projects from the footer, on any screen', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'More by Sachin' }));
    const dialog = screen.getByRole('dialog', { name: 'More by Sachin' });
    expect(dialog.textContent).toContain('Ludo');
    expect(dialog.textContent).not.toContain('Spicy Rummy');
  });

  it('explains what is collected', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Privacy' }));
    expect(screen.getByRole('dialog', { name: 'Privacy' }).textContent).toContain('doesn’t keep your IP address');
    // Tests have no collector configured.
    expect(screen.getByText('This copy of the game doesn’t collect anything.')).toBeTruthy();
  });
});
