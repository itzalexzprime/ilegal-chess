import { CARDS } from '../engine';
import type { CardId } from '../engine';
import { CardIcon } from './CardIcon';

export function CardView({
  card,
  onClick,
  selected,
  disabled,
  compact,
  unplayable,
}: {
  card: CardId;
  onClick?(): void;
  selected?: boolean;
  disabled?: boolean;
  /** Icon and name only; the text is shown elsewhere once picked. */
  compact?: boolean;
  /** Dimmed, but still clickable so it can be read. */
  unplayable?: boolean;
}) {
  const def = CARDS[card];
  const body = (
    <>
      <span className="card-art">
        <CardIcon card={card} />
      </span>
      <span className="card-name">{def.name}</span>
      <span className="card-rarity">{def.rarity}</span>
      {!compact && <span className="card-text">{def.text}</span>}
    </>
  );
  const className = `card ${def.rarity}${selected ? ' selected' : ''}${unplayable ? ' unplayable' : ''}`;
  return onClick ? (
    <button type="button" className={className} onClick={onClick} disabled={disabled} aria-pressed={selected} title={def.text}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}
