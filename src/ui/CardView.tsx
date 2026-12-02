import { CARDS } from '../engine';
import type { CardId } from '../engine';
import { CardIcon } from './CardIcon';

export function CardView({
  card,
  onClick,
  selected,
  disabled,
}: {
  card: CardId;
  onClick?(): void;
  selected?: boolean;
  disabled?: boolean;
}) {
  const def = CARDS[card];
  const body = (
    <>
      <span className="card-art">
        <CardIcon card={card} />
      </span>
      <span className="card-name">{def.name}</span>
      <span className="card-rarity">{def.rarity}</span>
      <span className="card-text">{def.text}</span>
    </>
  );
  const className = `card ${def.rarity}${selected ? ' selected' : ''}`;
  return onClick ? (
    <button type="button" className={className} onClick={onClick} disabled={disabled} aria-pressed={selected} title={def.text}>
      {body}
    </button>
  ) : (
    <div className={className}>{body}</div>
  );
}
