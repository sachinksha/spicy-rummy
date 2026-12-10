import type { CardId, PlayerView } from '@my-rummy/engine';
import { cardsOf, GROUP_LABEL, labelGroup, type Layout } from '../game/handLayout.ts';
import { Card } from './Card.tsx';

type HandProps = {
  view: PlayerView;
  layout: Layout;
  selected: ReadonlySet<CardId>;
  /** The card just drawn, highlighted (point 5). */
  drawn?: CardId | null;
  onToggle: (id: CardId) => void;
  onAddToGroup: (index: number) => void;
  onUngroup: (index: number) => void;
};

/** P1: the player's groups, each labelled live, plus the ungrouped cards. */
export function Hand({ view, layout, selected, drawn = null, onToggle, onAddToGroup, onUngroup }: HandProps) {
  const hasSelection = selected.size > 0;

  return (
    <section className="hand" aria-label="Your hand">
      {layout.groups.map((ids, index) => {
        const kind = labelGroup(ids, view);
        return (
          <div key={ids.join('-')} className={`group group-${kind}`}>
            <div className="group-head">
              <span className="group-label">{GROUP_LABEL[kind]}</span>
              {hasSelection && (
                <button type="button" className="link" onClick={() => onAddToGroup(index)}>
                  Add here
                </button>
              )}
              <button type="button" className="link" onClick={() => onUngroup(index)} aria-label={`Ungroup ${GROUP_LABEL[kind]}`}>
                Ungroup
              </button>
            </div>
            <div className="cards">
              {cardsOf(ids, view.hand).map((card) => (
                <Card key={card.id} card={card} ctx={view.meldContext} selected={selected.has(card.id)} fresh={card.id === drawn} onClick={() => onToggle(card.id)} />
              ))}
            </div>
          </div>
        );
      })}
      <div className="group group-ungrouped">
        <div className="group-head">
          <span className="group-label">Ungrouped ({layout.ungrouped.length})</span>
        </div>
        <div className="cards">
          {cardsOf(layout.ungrouped, view.hand).map((card) => (
            <Card key={card.id} card={card} ctx={view.meldContext} selected={selected.has(card.id)} fresh={card.id === drawn} onClick={() => onToggle(card.id)} />
          ))}
        </div>
      </div>
    </section>
  );
}
