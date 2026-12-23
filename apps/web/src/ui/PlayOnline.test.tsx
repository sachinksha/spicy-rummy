import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { findRoomLink, lastRoom, ONLINE_URL, rememberRoom, resetOnlineSupport, saveToken } from '../game/online.ts';
import { RejoinRoom } from './RejoinRoom.tsx';
import { OnlineRoom } from './OnlineRoom.tsx';
import { FREE_SERVER_NOTE, PlayOnline } from './PlayOnline.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  resetOnlineSupport();
  localStorage.clear();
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

describe('getting to a room', () => {
  it('finds the room in a link, the app’s own link, or a whole message', () => {
    expect(findRoomLink('Join my game! https://rummy.sachinkiranshah.com/r/k7qx see you')).toBe('K7QX');
    expect(findRoomLink('com.sachinkiranshah.spicyrummy://join?room=K7QX')).toBe('K7QX');
    expect(findRoomLink('K7QX')).toBeNull();
    expect(findRoomLink('https://example.com/r/toolongtobearoom')).toBeNull();
  });

  it('takes a pasted link where the code goes', async () => {
    serve({ hosted: true });
    render(<PlayOnline onOnline={() => {}} />);
    const box = (await screen.findByLabelText('Room code or link')) as HTMLInputElement;
    fireEvent.change(box, { target: { value: 'https://rummy.sachinkiranshah.com/r/K7QX' } });
    expect(box.value).toBe('K7QX');
  });

  it('finds the server once the phone is back online, without a reload', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => Promise.reject(new TypeError('offline'))));
    render(<PlayOnline onOnline={() => {}} />);
    await screen.findByText(/Online rooms aren’t available|Can’t reach/);
    serve({ hosted: true });
    window.dispatchEvent(new Event('online'));
    expect(await screen.findByRole('button', { name: 'Create a room' })).toBeTruthy();
  });
});

describe('RejoinRoom', () => {
  const answer = (status: number) => vi.stubGlobal('fetch', vi.fn(async () => new Response('{"code":"K7QX"}', { status, headers: { 'content-type': 'application/json' } })));

  it('offers the way back to a room this device has a seat in', async () => {
    saveToken('K7QX', 'secret');
    rememberRoom('K7QX');
    answer(200);
    const onOnline = vi.fn<(code: string) => void>();
    render(<RejoinRoom onOnline={onOnline} />);
    fireEvent.click(await screen.findByRole('button', { name: 'Rejoin' }));
    expect(onOnline).toHaveBeenCalledWith('K7QX');
    fireEvent.click(screen.getByRole('button', { name: 'Dismiss' }));
    expect(lastRoom()).toBeNull();
  });

  it('forgets a room that has been cleared, and one without a seat', async () => {
    rememberRoom('K7QX');
    expect(lastRoom()).toBeNull();
    saveToken('K7QX', 'secret');
    answer(404);
    render(<RejoinRoom onOnline={() => {}} />);
    await waitFor(() => expect(lastRoom()).toBeNull());
    expect(screen.queryByRole('button')).toBeNull();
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
