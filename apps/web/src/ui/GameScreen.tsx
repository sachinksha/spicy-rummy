import { bestArrangement, formedMelds, solveDeclaration } from '@spicy-rummy/bots';
import type { CardId, GameAction, Seat } from '@spicy-rummy/engine';
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import type { GameClient } from '@spicy-rummy/protocol';
import { SeatNamesContext } from '../game/names.ts';
import { arrayMove } from '@dnd-kit/sortable';
import { cardsOf, declareStatus, sortGroups, discardWarning, moveCards, type DropTarget, openCardHint, moveToGroup, orderGroup, previewPoints, reconcile, removeFromGroups, sameGrouping } from '../game/handLayout.ts';
import { useGameLog, usePlayerView } from '../game/useGame.ts';
import { trackLeave, useGameTelemetry, type GameInfo } from '../telemetry/gameEvents.ts';
import { CardFlights } from './CardFlights.tsx';
import { DealResult } from './DealResult.tsx';
import { useScrollToTopOnChange } from './scrollToTop.ts';
import { DiscardsDialog } from './DiscardPiles.tsx';
import { Hand } from './Hand.tsx';
import { RulesDialog } from './Rules.tsx';
import { Logo } from './Logo.tsx';
import { SettingsDialog } from './Settings.tsx';
import { GameMenu } from './GameMenu.tsx';
import { absenceText, type Absence } from './Presence.tsx';
import { onSoundSetting, soundEnabled } from '../game/sound.ts';
import { useSounds } from '../game/useSounds.ts';
import { playSound } from '../game/sound.ts';
import { Celebration, useEndMoment } from './Celebration.tsx';
import { SidePanel } from './SidePanel.tsx';
import { Table } from './Table.tsx';
import { IS_TOUCH, useShortcuts } from '../game/useShortcuts.ts';
import { focusCard, focusedCard, handCards, handRows, useHandCursor } from './handFocus.ts';
import { ShortcutsDialog } from './Shortcuts.tsx';
import { KeyHint, KeysTip, useKeysTip } from './KeyHint.tsx';

/** Shared so a new deal's empty layout keeps the same identity between renders. */
const NO_GROUPS: CardId[][] = [];

type GameScreenProps = {
  service: GameClient;
  onNewGame: () => void;
  /** Online: "Leave room" instead of "New game", and what to show about players who are away. */
  online?: {
    absence: (seat: Seat) => Absence | null;
    /** Lets a bot play for someone away; missing when that's up to the host. */
    onCover?: (seat: Seat) => void;
    /** Notes for below the hand, except about the player the turn line already covers. */
    renderNotes: (except: Seat | null) => ReactNode;
    /** The host's dialog for removing players; missing for everyone else. */
    renderPlayers?: (onClose: () => void) => ReactNode;
  };
  /** Shown under the header (online: connection banner and who's connected). */
  header?: ReactNode;
  /** For analytics: which game this is. Memoize it; without it nothing is reported. */
  info?: GameInfo | undefined;
};

export function GameScreen({ service, onNewGame, online, header, info }: GameScreenProps) {
  const view = usePlayerView(service);
  const log = useGameLog(service);
  useSounds(view, log);
  useGameTelemetry(service, view, log, info);
  const [endMoment, clearEndMoment] = useEndMoment(view);
  // Groups belong to one deal. Card ids are positions in the shoe and every deal reuses the
  // shoe, so groups kept from the last deal would regroup whichever of those ids came back.
  const dealKey = `${view.dealIndex}:${view.history.length}`;
  const [savedGroups, setSavedGroups] = useState<{ deal: string; groups: CardId[][] }>({ deal: dealKey, groups: [] });
  const groups = savedGroups.deal === dealKey ? savedGroups.groups : NO_GROUPS;
  const setGroups = (next: CardId[][]) => setSavedGroups({ deal: dealKey, groups: next });
  const [selected, setSelected] = useState<ReadonlySet<CardId>>(new Set());
  const [error, setError] = useState<{ message: string; rule: string } | null>(null);
  // The rules dialog, optionally opened at one rule (from an error message).
  const [rulesAt, setRulesAt] = useState<string | null | false>(false);
  // R30: whose discards the full list opened at; false while it's closed.
  const [discardsAt, setDiscardsAt] = useState<Seat | null | false>(false);
  const closeDiscards = useCallback(() => setDiscardsAt(false), []);
  const closeRules = useCallback(() => setRulesAt(false), []);
  const [keysOpen, setKeysOpen] = useState(false);
  const closeKeys = useCallback(() => setKeysOpen(false), []);
  const [menu, setMenu] = useState<'menu' | 'settings' | 'players' | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const sound = useSyncExternalStore(onSoundSetting, soundEnabled);
  useHandCursor();
  // A new deal or a redeal starts when play resumes after the result: bring the table back into
  // view if the long result (or a long hand) left the page scrolled down. Moves within a deal
  // never scroll the page.
  useScrollToTopOnChange(view.status === 'playing' ? dealKey : null);

  // Point 5: remember which card just arrived so the hand can highlight it until it leaves or the next draw.
  const [drawn, setDrawn] = useState<CardId | null>(null);
  const previousHand = useRef<ReadonlySet<CardId> | null>(null);
  useEffect(() => {
    const ids = new Set(view.hand.map((c) => c.id));
    const before = previousHand.current;
    previousHand.current = ids;
    if (before === null) return;
    const added = [...ids].filter((id) => !before.has(id));
    if (added.length === 1) setDrawn(added[0]!);
    else if (ids.size < before.size) setDrawn(null);
  }, [view.hand]);

  // UI state follows the hand: cards that left are dropped, new cards land ungrouped.
  // Groups follow the default priority order (sortGroups) until the player drags one; that
  // manual order then sticks for the rest of the deal, or until Sort groups / Auto-arrange.
  const [manualDeal, setManualDeal] = useState<string | null>(null);
  const manualOrder = manualDeal === dealKey;
  const layout = useMemo(() => {
    const reconciled = reconcile(groups, view.hand);
    return manualOrder ? reconciled : { ...reconciled, groups: sortGroups(reconciled.groups, view.hand, view.meldContext) };
  }, [groups, view.hand, view.meldContext, manualOrder]);
  const liveSelection = new Set([...selected].filter((id) => view.hand.some((c) => c.id === id)));
  const status = declareStatus(view, layout);

  const has = (type: GameAction['type']) => view.legal.some((a) => a.type === type);
  const canDraw = (from: 'stock' | 'open') => view.legal.some((a) => a.type === 'draw' && a.from === from);
  const onlySelected = liveSelection.size === 1 ? [...liveSelection][0]! : null;
  const canDiscard = onlySelected !== null && view.legal.some((a) => a.type === 'discard' && a.card === onlySelected);
  const mustShow = view.phase === 'showing' && view.declaration?.seat !== view.seat && view.seats[view.seat]?.shownGroups === null;
  const hintsOn = view.setup.rules.hints;
  const myPoints = previewPoints(view, layout);
  // P3: after a declaration, find the grouping with the fewest points (R26).
  const best = useMemo(() => (mustShow && hintsOn ? bestArrangement(view.hand, view.meldContext) : null), [mustShow, hintsOn, view.hand, view.meldContext]);
  const canSave = best !== null && myPoints > best.points;

  // Offline the answer is immediate; online it comes back from the server.
  const send = async (action: GameAction) => {
    const result = await service.dispatch(action);
    setError(result.ok ? null : result.error);
    if (result.ok) setSelected(new Set());
  };

  // The "new" highlight is for finding the drawn card: once the player touches or moves it, it has been found.
  const found = (ids: readonly CardId[]) => {
    if (drawn !== null && ids.includes(drawn)) setDrawn(null);
  };

  const toggle = (id: CardId) => {
    found([id]);
    const next = new Set(liveSelection);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setSelected(next);
  };

  // Point 1: a group's cards are laid out in order (runs low to high, jokers in gaps) whenever cards join it.
  const ordered = (ids: CardId[]) => orderGroup(cardsOf(ids, view.hand), view.meldContext).map((c) => c.id);

  const groupSelected = (target: number, ids: CardId[] = [...liveSelection]) => {
    found(ids);
    setGroups(moveToGroup(layout.groups, ids, target, ordered));
    setSelected(new Set());
  };

  // Point 2: take just the selected cards out of their groups.
  const selectedInGroups = [...liveSelection].some((id) => layout.groups.some((g) => g.includes(id)));
  const removeSelected = (ids: CardId[] = [...liveSelection]) => {
    setGroups(removeFromGroups(layout.groups, ids));
    setSelected(new Set());
  };

  const applyGroups = (next: readonly (readonly CardId[])[]) => {
    setGroups(next.map((g) => ordered([...g])));
    setSelected(new Set());
  };

  // Arranges a winning declaration when there is one (leaving the finish card ungrouped),
  // otherwise the grouping with the fewest points.
  // Plays its own sound: it's local to this player, so it isn't in the log that useSounds reads.
  const autoArrange = () => {
    setManualDeal(null);
    const win = view.turn === view.seat && view.phase === 'discard' ? solveDeclaration(view.hand, view.meldContext) : null;
    // Without a pure sequence every card counts (R26), so the lowest-points grouping is empty;
    // show the melds the hand already forms instead, which is what a player would lay out.
    const lowest = win ? [] : bestArrangement(view.hand, view.meldContext).groups;
    const next = win ? win.groups : (lowest.length > 0 ? lowest : formedMelds(view.hand, view.meldContext).groups).map((g) => g.map((c) => c.id));
    // Cards moving get the shove sound; a hand already arranged gets only a soft tap.
    playSound(sameGrouping(next, layout.groups) ? 'arrangeNone' : 'arrange');
    applyGroups(next);
  };

  const showHand = () => {
    if (!mustShow) return;
    if (canSave && !confirm(`You could save ${myPoints - best.points} points by grouping differently. Show your hand anyway?`)) return;
    send({ type: 'showHand', player: view.seat, groups: layout.groups });
  };

  // P3: ask only before a discard that is surely a mistake (a joker, or breaking a pure sequence or London).
  const discardSelected = () => {
    if (onlySelected === null) return;
    const warn = discardWarning(view, layout, onlySelected);
    if (warn && !confirm(`${warn}. Discard it anyway?`)) return;
    send({ type: 'discard', player: view.seat, card: onlySelected });
  };
  const declare = () => status.ready && status.finish !== null && send({ type: 'declare', player: view.seat, finish: status.finish, groups: layout.groups });
  const dropCost = view.seats[view.seat]?.hadTurn ? 40 : 20;
  const drop = () => {
    if (confirm(`Drop out of this deal for ${dropCost} points?`)) send({ type: 'drop', player: view.seat });
  };
  const openHint = openCardHint(view);

  // Keyboard play. The cursor is focus on a card (handFocus.ts); actions take the selected
  // cards, or the card under the cursor when nothing is selected.
  const cursorOrSelection = (): CardId[] => {
    if (liveSelection.size > 0) return [...liveSelection];
    const id = focusedCard();
    return id === null ? [] : [id];
  };
  // After a draw from the keyboard, the cursor jumps to the card that arrived.
  const focusOnDraw = useRef(false);
  useEffect(() => {
    if (drawn === null || !focusOnDraw.current) return;
    focusOnDraw.current = false;
    focusCard(drawn);
  }, [drawn]);
  const draw = (from: 'stock' | 'open') => {
    if (!canDraw(from)) return false;
    focusOnDraw.current = true;
    send({ type: 'draw', player: view.seat, from });
  };
  // Puts the cursor on a card when it isn't on one yet: the card just drawn, or the first.
  const startCursor = () => {
    const cards = handCards();
    const start = (drawn !== null && cards.find((b) => b.closest(`[data-card-id="${drawn}"]`))) || cards[0];
    start?.focus();
    return start !== undefined;
  };
  const keysTip = useKeysTip();
  const step = (by: number | 'first' | 'last') => {
    if (keysTip.shown) keysTip.done();
    const cards = handCards();
    const at = cards.indexOf(document.activeElement as HTMLButtonElement);
    if (at < 0 && typeof by === 'number') return startCursor();
    const next = by === 'first' ? 0 : by === 'last' ? cards.length - 1 : Math.max(0, Math.min(cards.length - 1, at + by));
    cards[next]?.focus();
  };
  const stepRow = (by: number) => {
    if (keysTip.shown) keysTip.done();
    const rows = handRows();
    const row = rows.findIndex((r) => r.includes(document.activeElement as HTMLButtonElement));
    if (row < 0) return startCursor();
    const target = rows[Math.max(0, Math.min(rows.length - 1, row + by))]!;
    const column = rows[row]!.indexOf(document.activeElement as HTMLButtonElement);
    target[Math.min(column, target.length - 1)]?.focus();
  };
  // Shift+arrow: slide the card under the cursor one place, into the next group at either end.
  const nudge = (dir: -1 | 1) => {
    const id = focusedCard();
    if (id === null) return false;
    const { groups: gs } = layout;
    const g = gs.findIndex((group) => group.includes(id));
    let target: DropTarget | null = null;
    if (g < 0) {
      // The ungrouped row keeps itself sorted; left moves the card to the end of the last group.
      if (dir === -1 && gs.length > 0) target = { kind: 'group', index: gs.length - 1, position: gs.at(-1)!.length };
    } else {
      const i = gs[g]!.indexOf(id);
      if (i + dir >= 0 && i + dir < gs[g]!.length) target = { kind: 'group', index: g, position: dir === 1 ? i + 2 : i - 1 };
      else if (dir === -1) target = g > 0 ? { kind: 'group', index: g - 1, position: gs[g - 1]!.length } : null;
      else target = g < gs.length - 1 ? { kind: 'group', index: g + 1, position: 0 } : { kind: 'ungrouped' };
      // Crossing into another group would re-sort the groups under the cursor, so keep their order.
      if (target && !(target.kind === 'group' && target.index === g)) setManualDeal(dealKey);
    }
    if (!target) return;
    found([id]);
    setGroups(moveCards(layout.groups, [id], target, ordered));
  };
  const discardKey = () => {
    const id = liveSelection.size === 1 ? onlySelected : liveSelection.size === 0 ? focusedCard() : null;
    if (id === null || !view.legal.some((a) => a.type === 'discard' && a.card === id)) return false;
    const warn = discardWarning(view, layout, id);
    if (warn && !confirm(`${warn}. Discard it anyway?`)) return;
    send({ type: 'discard', player: view.seat, card: id });
  };
  const onCards = (act: (ids: CardId[]) => void | false) => {
    const ids = cursorOrSelection();
    return ids.length === 0 ? false : act(ids);
  };
  const addTo = (group: number) => (group < layout.groups.length ? onCards((ids) => groupSelected(group, ids)) : false);
  const playing = view.status !== 'between-deals' && view.status !== 'finished';
  // Offline only: after dropping, skip the bots' remaining moves (the rest of the deal can take a
  // while). Not after a declaration: the bots' hands follow in a second or two, so the button
  // would only flash up.
  const me = view.seats[view.seat];
  const canSkip = service.finishDeal !== undefined && playing && me?.dropped != null;
  const skip = () => (canSkip ? service.finishDeal?.() : false);
  useShortcuts(
    {
      ArrowLeft: () => step(-1),
      ArrowRight: () => step(1),
      ArrowUp: () => stepRow(-1),
      ArrowDown: () => stepRow(1),
      Home: () => step('first'),
      End: () => step('last'),
      'shift+ArrowLeft': () => nudge(-1),
      'shift+ArrowRight': () => nudge(1),
      // On a card (or any button) Space and Enter act as a click; on the page they find the hand.
      ' ': () => (document.activeElement instanceof HTMLElement && document.activeElement !== document.body ? false : startCursor()),
      Escape: () => (liveSelection.size > 0 ? setSelected(new Set()) : false),
      s: () => draw('stock'),
      o: () => draw('open'),
      x: discardKey,
      Delete: discardKey,
      g: () => onCards((ids) => groupSelected(layout.groups.length, ids)),
      // Written out: building these in a loop at render time costs the component its memoization.
      '1': () => addTo(0),
      '2': () => addTo(1),
      '3': () => addTo(2),
      '4': () => addTo(3),
      '5': () => addTo(4),
      '6': () => addTo(5),
      '7': () => addTo(6),
      '8': () => addTo(7),
      '9': () => addTo(8),
      u: () => onCards((ids) => (ids.some((id) => layout.groups.some((g) => g.includes(id))) ? removeSelected(ids) : false)),
      'shift+u': () => {
        const id = focusedCard();
        const g = id === null ? -1 : layout.groups.findIndex((group) => group.includes(id));
        if (g < 0) return false;
        setGroups(layout.groups.filter((_, i) => i !== g).map((group) => [...group]));
      },
      a: autoArrange,
      d: () => (mustShow ? showHand() : status.ready ? void declare() : false),
      q: () => (has('drop') ? drop() : false),
      z: () => (has('undoDiscard') ? void send({ type: 'undoDiscard', player: view.seat }) : false),
      'mod+z': () => (has('undoDiscard') ? void send({ type: 'undoDiscard', player: view.seat }) : false),
      r: () => (has('requestRedeal') ? void send({ type: 'requestRedeal', player: view.seat }) : false),
      w: () => (has('seeWildJoker') ? void send({ type: 'seeWildJoker', player: view.seat }) : false),
      v: () => setDiscardsAt(null),
      f: skip,
      '?': () => setKeysOpen(true),
    },
    playing && rulesAt === false && discardsAt === false && !keysOpen && menu === null,
  );
  // Title text naming a button's key, on devices with a keyboard.
  const key = (label: string, k: string) => (IS_TOUCH ? {} : { title: `${label} (${k})`, 'aria-keyshortcuts': k });

  const leave = () => {
    const question = online ? 'Leave the room? Your seat is kept: come back from the start screen, or with the room link.' : 'Abandon this game and start a new one?';
    if (view.status !== 'finished' && !confirm(question)) return;
    trackLeave(service, info);
    onNewGame();
  };

  // Online: whoever the table is waiting for, if they have gone away.
  const waitedFor = !playing ? [] : view.phase === 'showing' ? view.seats.flatMap((s, seat) => (s.shownGroups === null && !s.dropped && seat !== view.declaration?.seat ? [seat] : [])) : [view.turn];
  const awaySeat = (online && waitedFor.find((s) => s !== view.seat && online.absence(s) !== null)) ?? null;
  const away = awaySeat !== null && !mustShow ? { seat: awaySeat, text: absenceText(service.nameOf(awaySeat), online!.absence(awaySeat)!) } : null;

  const latest = log.at(-1)?.text ?? '';
  const myTurn = view.turn === view.seat && (view.phase === 'draw' || view.phase === 'discard');

  return (
    <SeatNamesContext.Provider value={service.nameOf}>
    <div className="game">
      <header className="game-head">
        <h1>
          <Logo />
          Spicy Rummy
        </h1>
        {/* A muted game shows it here, so silence is never a puzzle. */}
        <button type="button" onClick={() => setMenu('menu')} aria-haspopup="dialog" aria-label={`Menu${sound ? '' : ', sound off'}`}>
          {!sound && <span aria-hidden="true">🔇 </span>}
          Menu
        </button>
      </header>
      {header && <div className="game-subhead">{header}</div>}

      <main className="board">
        <Table view={view} openHint={openHint} botLabel={service.botLabel} onShowDiscards={setDiscardsAt} canDrawStock={canDraw('stock')} canDrawOpen={canDraw('open')} onDraw={(from) => send({ type: 'draw', player: view.seat, from })} />

        <p className={`turn-banner${away ? ' away' : ''}`} aria-live="polite">
          {mustShow
            ? 'Someone declared. Group your cards to cut your points, then show your hand.'
            : myTurn
              ? view.phase === 'draw'
                ? 'Your turn: draw from the stock or the open pile.'
                : 'Discard a card, or declare if your groups are ready.'
              : view.phase === 'over'
                ? ''
                : away
                ? <span className="turn-away">{away.text}</span>
                : view.seats[view.seat]?.dropped
                  ? 'You dropped out of this deal. Waiting for the others to finish…'
                  : view.phase === 'showing'
                    ? 'Waiting for the others to show their hands…'
                    : `Waiting for ${service.nameOf(view.turn)}…`}
          {away && online?.onCover && (
            <button type="button" className="skip" onClick={() => online.onCover?.(away.seat)}>
              Let a bot play
            </button>
          )}
          {canSkip && (
            <button type="button" className="skip" onClick={skip} {...key('Skip to the result', 'F')}>
              Skip to the result
              <KeyHint k="F" />
            </button>
          )}
        </p>

        <Hand
          view={view}
          layout={layout}
          selected={liveSelection}
          drawn={drawn}
          onToggle={toggle}
          onAddToGroup={groupSelected}
          onUngroup={(index) => setGroups(layout.groups.filter((_, i) => i !== index).map((g) => [...g]))}
          onReorderGroups={(from, to) => {
            setGroups(arrayMove(layout.groups.map((g) => [...g]), from, to));
            setManualDeal(dealKey);
          }}
          onMove={(ids, target) => {
            found(ids);
            setGroups(moveCards(layout.groups, ids, target, ordered));
            setSelected(new Set());
          }}
        />

        <div className="actions" role="toolbar" aria-label="Actions">
          <button type="button" disabled={liveSelection.size === 0} onClick={() => groupSelected(layout.groups.length)} {...key('Group the selected cards', 'G')}>
            Group
            <KeyHint k="G" />
          </button>
          {selectedInGroups && (
            <button type="button" onClick={() => removeSelected()} {...key('Remove from group', 'U')}>
              Remove from group
              <KeyHint k="U" />
            </button>
          )}
          {manualOrder && layout.groups.length > 1 && (
            <button type="button" onClick={() => setManualDeal(null)}>
              Sort groups
            </button>
          )}
          <button type="button" onClick={autoArrange} {...key('Auto-arrange', 'A')}>
            Auto-arrange
            <KeyHint k="A" />
          </button>
          <button type="button" disabled={!canDiscard} onClick={discardSelected} {...key('Discard the selected card', 'X')}>
            Discard
            <KeyHint k="X" />
          </button>
          {has('undoDiscard') && (
            <button type="button" onClick={() => send({ type: 'undoDiscard', player: view.seat })} {...key('Undo discard', 'Z')}>
              Undo discard
              <KeyHint k="Z" />
            </button>
          )}
          {has('seeWildJoker') && (
            <button type="button" onClick={() => send({ type: 'seeWildJoker', player: view.seat })} {...key('See wild joker', 'W')}>
              See wild joker
              <KeyHint k="W" />
            </button>
          )}
          {has('drop') && (
            <button type="button" className="danger" onClick={drop} {...key('Drop', 'Q')}>
              Drop ({dropCost})
              <KeyHint k="Q" />
            </button>
          )}
          {has('requestRedeal') && (
            <button type="button" onClick={() => send({ type: 'requestRedeal', player: view.seat })} {...key('Ask for redeal', 'R')}>
              Ask for redeal (three doubles)
              <KeyHint k="R" />
            </button>
          )}
          {mustShow ? (
            <button type="button" className="primary" onClick={showHand} {...key('Show hand', 'D')}>
              Show hand
              <KeyHint k="D" />
            </button>
          ) : (
            <button
              type="button"
              className={`primary declare${status.ready ? ' ready' : ''}`}
              disabled={!status.ready}
              onClick={declare}
              {...key('Declare', 'D')}
            >
              Declare
              <KeyHint k="D" />
            </button>
          )}
        </div>
        {keysTip.shown && playing && <KeysTip onClose={keysTip.done} />}
        {mustShow ? (
          <div className={`show-hint${canSave ? ' warn' : ''}`} aria-live="polite">
            <p>
              Your groups leave <strong>{myPoints}</strong> points before the cap.
              {best && (canSave ? <> The best grouping leaves <strong>{best.points}</strong>.</> : ' That is the lowest possible.')}
            </p>
            {canSave && (
              <button type="button" onClick={() => applyGroups(best.groups.map((g) => g.map((c) => c.id)))}>
                Use best grouping
              </button>
            )}
          </div>
        ) : (
          <p className={`declare-status${status.ready ? ' ready' : ''}`}>{myTurn && view.phase === 'discard' ? status.message : ''}</p>
        )}
        {error && (
          <p className="error" role="alert">
            {error.message}
            {/^[RP]\d+$/.test(error.rule) ? (
              <>
                {' '}
                <button type="button" className="rule-link" onClick={() => setRulesAt(error.rule)}>
                  See the rule
                </button>
              </>
            ) : null}
          </p>
        )}
        {online?.renderNotes(online.onCover ? (away?.seat ?? null) : null)}
        {menu === 'menu' && (
          <GameMenu
            onClose={closeMenu}
            onRules={() => setRulesAt(null)}
            onSettings={() => setMenu('settings')}
            onKeys={() => setKeysOpen(true)}
            onPlayers={online?.renderPlayers && view.status !== 'finished' ? () => setMenu('players') : undefined}
            onLeave={leave}
            leaveLabel={online ? 'Leave room' : 'New game'}
            leaveDetail={online ? 'Your seat is kept: come back from the start screen, or with the room link.' : 'Ends this game and goes back to the start screen.'}
          />
        )}
        {menu === 'players' && online?.renderPlayers?.(closeMenu)}
        {menu === 'settings' && <SettingsDialog onClose={closeMenu} />}
        {rulesAt !== false && <RulesDialog rule={rulesAt} onClose={closeRules} />}
        {keysOpen && <ShortcutsDialog onClose={closeKeys} />}
        {discardsAt !== false && <DiscardsDialog view={view} focus={discardsAt} onClose={closeDiscards} />}
      </main>

      <SidePanel view={view} log={log} startedAt={service.startedAt} {...(service.recordText ? { recordText: service.recordText } : {})} />

      <CardFlights view={view} log={log} />

      <div className="sr-only" aria-live="polite">
        {latest}
      </div>

      {(view.status === 'between-deals' || view.status === 'finished') && (
        <DealResult view={view} onNext={() => send({ type: 'nextDeal' })} onNewGame={onNewGame} />
      )}
      {endMoment && <Celebration moment={endMoment} onDone={clearEndMoment} />}
    </div>
    </SeatNamesContext.Provider>
  );
}
