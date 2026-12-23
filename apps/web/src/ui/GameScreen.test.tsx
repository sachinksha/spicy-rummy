import { DEFAULT_HOUSE_RULES, newGame, parseCards, type Seat } from '@spicy-rummy/engine';
import { mediumBot } from '@spicy-rummy/bots';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { GameService } from '../game/GameService.ts';
import { GameScreen } from './GameScreen.tsx';
import { SEAT_DISCARDS_SHOWN, SeatDiscards } from './DiscardPiles.tsx';

afterEach(cleanup);

/** A service whose bots never move (the scheduler drops timers), starting on the human's turn. */
/** `jokerFreeEnds` false gives the first deal a hidden wild joker. */
function service(jokerFreeEnds = true): GameService {
  for (let i = 0; i < 50; i++) {
    const s = new GameService({ setup: { players: 3, deals: 3, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds } }, seed: `ui-${i}`, schedule: () => null, cancel: () => {} });
    if (s.getView(0).turn === 0) return s;
  }
  throw new Error('No seed found');
}

describe('GameScreen', () => {
  it('shows 13 ungrouped cards and the draw prompt at the start', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    expect(screen.getByText('Ungrouped (13)')).toBeTruthy();
    expect(screen.getByText(/Your turn: draw/)).toBeTruthy();
  });

  it('shows no wild joker in the first deal of a 3-deal game (R7)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    expect(screen.getByLabelText('No wild joker this deal')).toBeTruthy();
  });

  it('keeps the wild joker face down until you look (R8)', () => {
    render(<GameScreen service={service(false)} onNewGame={() => {}} />);
    expect(screen.getByLabelText('Wild joker, face down')).toBeTruthy();
  });

  it('marks the drawn card as new until you touch it', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    const fresh = screen.getByLabelText(/, just drawn$/);
    fireEvent.click(fresh);
    expect(screen.queryByLabelText(/, just drawn$/)).toBeNull();
    expect(fresh.getAttribute('aria-pressed')).toBe('true');
  });

  it('shows the latest moves in the log until it is expanded', () => {
    const s = service();
    render(<GameScreen service={s} onNewGame={() => {}} />);
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    const card = s.getView(0).hand[0]!.id;
    act(() => void s.dispatch({ type: 'discard', player: 0, card }));
    for (const player of [1, 2] as Seat[]) {
      act(() => void s.dispatch({ type: 'draw', player, from: 'stock' }));
      act(() => void s.dispatch({ type: 'discard', player, card: s.getView(player).hand[0]!.id }));
    }
    const log = screen.getByRole('region', { name: 'Game log' });
    expect(within(log).getAllByRole('listitem')).toHaveLength(4);
    fireEvent.click(within(log).getByText('Show all 6 moves'));
    expect(within(log).getAllByRole('listitem')).toHaveLength(6);
  });

  it('draws from the stock, then labels groups after auto-arrange (P1)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    expect(screen.getByText('Ungrouped (14)')).toBeTruthy();
    fireEvent.click(screen.getByText('Auto-arrange'));
    expect(screen.queryByText('Ungrouped (14)')).toBeNull();
  });

  it('keeps Declare disabled until the groups are a valid declaration (P2)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    expect((screen.getByText('Declare') as HTMLButtonElement).disabled).toBe(true);
  });
});

describe('waiting for someone who has gone away (online)', () => {
  const waiting = () => {
    const s = service();
    void s.dispatch({ type: 'draw', player: 0, from: 'stock' });
    void s.dispatch({ type: 'discard', player: 0, card: s.getView(0).hand[0]!.id });
    return s;
  };

  it('says so in the turn line, with the button that keeps the game going', () => {
    const onCover = vi.fn<(seat: Seat) => void>();
    const s = waiting();
    render(<GameScreen service={s} onNewGame={() => {}} online={{ absence: (seat) => (seat === 1 ? 'left' : null), onCover, renderNotes: () => null }} />);
    expect(screen.getByText(new RegExp(`${s.nameOf(1)} left the game`))).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Let a bot play' }));
    expect(onCover).toHaveBeenCalledWith(1);
  });

  it('has no button when it is up to the host, and stays quiet about players it is not waiting for', () => {
    const s = waiting();
    const { rerender } = render(<GameScreen service={s} onNewGame={() => {}} online={{ absence: (seat) => (seat === 1 ? 'offline' : null), renderNotes: () => null }} />);
    expect(screen.getByText(/lost connection\./)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Let a bot play' })).toBeNull();
    rerender(<GameScreen service={s} onNewGame={() => {}} online={{ absence: (seat) => (seat === 2 ? 'offline' : null), renderNotes: () => null }} />);
    expect(screen.getByText(/^Waiting for/)).toBeTruthy();
  });
});

describe('table feedback: grouping and drawn card', () => {
  it('highlights the card just drawn from the stock (point 5)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    expect(screen.queryByLabelText(/just drawn/)).toBeNull();
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    expect(screen.getAllByLabelText(/just drawn/)).toHaveLength(1);
  });

  it('removes a single selected card from its group (point 2)', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    const hand = () => within(screen.getByRole('region', { name: 'Your hand' }));
    const cards = () => hand().getAllByRole('button', { pressed: false }).filter((b) => b.classList.contains('card'));
    fireEvent.click(cards()[0]!);
    fireEvent.click(cards()[0]!);
    fireEvent.click(screen.getByRole('button', { name: 'Group' }));
    expect(screen.getByText('Ungrouped (11)')).toBeTruthy();
    expect(screen.queryByText('Remove from group')).toBeNull();
    fireEvent.click(hand().getAllByRole('button').find((b) => b.classList.contains('card'))!); // first card is in the group
    fireEvent.click(screen.getByText('Remove from group'));
    expect(screen.getByText('Ungrouped (12)')).toBeTruthy();
  });
});

describe('P3 hints after a declaration', () => {
  // Bot 1 has declared; you hold a hand whose best grouping leaves 26 points.
  function showing(hints = true): GameService {
    const setup = { players: 3, deals: 3 as const, rules: { ...DEFAULT_HOUSE_RULES, jokerFreeEnds: false, hints } };
    const g = newGame(setup, 'hint-test');
    const hand = parseCards('5H 6H 7H 8H 9H 10H JH QH KC 2D 3S 4C 7C', 5000);
    const game = {
      ...g,
      deal: { ...g.deal, hands: [hand, g.deal.hands[1]!.slice(0, 13), g.deal.hands[2]!], phase: 'showing' as const, declaration: { seat: 1, groups: [] }, shown: [null, [], null] },
    };
    return new GameService({ setup, seed: 'hint-test', game, schedule: () => null, cancel: () => {} });
  }

  it('shows your points, the best possible, and fills in the best grouping', () => {
    render(<GameScreen service={showing()} onNewGame={() => {}} />);
    expect(screen.getByText(/Your groups leave/).textContent).toContain('91');
    expect(screen.getByText(/The best grouping leaves/).textContent).toContain('26');
    fireEvent.click(screen.getByText('Use best grouping'));
    expect(screen.getByText(/That is the lowest possible/)).toBeTruthy();
  });

  it('asks before showing a hand that could cost fewer points', () => {
    const confirm = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const svc = showing();
    render(<GameScreen service={svc} onNewGame={() => {}} />);
    fireEvent.click(screen.getByText('Show hand'));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('save 65 points'));
    expect(svc.getView(0).seats[0]!.shownGroups).toBeNull();
    confirm.mockRestore();
  });

  it('only shows your own points when hints are off', () => {
    render(<GameScreen service={showing(false)} onNewGame={() => {}} />);
    expect(screen.getByText(/Your groups leave/)).toBeTruthy();
    expect(screen.queryByText('Use best grouping')).toBeNull();
  });
});

describe('GameScreen between deals', () => {
  it('starts every deal with an empty layout, not groups left over from the last deal', () => {
    const s = service(false);
    render(<GameScreen service={s} onNewGame={() => {}} />);
    const cards = screen.getByText('Ungrouped (13)').closest('.group')!.querySelectorAll('[data-card-id]');
    for (const c of [...cards]) fireEvent.click(within(c as HTMLElement).getByRole('button'));
    fireEvent.click(screen.getByRole('button', { name: 'Group' }));
    expect(screen.queryByText('Ungrouped (13)')).toBeNull();
    const firstHand = new Set(s.getView(0).hand.map((c) => c.id));

    // Every seat plays as the medium bot until the second deal starts.
    for (let i = 0; i < 3000 && s.getView(0).dealIndex === 0; i++) {
      const first = s.getView(0);
      const seat = first.status === 'between-deals' ? 0 : first.phase === 'showing' ? first.seats.find((x) => x.shownGroups === null)!.seat : first.turn;
      const view = s.getView(seat);
      const action = view.status === 'between-deals' ? { type: 'nextDeal' as const } : mediumBot.choose(view);
      if (!action) break;
      act(() => void s.dispatch(action));
    }
    expect(s.getView(0).dealIndex).toBe(1);
    // The bug needs card ids from the old groups to come back in the new hand; make sure they do.
    expect(s.getView(0).hand.some((c) => firstHand.has(c.id))).toBe(true);
    expect(screen.getByText('Ungrouped (13)')).toBeTruthy();
  });
});

describe('R30 discards at each seat', () => {
  it('shows your latest discards at your seat and opens every player’s full list from there', () => {
    const s = service();
    render(<GameScreen service={s} onNewGame={() => {}} />);
    expect(screen.queryByRole('button', { name: /Show all discards/ })).toBeNull(); // nothing thrown yet
    fireEvent.click(screen.getByLabelText('Draw from the stock'));
    const card = s.getView(0).hand[0]!;
    act(() => void s.dispatch({ type: 'discard', player: 0, card: card.id }));
    const seat = screen.getByRole('button', { name: /^You discarded 1, latest .*Show all discards/ });
    expect(seat.querySelectorAll(`[data-discard-id="${card.id}"]`)).toHaveLength(1);
    fireEvent.click(seat);
    const dialog = screen.getByRole('dialog', { name: 'Discards this deal' });
    expect(within(dialog).getByLabelText('You discarded 1 cards')).toBeTruthy();
    expect(dialog.querySelector('.discard-row.focus')?.textContent).toContain('You');
    fireEvent.click(within(dialog).getByText('Close'));
    expect(screen.queryByRole('dialog', { name: 'Discards this deal' })).toBeNull();
  });

  it('keeps only the last few on the table, with a count of the rest', () => {
    const view = service().getView(0);
    const thrown = view.hand.slice(0, 5).map((card) => ({ seat: 1, card, takenBy: null, reshuffled: false, sawWildJoker: false }));
    const onOpen = vi.fn<(seat: Seat) => void>();
    render(<SeatDiscards view={{ ...view, discards: thrown }} seat={1} onOpen={onOpen} />);
    const button = screen.getByRole('button', { name: /discarded 5, latest .*Show all discards/ });
    const shown = [...button.querySelectorAll('[data-discard-id]')].map((e) => Number(e.getAttribute('data-discard-id')));
    expect(shown).toEqual(thrown.slice(-SEAT_DISCARDS_SHOWN).map((d) => d.card.id)); // newest last
    expect(button.textContent).toContain(`+${5 - SEAT_DISCARDS_SHOWN}`);
    fireEvent.click(button);
    expect(onOpen).toHaveBeenCalledWith(1);
  });
});

describe('GameScreen keyboard', () => {
  const press = (key: string, init: KeyboardEventInit = {}) => fireEvent.keyDown(document.activeElement ?? document.body, { key, ...init });
  const focusedLabel = () => document.activeElement?.getAttribute('aria-label') ?? '';

  it('draws with S, lands the cursor on the new card, and discards it with X', () => {
    const s = service();
    render(<GameScreen service={s} onNewGame={() => {}} />);
    press('s');
    expect(s.getView(0).hand).toHaveLength(14);
    expect(focusedLabel()).toMatch(/, just drawn$/);
    const ask = vi.spyOn(window, 'confirm').mockReturnValue(true);
    press('x');
    ask.mockRestore();
    expect(s.getView(0).hand).toHaveLength(13);
    expect(s.getView(0).turn).toBe(1);
  });

  it('moves the cursor with the arrows and groups with G', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    press('ArrowRight');
    const first = focusedLabel();
    expect(first).not.toBe('');
    press('ArrowRight');
    expect(focusedLabel()).not.toBe(first);
    press('ArrowLeft');
    expect(focusedLabel()).toBe(first);
    press('g');
    expect(screen.getByText('Ungrouped (12)')).toBeTruthy();
    // The cursor follows the card into its new group.
    expect(focusedLabel()).toBe(first);
    press('u');
    expect(screen.getByText('Ungrouped (13)')).toBeTruthy();
  });

  it('adds selected cards to a numbered group and slides cards with Shift+arrows', () => {
    render(<GameScreen service={service()} onNewGame={() => {}} />);
    press('ArrowRight');
    press('g');
    press('End');
    const last = focusedLabel();
    press('1');
    const group = screen.getByText('Ungrouped (11)');
    expect(group).toBeTruthy();
    expect(focusedLabel()).toBe(last);
    // Two cards in group 1: slide the cursor card left, then out to the ungrouped row.
    press('ArrowLeft', { shiftKey: true });
    press('ArrowRight', { shiftKey: true });
    press('ArrowRight', { shiftKey: true });
    expect(screen.getByText('Ungrouped (12)')).toBeTruthy();
  });

  it('opens the shortcut list with ? and ignores game keys while it is open', () => {
    const s = service();
    render(<GameScreen service={s} onNewGame={() => {}} />);
    press('?');
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toBeTruthy();
    press('s');
    expect(s.getView(0).hand).toHaveLength(13);
  });
});
