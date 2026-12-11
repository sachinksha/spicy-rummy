import { bestArrangement, formedMelds, solveDeclaration } from '@spicy-rummy/bots';
import type { CardId, GameAction, Seat } from '@spicy-rummy/engine';
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { GameClient } from '@spicy-rummy/protocol';
import { SeatNamesContext } from '../game/names.ts';
import { arrayMove } from '@dnd-kit/sortable';
import { cardsOf, declareStatus, sortGroups, discardAdvice, moveCards, openCardHint, moveToGroup, orderGroup, previewPoints, reconcile, removeFromGroups } from '../game/handLayout.ts';
import { useGameLog, usePlayerView } from '../game/useGame.ts';
import { trackLeave, useGameTelemetry, type GameInfo } from '../telemetry/gameEvents.ts';
import { CardFlights } from './CardFlights.tsx';
import { DealResult } from './DealResult.tsx';
import { DiscardsDialog } from './DiscardPiles.tsx';
import { Hand } from './Hand.tsx';
import { RulesDialog } from './Rules.tsx';
import { Logo } from './Logo.tsx';
import { SoundToggle } from './SoundToggle.tsx';
import { useSounds } from '../game/useSounds.ts';
import { Celebration, useEndMoment } from './Celebration.tsx';
import { SidePanel } from './SidePanel.tsx';
import { Table } from './Table.tsx';

/** Shared so a new deal's empty layout keeps the same identity between renders. */
const NO_GROUPS: CardId[][] = [];

type GameScreenProps = {
  service: GameClient;
  onNewGame: () => void;
  /** Online: "Leave room" and its own confirmation instead of "New game". */
  online?: { leaveLabel: string; confirmText: string };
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

  const groupSelected = (target: number) => {
    found([...liveSelection]);
    setGroups(moveToGroup(layout.groups, [...liveSelection], target, ordered));
    setSelected(new Set());
  };

  // Point 2: take just the selected cards out of their groups.
  const selectedInGroups = [...liveSelection].some((id) => layout.groups.some((g) => g.includes(id)));
  const removeSelected = () => {
    setGroups(removeFromGroups(layout.groups, [...liveSelection]));
    setSelected(new Set());
  };

  const applyGroups = (next: readonly (readonly CardId[])[]) => {
    setGroups(next.map((g) => ordered([...g])));
    setSelected(new Set());
  };

  // Arranges a winning declaration when there is one (leaving the finish card ungrouped),
  // otherwise the grouping with the fewest points.
  const autoArrange = () => {
    setManualDeal(null);
    const win = view.turn === view.seat && view.phase === 'discard' ? solveDeclaration(view.hand, view.meldContext) : null;
    if (win) return applyGroups(win.groups);
    // Without a pure sequence every card counts (R26), so the lowest-points grouping is empty;
    // show the melds the hand already forms instead, which is what a player would lay out.
    const lowest = bestArrangement(view.hand, view.meldContext).groups;
    const arranged = lowest.length > 0 ? lowest : formedMelds(view.hand, view.meldContext).groups;
    applyGroups(arranged.map((g) => g.map((c) => c.id)));
  };

  const showHand = () => {
    if (canSave && !confirm(`You could save ${myPoints - best.points} points by grouping differently. Show your hand anyway?`)) return;
    send({ type: 'showHand', player: view.seat, groups: layout.groups });
  };

  // P3: ask only before near-certain mistakes; otherwise a note shows while the card is selected.
  const advice = useMemo(() => (canDiscard && onlySelected !== null ? discardAdvice(view, layout, onlySelected) : null), [canDiscard, onlySelected, view, layout]);
  const discardSelected = () => {
    if (onlySelected === null) return;
    if (advice?.confirm && !confirm(`${advice.confirm}. Discard it anyway?`)) return;
    send({ type: 'discard', player: view.seat, card: onlySelected });
  };
  const openHint = openCardHint(view);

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
        <SoundToggle />
        <button type="button" onClick={() => setRulesAt(null)}>
          Rules
        </button>
        <button
          type="button"
          onClick={() => {
            if (view.status === 'finished' || confirm(online?.confirmText ?? 'Abandon this game and start a new one?')) {
              trackLeave(service, info);
              onNewGame();
            }
          }}
        >
          {online?.leaveLabel ?? 'New game'}
        </button>
      </header>
      {header && <div className="game-subhead">{header}</div>}

      <main className="board">
        <Table view={view} openHint={openHint} botLabel={service.botLabel} onShowDiscards={setDiscardsAt} canDrawStock={canDraw('stock')} canDrawOpen={canDraw('open')} onDraw={(from) => send({ type: 'draw', player: view.seat, from })} />

        <p className="turn-banner" aria-live="polite">
          {mustShow
            ? 'Someone declared. Group your cards to cut your points, then show your hand.'
            : myTurn
              ? view.phase === 'draw'
                ? 'Your turn: draw from the stock or the open pile.'
                : 'Discard a card, or declare if your groups are ready.'
              : view.phase === 'over'
                ? ''
                : view.seats[view.seat]?.dropped
                  ? 'You dropped out of this deal. Waiting for the others to finish…'
                  : view.phase === 'showing'
                    ? 'Waiting for the others to show their hands…'
                    : `Waiting for ${service.nameOf(view.turn)}…`}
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
          <button type="button" disabled={liveSelection.size === 0} onClick={() => groupSelected(layout.groups.length)}>
            Group selected
          </button>
          {selectedInGroups && (
            <button type="button" onClick={removeSelected}>
              Remove from group
            </button>
          )}
          {manualOrder && layout.groups.length > 1 && (
            <button type="button" onClick={() => setManualDeal(null)}>
              Sort groups
            </button>
          )}
          <button type="button" onClick={autoArrange}>
            Auto-arrange
          </button>
          <button type="button" disabled={!canDiscard} onClick={discardSelected}>
            Discard selected
          </button>
          {has('undoDiscard') && (
            <button type="button" onClick={() => send({ type: 'undoDiscard', player: view.seat })}>
              Undo discard
            </button>
          )}
          {has('seeWildJoker') && (
            <button type="button" onClick={() => send({ type: 'seeWildJoker', player: view.seat })}>
              See wild joker
            </button>
          )}
          {has('drop') && (
            <button
              type="button"
              className="danger"
              onClick={() => {
                const cost = view.seats[view.seat]?.hadTurn ? 40 : 20;
                if (confirm(`Drop out of this deal for ${cost} points?`)) send({ type: 'drop', player: view.seat });
              }}
            >
              Drop ({view.seats[view.seat]?.hadTurn ? 40 : 20})
            </button>
          )}
          {has('requestRedeal') && (
            <button type="button" onClick={() => send({ type: 'requestRedeal', player: view.seat })}>
              Ask for redeal (three doubles)
            </button>
          )}
          {mustShow ? (
            <button type="button" className="primary" onClick={showHand}>
              Show hand
            </button>
          ) : (
            <button
              type="button"
              className={`primary declare${status.ready ? ' ready' : ''}`}
              disabled={!status.ready}
              onClick={() => status.finish !== null && send({ type: 'declare', player: view.seat, finish: status.finish, groups: layout.groups })}
            >
              Declare
            </button>
          )}
        </div>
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
          <>
            <p className={`declare-status${status.ready ? ' ready' : ''}`}>{myTurn && view.phase === 'discard' ? status.message : ''}</p>
            {advice?.note && (
              <p className="discard-advice" aria-live="polite">
                {advice.note}
              </p>
            )}
          </>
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
        {rulesAt !== false && <RulesDialog rule={rulesAt} onClose={closeRules} />}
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
