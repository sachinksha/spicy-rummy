import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { ONLINE_URL, resetOnlineSupport } from '../game/online.ts';
import { OnlineRoom } from './OnlineRoom.tsx';
import { FREE_SERVER_NOTE, PlayOnline } from './PlayOnline.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetOnlineSupport();
});

/** /api/info as a game server answers it (JSON), or as a static site does (its HTML page). */
function serve(info: { hosted: boolean } | 'static') {
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      info === 'static'
        ? new Response('<!doctype html>', { status: 404, headers: { 'content-type': 'text/html' } })
        : new Response(JSON.stringify({ addresses: [], ...info }), { headers: { 'content-type': 'application/json' } }),
    ),
  );
}

describe('PlayOnline', () => {
  it('offers rooms and notes the free server limits when hosted', async () => {
    serve({ hosted: true });
    render(<PlayOnline onOnline={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Create a room' })).toBeTruthy();
    expect(screen.getByText(FREE_SERVER_NOTE)).toBeTruthy();
  });

  it('offers rooms without the note on a home-network server', async () => {
    serve({ hosted: false });
    render(<PlayOnline onOnline={() => {}} />);
    expect(await screen.findByRole('button', { name: 'Create a room' })).toBeTruthy();
    expect(screen.queryByText(FREE_SERVER_NOTE)).toBeNull();
  });

  it('links to the online site where no game server answers', async () => {
    serve('static');
    render(<PlayOnline onOnline={() => {}} />);
    const link = await screen.findByRole('link', { name: /Open the game on/ });
    expect(link.getAttribute('href')).toBe(ONLINE_URL);
    expect(screen.queryByRole('button', { name: 'Create a room' })).toBeNull();
  });
});

describe('OnlineRoom', () => {
  it('sends a room link opened on a static site to the same room online', async () => {
    serve('static');
    render(<OnlineRoom code="AB12" onLeave={() => {}} onPlaying={() => {}} />);
    const link = await screen.findByRole('link', { name: /Open room AB12/ });
    expect(link.getAttribute('href')).toBe(`${ONLINE_URL}/r/AB12`);
  });
});
