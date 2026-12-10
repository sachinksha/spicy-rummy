import { DEFAULT_HOUSE_RULES } from '@spicy-rummy/engine';
import type { BotLevel } from '@spicy-rummy/bots';
import type { ClientMessage, RoomInfo } from '@spicy-rummy/protocol';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Lobby } from './Lobby.tsx';
import { Presence } from './Presence.tsx';

afterEach(cleanup);

const room: RoomInfo = {
  code: 'K7QX',
  phase: 'lobby',
  setup: { players: 3, deals: 3, rules: DEFAULT_HOUSE_RULES },
  seats: [
    { seat: 0, name: 'Asha', kind: 'human', bot: null, connected: true, host: true },
    { seat: 1, name: 'Ravi', kind: 'human', bot: null, connected: false, host: false },
    { seat: 2, name: null, kind: 'empty', bot: null, connected: false, host: false },
  ],
};

describe('Lobby', () => {
  it('lets the host seat a bot, change settings, and start only when every seat is filled', () => {
    const onSend = vi.fn<(m: Exclude<ClientMessage, { type: 'hello' | 'act' }>) => void>();
    render(<Lobby room={room} seat={0} error={null} onSend={onSend} onLeave={() => {}} />);
    expect(screen.getByText(/\/r\/K7QX$/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Fill every seat to start' }) as HTMLButtonElement).disabled).toBe(true);

    fireEvent.change(screen.getByLabelText('Seat 3'), { target: { value: 'hard' } });
    expect(onSend).toHaveBeenLastCalledWith({ type: 'setBot', seat: 2, level: 'hard' });

    fireEvent.click(screen.getByLabelText('5', { selector: 'input[name="lobby-deals"]' }));
    expect(onSend).toHaveBeenLastCalledWith({ type: 'configure', setup: { ...room.setup, deals: 5 } });
    // Two people have joined, so fewer than 2 seats is impossible anyway; 2 stays allowed.
    expect((screen.getByLabelText('2', { selector: 'input[name="lobby-players"]' }) as HTMLInputElement).disabled).toBe(false);

    const full: RoomInfo = { ...room, seats: room.seats.map((s) => (s.kind === 'empty' ? { ...s, kind: 'bot', bot: 'hard', name: 'Bot 3', connected: true } : s)) };
    cleanup();
    render(<Lobby room={full} seat={0} error={null} onSend={onSend} onLeave={() => {}} />);
    fireEvent.click(screen.getByRole('button', { name: 'Start game' }));
    expect(onSend).toHaveBeenLastCalledWith({ type: 'start' });
  });

  it('shows everyone else the settings without controls', () => {
    render(<Lobby room={room} seat={1} error={null} onSend={() => {}} onLeave={() => {}} />);
    expect(screen.getByText('3 players · 3 deals')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Start/ })).toBeNull();
    expect(screen.getByText(/Waiting for the host/)).toBeTruthy();
  });
});

describe('Presence', () => {
  it('offers the host a bot for an offline player, and to give the seat back', () => {
    const onHandToBot = vi.fn<(seat: number, level: BotLevel | null) => void>();
    const playing: RoomInfo = { ...room, phase: 'playing' };
    const { rerender } = render(<Presence room={playing} seat={0} onHandToBot={onHandToBot} />);
    fireEvent.click(screen.getByRole('button', { name: 'Let a bot play' }));
    expect(onHandToBot).toHaveBeenLastCalledWith(1, 'medium');
    const covered: RoomInfo = { ...playing, seats: playing.seats.map((s) => (s.seat === 1 ? { ...s, bot: 'medium' } : s)) };
    rerender(<Presence room={covered} seat={0} onHandToBot={onHandToBot} />);
    fireEvent.click(screen.getByRole('button', { name: 'Give seat back' }));
    expect(onHandToBot).toHaveBeenLastCalledWith(1, null);
  });

  it('shows no host buttons to other players', () => {
    render(<Presence room={{ ...room, phase: 'playing' }} seat={1} onHandToBot={() => {}} />);
    expect(screen.queryByRole('button')).toBeNull();
  });
});
