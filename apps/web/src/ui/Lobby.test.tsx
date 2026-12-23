import { DEFAULT_HOUSE_RULES } from '@spicy-rummy/engine';
import type { BotLevel } from '@spicy-rummy/bots';
import type { ClientMessage, RoomInfo } from '@spicy-rummy/protocol';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { Lobby } from './Lobby.tsx';
import { AwayNotes, Presence } from './Presence.tsx';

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

  it('lets the host remove a person, after asking', () => {
    const onSend = vi.fn<(m: Exclude<ClientMessage, { type: 'hello' | 'act' }>) => void>();
    const ask = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
    render(<Lobby room={room} seat={0} error={null} onSend={onSend} onLeave={() => {}} />);
    expect(screen.getAllByRole('button', { name: /^Remove/ })).toHaveLength(1); // not the host themselves
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ravi' }));
    expect(onSend).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole('button', { name: 'Remove Ravi' }));
    expect(onSend).toHaveBeenLastCalledWith({ type: 'remove', seat: 1 });
    ask.mockRestore();
    cleanup();
    render(<Lobby room={room} seat={1} error={null} onSend={onSend} onLeave={() => {}} />);
    expect(screen.queryByRole('button', { name: /^Remove/ })).toBeNull();
  });

  it('shows everyone else the settings without controls', () => {
    render(<Lobby room={room} seat={1} error={null} onSend={() => {}} onLeave={() => {}} />);
    expect(screen.getByText('3 players · 3 deals')).toBeTruthy();
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.queryByRole('button', { name: /Start/ })).toBeNull();
    expect(screen.getByText(/Waiting for the host/)).toBeTruthy();
  });
});

describe('players who are away', () => {
  const playing: RoomInfo = { ...room, phase: 'playing', seats: [room.seats[0]!, room.seats[1]!, { seat: 2, name: 'Meena', kind: 'human', bot: null, connected: true, host: false }] };
  const change = (seat: number, by: Partial<RoomInfo['seats'][number]>): RoomInfo => ({ ...playing, seats: playing.seats.map((s) => (s.seat === seat ? { ...s, ...by } : s)) });

  it('says in the row of players who left and who lost connection', () => {
    const { rerender } = render(<Presence room={playing} seat={0} />);
    expect(screen.getAllByRole('listitem').map((li) => li.textContent)).toEqual(['You', 'Ravioffline', 'Meena']);
    rerender(<Presence room={change(1, { left: true })} seat={0} />);
    expect(screen.getByText('left')).toBeTruthy();
    rerender(<Presence room={change(1, { left: true, bot: 'medium' })} seat={0} />);
    expect(screen.getByText('bot')).toBeTruthy();
  });

  it('offers the host a bot for them, and to give the seat back', () => {
    const onHandToBot = vi.fn<(seat: number, level: BotLevel | null) => void>();
    const { rerender } = render(<AwayNotes room={playing} seat={0} except={null} onHandToBot={onHandToBot} />);
    expect(screen.getByText(/Ravi lost connection/)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Let a bot play' }));
    expect(onHandToBot).toHaveBeenLastCalledWith(1, 'medium');
    rerender(<AwayNotes room={change(1, { bot: 'medium', left: true })} seat={0} except={null} onHandToBot={onHandToBot} />);
    fireEvent.click(screen.getByRole('button', { name: 'Give seat back' }));
    expect(onHandToBot).toHaveBeenLastCalledWith(1, null);
  });

  it('leaves it to the host while they are here, and to anyone once the host is gone', () => {
    const onHandToBot = vi.fn<(seat: number, level: BotLevel | null) => void>();
    const { rerender } = render(<AwayNotes room={playing} seat={2} except={null} onHandToBot={onHandToBot} />);
    expect(screen.queryByRole('button')).toBeNull();
    expect(screen.getByText(/The host can let a bot play/)).toBeTruthy();
    rerender(<AwayNotes room={change(0, { connected: false, left: true })} seat={2} except={1} onHandToBot={onHandToBot} />);
    expect(screen.getByText(/Asha left the game/)).toBeTruthy();
    expect(screen.queryByText(/Ravi/)).toBeNull(); // the turn line says it
    fireEvent.click(screen.getByRole('button', { name: 'Let a bot play' }));
    expect(onHandToBot).toHaveBeenLastCalledWith(0, 'medium');
    // Still theirs to do once a bot plays for the host.
    rerender(<AwayNotes room={change(0, { connected: false, bot: 'medium' })} seat={2} except={null} onHandToBot={onHandToBot} />);
    expect(screen.getAllByRole('button').map((b) => b.textContent)).toEqual(['Let a bot play']);
  });
});
