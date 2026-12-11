import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../App.tsx';
import { MoreProjects } from './MoreProjects.tsx';

afterEach(cleanup);

const LIST = {
  author: { name: 'Sachin Kiran Shah', github: 'https://github.com/sachinksha' },
  projects: [
    { id: 'spicy-rummy', kind: 'game', name: 'Spicy Rummy', blurb: 'This one', url: 'https://spicy-rummy.fly.dev', source: '', show: true },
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
      ['Everything on GitHub', 'https://github.com/sachinksha'],
    ]);
  });

  it('shows nothing without a source or when the list fails', async () => {
    const { container } = render(<MoreProjects source="" />);
    expect(container.innerHTML).toBe('');
    const failing = vi.fn<typeof fetch>(async () => new Response('nope', { status: 500 }));
    const second = render(<MoreProjects source="https://collector.example" fetchList={failing} />);
    await vi.waitFor(() => expect(failing).toHaveBeenCalled());
    expect(second.container.innerHTML).toBe('');
  });
});

describe('footer dialogs', () => {
  it('opens the report form, which points to GitHub when it cannot send', async () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Report a problem' }));
    expect(screen.getByRole('dialog', { name: 'Report a problem' })).toBeTruthy();
    expect(screen.queryByLabelText(/Attach this game/)).toBeNull();
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: 'Cards overlap on my phone' } });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));
    const fallback = await screen.findByRole('link', { name: 'Open a GitHub issue instead' });
    expect(fallback.getAttribute('href')).toContain('https://github.com/sachinksha/spicy-rummy/issues/new?title=Cards+overlap+on+my+phone');
  });

  it('explains what is collected', () => {
    render(<App />);
    fireEvent.click(screen.getByRole('button', { name: 'Privacy' }));
    expect(screen.getByRole('dialog', { name: 'Privacy' }).textContent).toContain('doesn’t keep your IP address');
    // Tests have no collector configured.
    expect(screen.getByText('This copy of the game doesn’t collect anything.')).toBeTruthy();
  });
});
