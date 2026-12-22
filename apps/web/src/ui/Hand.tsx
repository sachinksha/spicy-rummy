import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCenter,
  pointerWithin,
  type CollisionDetection,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from '@dnd-kit/core';
import { SortableContext, horizontalListSortingStrategy, rectSortingStrategy, sortableKeyboardCoordinates, useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { Card as CardData, CardId, PlayerView } from '@spicy-rummy/engine';
import { useState, type ReactNode } from 'react';
import { cardsOf, GROUP_LABEL, labelGroup, type DropTarget, type Layout } from '../game/handLayout.ts';
import { Card } from './Card.tsx';
import { IS_TOUCH } from '../game/useShortcuts.ts';

type HandProps = {
  view: PlayerView;
  layout: Layout;
  selected: ReadonlySet<CardId>;
  /** The card just drawn, highlighted (point 5). */
  drawn?: CardId | null;
  onToggle: (id: CardId) => void;
  onAddToGroup: (index: number) => void;
  onUngroup: (index: number) => void;
  /** Point 3: cards dragged to a group, the ungrouped row, or a new group. */
  onMove: (ids: CardId[], target: DropTarget) => void;
  /** Drag a group by its handle to a new place among the groups. */
  onReorderGroups: (from: number, to: number) => void;
};

// dnd-kit ids: cards are "c<id>", drop zones are "g<index>", "ungrouped" and "new".
const cardKey = (id: CardId) => `c${id}`;
const groupKey = (index: number) => `g${index}`;
const groupOf = (key: UniqueIdentifier): number | null => (typeof key === 'string' && /^g\d+$/.test(key) ? Number(key.slice(1)) : null);
const cardOf = (key: UniqueIdentifier): CardId | null => (typeof key === 'string' && key.startsWith('c') ? Number(key.slice(1)) : null);

/** P1: the player's groups, each labelled live, plus the ungrouped cards. Cards can be clicked to select or dragged. */
export function Hand({ view, layout, selected, drawn = null, onToggle, onAddToGroup, onUngroup, onMove, onReorderGroups }: HandProps) {
  const hasSelection = selected.size > 0;
  const [dragging, setDragging] = useState<CardId | null>(null);
  const [draggingGroup, setDraggingGroup] = useState<number | null>(null);
  const sensors = useSensors(
    // A few pixels of movement before a drag starts, so a plain click still selects.
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 150, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const containerOf = (id: CardId): string => {
    const index = layout.groups.findIndex((g) => g.includes(id));
    return index >= 0 ? groupKey(index) : 'ungrouped';
  };

  const targetFor = (overKey: UniqueIdentifier): DropTarget | null => {
    const overCard = cardOf(overKey);
    const zone = overCard !== null ? containerOf(overCard) : String(overKey);
    if (zone === 'ungrouped') return { kind: 'ungrouped' };
    if (zone === 'new') return { kind: 'new' };
    if (!zone.startsWith('g')) return null;
    const index = Number(zone.slice(1));
    if (overCard === null) return { kind: 'group', index };
    return { kind: 'group', index, position: layout.groups[index]!.indexOf(overCard) };
  };

  // Prefer the card under the pointer inside the zone it's over; fall back to the zone itself.
  // Plain closestCenter often picks the group's own box, which would re-sort instead of placing.
  const collision: CollisionDetection = (args) => {
    // A group being dragged only lands among the other groups.
    if (groupOf(args.active.id) !== null) {
      return closestCenter({ ...args, droppableContainers: args.droppableContainers.filter((d) => groupOf(d.id) !== null) });
    }
    const zone = pointerWithin(args).find((c) => cardOf(c.id) === null);
    if (!zone) return closestCenter(args);
    if (!String(zone.id).startsWith('g')) return [zone];
    const inZone = args.droppableContainers.filter((d) => {
      const id = cardOf(d.id);
      return id !== null && containerOf(id) === zone.id;
    });
    const nearest = closestCenter({ ...args, droppableContainers: inZone });
    return nearest.length > 0 ? nearest : [zone];
  };

  const onDragStart = ({ active }: DragStartEvent) => {
    setDragging(cardOf(active.id));
    setDraggingGroup(groupOf(active.id));
  };
  const onDragEnd = ({ active, over }: DragEndEvent) => {
    setDragging(null);
    setDraggingGroup(null);
    const fromGroup = groupOf(active.id);
    if (fromGroup !== null) {
      const overCard = over ? cardOf(over.id) : null;
      const to = over ? (overCard !== null ? groupOf(containerOf(overCard)) : groupOf(over.id)) : null;
      if (to !== null && to !== fromGroup) onReorderGroups(fromGroup, to);
      return;
    }
    const id = cardOf(active.id);
    if (id === null || !over) return;
    const target = targetFor(over.id);
    if (!target) return;
    // Dragging a selected card moves every selected card with it.
    const ids = selected.has(id) ? [id, ...[...selected].filter((s) => s !== id)] : [id];
    // Dropped on the right half of a card → after it; left half → before it.
    const dropped = active.rect.current.translated;
    if (target.kind === 'group' && target.position !== undefined && dropped && cardOf(over.id) !== null) {
      const after = dropped.left + dropped.width / 2 > over.rect.left + over.rect.width / 2;
      if (after) return onMove(ids, { ...target, position: target.position + 1 });
    }
    onMove(ids, target);
  };

  const renderCard = (card: CardData) => (
    <SortableCard key={card.id} id={card.id}>
      <Card card={card} ctx={view.meldContext} selected={selected.has(card.id)} fresh={card.id === drawn} onClick={() => onToggle(card.id)} />
    </SortableCard>
  );
  const draggingCard = dragging === null ? null : view.hand.find((c) => c.id === dragging);

  return (
    <DndContext sensors={sensors} collisionDetection={collision} onDragStart={onDragStart} onDragEnd={onDragEnd} onDragCancel={() => {
      setDragging(null);
      setDraggingGroup(null);
    }}>
      <section className="hand" aria-label="Your hand">
        <SortableContext items={layout.groups.map((_, i) => groupKey(i))} strategy={rectSortingStrategy}>
        {layout.groups.map((ids, index) => {
          const kind = labelGroup(ids, view);
          return (
            // Index keys keep a group mounted while its cards change, so drags don't jump.
            <SortableGroup key={groupKey(index)} id={groupKey(index)} className={`group group-${kind}`} label={GROUP_LABEL[kind]}>
              <div className="group-head">
                {!IS_TOUCH && index < 9 && (
                  <kbd className="group-key" title={`Press ${index + 1} to add cards to this group`}>
                    {index + 1}
                  </kbd>
                )}
                <span className="group-label">{GROUP_LABEL[kind]}</span>
                {/* Icons, not words, so the header never makes a group wider than its cards. */}
                <span className="group-tools">
                {hasSelection && (
                  <button
                    type="button"
                    className="group-icon group-add"
                    onClick={() => onAddToGroup(index)}
                    aria-label={`Add the selected cards to ${GROUP_LABEL[kind]}`}
                    title="Add the selected cards here"
                  >
                    <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg>
                  </button>
                )}
                <button type="button" className="group-icon group-ungroup" onClick={() => onUngroup(index)} aria-label={`Ungroup ${GROUP_LABEL[kind]}`} title="Ungroup">
                  <svg viewBox="0 0 16 16" aria-hidden="true"><path d="M4 4l8 8M12 4l-8 8" /></svg>
                </button>
                </span>
              </div>
              <SortableContext items={ids.map(cardKey)} strategy={horizontalListSortingStrategy}>
                <div className="cards">{cardsOf(ids, view.hand).map(renderCard)}</div>
              </SortableContext>
            </SortableGroup>
          );
        })}
        </SortableContext>
        <DropZone id="ungrouped" className="group group-ungrouped">
          <div className="group-head">
            <span className="group-label">Ungrouped ({layout.ungrouped.length})</span>
          </div>
          <SortableContext items={layout.ungrouped.map(cardKey)} strategy={horizontalListSortingStrategy}>
            <div className="cards">
              {layout.ungrouped.length > 0 ? (
                cardsOf(layout.ungrouped, view.hand).map(renderCard)
              ) : (
                // Empty: a card-sized slot keeps the box its usual size, so it stays easy to drop into.
                <span className="card card-slot" aria-hidden="true">
                  Drop cards here
                </span>
              )}
            </div>
          </SortableContext>
        </DropZone>
        {dragging !== null && (
          <DropZone id="new" className="group group-new">
            <span className="group-label">Drop here for a new group</span>
          </DropZone>
        )}
      </section>
      <DragOverlay>
        {draggingCard ? <Card card={draggingCard} ctx={view.meldContext} /> : draggingGroup !== null && layout.groups[draggingGroup] ? (
          <div className="group group-ghost">{GROUP_LABEL[labelGroup(layout.groups[draggingGroup]!, view)]}</div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}

function DropZone({ id, className, children }: { id: string; className: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <div ref={setNodeRef} className={`${className}${isOver ? ' drop-over' : ''}`}>
      {children}
    </div>
  );
}

/** A group: a drop zone for cards, and draggable itself by its ⠿ handle to reorder groups. */
function SortableGroup({ id, className, label, children }: { id: string; className: string; label: string; children: ReactNode }) {
  const { setNodeRef, setActivatorNodeRef, attributes, listeners, transform, transition, isDragging, isOver } = useSortable({ id });
  return (
    <div ref={setNodeRef} className={`${className}${isOver ? ' drop-over' : ''}${isDragging ? ' dragging' : ''}`} style={{ transform: CSS.Translate.toString(transform), transition }}>
      <button type="button" ref={setActivatorNodeRef} className="group-handle" aria-label={`Move ${label} group`} {...attributes} {...listeners}>
        ⠿
      </button>
      {children}
    </div>
  );
}

function SortableCard({ id, children }: { id: CardId; children: ReactNode }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: cardKey(id) });
  // The Card inside is the focusable button, so the wrapper drops dnd-kit's role and tab stop.
  const { role: _role, tabIndex: _tabIndex, ...rest } = attributes;
  // Space and Enter on a card select it (the game's keyboard shortcuts move cards), so cards
  // don't start dnd-kit's keyboard drag. Group handles still do.
  const { onKeyDown: _onKeyDown, ...pointer } = listeners ?? {};
  return (
    <div ref={setNodeRef} data-card-id={id} className={`sortable${isDragging ? ' dragging' : ''}`} style={{ transform: CSS.Translate.toString(transform), transition }} {...rest} {...pointer}>
      {children}
    </div>
  );
}
