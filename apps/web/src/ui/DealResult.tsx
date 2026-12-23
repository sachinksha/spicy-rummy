import type { DealRecord, Multiplier, PlayerView } from '@spicy-rummy/engine';
import { useSeatName } from '../game/names.ts';
import type { SeatNamer } from '@spicy-rummy/protocol';
import { calledOffLayout, cardsOf, GROUP_LABEL, orderGroup, sortCards } from '../game/handLayout.ts';
import { classifyGroup } from '@spicy-rummy/engine';
import { Card, cardName } from './Card.tsx';
import { useEffect, useRef } from 'react';
import { isTyping } from '../game/useShortcuts.ts';
import { ScoreCard } from './ScoreCard.tsx';

const MULTIPLIER_TEXT: Record<Multiplier['reason'], string> = {
  'special-deal': '×2 first or last deal',
  'winner-never-saw-joker': '×2 winner never saw the wild joker',
  'never-had-turn': '×½ never got a turn',
};

function outcomeText(record: DealRecord, seatName: SeatNamer): string {
  const o = record.outcome;
  if (o.kind === 'declared') return `${seatName(o.winner)} won the deal`;
  if (o.kind === 'wrong-declaration') return `${seatName(o.seat)} made a wrong declaration`;
  if (o.kind === 'others-dropped') return `Everyone else dropped, so ${seatName(o.winner)} won the deal`;
  if (o.rule === 'R16') return `${seatName(o.seat)} asked for a redeal with three doubles. The deal is replayed.`;
  return 'The stock ran out twice, so the deal is void. It will be replayed.';
}

/** Shown between deals and at the end: every hand, its melds, and the points (R24–R29). */
export function DealResult({ view, onNext, onNewGame }: { view: PlayerView; onNext: () => void; onNewGame: () => void }) {
  const seatName = useSeatName();
  const record = view.history.at(-1);
  const finished = view.status === 'finished';
  // N goes on: the next deal, or a new game once this one is over. Enter does too, on the focused button.
  const go = useRef(finished ? onNewGame : onNext);
  const dialog = useRef<HTMLDivElement>(null);
  // Focus the button for Enter, but without scrolling to it: the dialog opens at its top, where
  // the outcome and the score card are, not at the button below the hands.
  const primary = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    primary.current?.focus({ preventScroll: true });
  }, []);
  useEffect(() => {
    go.current = finished ? onNewGame : onNext;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== 'n' || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.defaultPrevented || isTyping(e.target)) return;
      // Not while another dialog (report a problem, privacy) is open over this one.
      if ([...document.querySelectorAll('[aria-modal="true"]')].some((d) => d !== dialog.current)) return;
      e.preventDefault();
      go.current();
    };
    addEventListener('keydown', onKey);
    return () => removeEventListener('keydown', onKey);
  }, []);
  if (!record) return null;
  // After a deal ends the wild joker is face up for everyone; each player's melds use their own knowledge (R14).
  const wildRank = view.wildJoker.state === 'visible' ? view.wildJoker.card.rank : null;
  const o = record.outcome;
  const dealWinner = o.kind === 'declared' || o.kind === 'others-dropped' ? o.winner : null;
  const youWon = finished ? view.winners?.includes(view.seat) : dealWinner === view.seat;

  return (
    <div className="overlay" role="dialog" aria-modal="true" aria-labelledby="result-title" data-stays ref={dialog}>
      <div className={`result${youWon ? ' result-won' : ''}${finished ? ' result-final' : ''}`}>
        <h2 id="result-title">{finished ? 'Game over' : `Deal ${record.dealIndex + 1} result`}</h2>
        {finished && view.setup.deals > 1 && (
          <section className="result-scores" aria-labelledby="score-card-title">
            <h3 id="score-card-title">Score card</h3>
            <ScoreCard view={view} highlight="winners" />
            <p className="winner">{view.winners?.map((s) => seatName(s)).join(' and ')} won the game.</p>
          </section>
        )}
        {finished && view.setup.deals > 1 && <h3>Deal {record.dealIndex + 1}, the last</h3>}
        <p className="result-outcome">{outcomeText(record, seatName)}</p>
        {/* Point 8: say what the wild joker was, since some players may never have looked (R8). */}
        <p className="result-wild">
          {view.wildJoker.state === 'visible' ? (
            <>
              Wild joker this deal: <Card card={view.wildJoker.card} small /> every {cardName(view.wildJoker.card).split(' of ')[0]} was wild.
            </>
          ) : view.wildJoker.state === 'none' ? (
            'No wild joker this deal.'
          ) : null}
        </p>

        {/* Scores before the hands: many players only want the score, then to move on. */}
        {!finished && view.setup.deals > 1 && (
          <section className="result-scores" aria-labelledby="score-card-title">
            <h3 id="score-card-title">Score card</h3>
            <ScoreCard view={view} />
          </section>
        )}

        <table className="result-table">
          <thead>
            <tr>
              <th scope="col">Player</th>
              <th scope="col">Hand</th>
              <th scope="col">Points</th>
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {record.score.seats.map((s) => {
              const seat = view.seats[s.seat]!;
              const hand = s.seat === view.seat ? view.hand : (seat.revealedHand ?? []);
              const ctx = { wildRank: wildRank, knowsWild: seat.sawWildJoker };
              const groups = seat.shownGroups ?? (view.declaration?.seat === s.seat ? view.declaration.groups : []);
              const grouped = new Set(groups.flat());
              // A called-off deal has no shown groups: lay out what the hand had instead (doubles, melds lost).
              const calledOff = record.outcome.kind === 'void' && hand.length > 0
                ? calledOffLayout(hand, ctx, record.outcome.rule === 'R16' && record.outcome.seat === s.seat)
                : null;
              return (
                <tr key={s.seat} className={(finished ? view.winners?.includes(s.seat) : dealWinner === s.seat) ? 'result-winner' : undefined}>
                  <th scope="row">{seatName(s.seat)}</th>
                  <td>
                    {s.role === 'dropped' && s.seat !== view.seat ? (
                      <span className="result-dropped">Dropped; hand not shown</span>
                    ) : calledOff ? (
                      <div className="result-hand">
                        {calledOff.groups.map((g) => (
                          <span key={g.cards.map((c) => c.id).join('-')} className={`result-group${g.label === 'Double' ? ' result-double' : ''}`}>
                            <small>{g.label}</small>
                            {g.cards.map((c) => (
                              <Card key={c.id} card={c} small />
                            ))}
                          </span>
                        ))}
                        {calledOff.rest.length > 0 && (
                          <span className="result-group">
                            <small>{calledOff.groups.length > 0 ? 'Rest' : 'Hand'}</small>
                            {calledOff.rest.map((c) => (
                              <Card key={c.id} card={c} small />
                            ))}
                          </span>
                        )}
                      </div>
                    ) : (
                    <div className="result-hand">
                      {groups.map((g) => {
                        const cards = orderGroup(cardsOf(g, hand), ctx);
                        return (
                          <span key={g.join('-')} className="result-group">
                            <small>{GROUP_LABEL[classifyGroup(cards, ctx)]}</small>
                            {cards.map((c) => (
                              <Card key={c.id} card={c} small />
                            ))}
                          </span>
                        );
                      })}
                      {hand.some((c) => !grouped.has(c.id)) && (
                        <span className="result-group">
                          <small>{s.role === 'dropped' ? 'Dropped' : 'Unmelded'}</small>
                          {sortCards(hand.filter((c) => !grouped.has(c.id))).map((c) => (
                            <Card key={c.id} card={c} small />
                          ))}
                        </span>
                      )}
                    </div>
                    )}
                  </td>
                  <td>
                    {s.points}
                    {s.role === 'dropped' && <small className="multiplier">{seat.dropped === 'first' ? 'first drop' : 'middle drop'}</small>}
                    {s.raw !== s.capped && <small> (capped from {s.raw})</small>}
                    {s.multipliers.map((m) => (
                      <small key={m.reason} className="multiplier">
                        {MULTIPLIER_TEXT[m.reason]}
                      </small>
                    ))}
                  </td>
                  <td>{view.totals[s.seat]}</td>
                </tr>
              );
            })}
          </tbody>
        </table>

        {/* Pinned to the bottom of the dialog, so moving on never needs a scroll past the hands. */}
        <div className="result-actions">
          {finished ? (
            <>
              {view.setup.deals === 1 && <p className="winner">{view.winners?.map((s) => seatName(s)).join(' and ')} won the game.</p>}
              <button type="button" className="primary" onClick={onNewGame} ref={primary} aria-keyshortcuts="N">
                New game
              </button>
            </>
          ) : (
            <button type="button" className="primary" onClick={onNext} ref={primary} aria-keyshortcuts="N">
              Next deal
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
