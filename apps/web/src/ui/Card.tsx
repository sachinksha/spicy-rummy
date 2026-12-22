import { actsAsJoker, type Card as CardData, type MeldContext } from '@spicy-rummy/engine';
import { CardFace } from './CardFace.tsx';

const SUIT_NAME = { S: 'spades', H: 'hearts', D: 'diamonds', C: 'clubs' } as const;
const RANK_NAME: Record<number, string> = { 1: 'ace', 11: 'jack', 12: 'queen', 13: 'king' };

/** Readable name for screen readers: "7 of hearts", "printed joker". */
export function cardName(card: CardData): string {
  if (card.kind === 'joker') return 'printed joker';
  return `${RANK_NAME[card.rank] ?? card.rank} of ${SUIT_NAME[card.suit]}`;
}

type CardProps = {
  card: CardData;
  ctx?: MeldContext;
  selected?: boolean;
  onClick?: () => void;
  small?: boolean;
  /** Just drawn: highlighted so it's easy to find. */
  fresh?: boolean;
  /** On phones, show the big rank-and-suit face (as small cards do) at full card size: for the table piles. */
  compactOnPhone?: boolean;
};

export function Card({ card, ctx, selected = false, onClick, small = false, fresh = false, compactOnPhone = false }: CardProps) {
  const red = card.kind === 'normal' && (card.suit === 'H' || card.suit === 'D');
  const wild = ctx !== undefined && card.kind === 'normal' && actsAsJoker(card, ctx);
  const className = ['card', red && 'red', card.kind === 'normal' && `suit-${card.suit}`, card.kind === 'joker' && 'joker', selected && 'selected', small && 'small', fresh && 'fresh'].filter(Boolean).join(' ');
  const label = `${cardName(card)}${wild ? ', wild joker' : ''}${fresh ? ', just drawn' : ''}`;
  const face = (
    <>
      <CardFace card={card} compact={small} compactOnPhone={compactOnPhone && !small} />
      {wild && <span className="card-badge">wild</span>}
      {fresh && <span className="card-badge new">new</span>}
    </>
  );

  return onClick ? (
    <button type="button" className={className} onClick={onClick} aria-pressed={selected} aria-label={label}>
      {face}
    </button>
  ) : (
    <span className={className} role="img" aria-label={label}>
      {face}
    </span>
  );
}

export function CardBack({ label, small = false }: { label: string; small?: boolean }) {
  return <span className={`card back${small ? ' small' : ''}`} role="img" aria-label={label} />;
}
