import { useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { fileOf, rankOf, sq, squareName } from '../engine';
import type { Board as Pieces, CardId, Color, PieceType, Square } from '../engine';
import { CardIcon } from './CardIcon';

export const PIECE_NAMES: Record<PieceType, string> = { p: 'pawn', n: 'knight', b: 'bishop', r: 'rook', q: 'queen', k: 'king' };
export const pieceImage = (color: Color, type: PieceType) => `${import.meta.env.BASE_URL}pieces/${color}${type}.svg`;

export interface BoardProps {
  board: Pieces;
  flipped?: boolean;
  /** Squares the player may start an action from (drag or click). */
  movable?: Set<Square>;
  selected?: Square | null;
  /** Squares that complete the current action. */
  targets?: Set<Square>;
  /** Card targeting draws squares differently from ordinary moves. */
  targeting?: boolean;
  lastMove?: { from: Square; to: Square } | null;
  danger?: Square[];
  meteor?: Square[];
  barricades?: Square[];
  frozen?: Set<number>;
  shielded?: Set<number>;
  costumed?: Set<number>;
  /** The viewer's own face-down cards. */
  traps?: { square: Square; card: CardId }[];
  /** A square that just blew up or sprang a trap. */
  burst?: { square: Square; card?: CardId; key: number } | null;
  onPick?(square: Square): void;
  onDrop?(from: Square, to: Square): void;
  onHover?(square: Square | null): void;
}

export function Board(props: BoardProps) {
  const ref = useRef<HTMLDivElement>(null);
  const [drag, setDrag] = useState<{ from: Square; x: number; y: number; moved: boolean; startX: number; startY: number } | null>(null);
  // A dropped piece is already under the pointer, so it must not slide there again.
  const [dropped, setDropped] = useState<number | null>(null);
  const { board, flipped } = props;

  const place = (s: Square) => ({
    x: flipped ? 7 - fileOf(s) : fileOf(s),
    y: flipped ? rankOf(s) : 7 - rankOf(s),
  });
  const translate = (s: Square) => {
    const { x, y } = place(s);
    return `translate(${x * 100}%, ${y * 100}%)`;
  };
  const squareAt = (clientX: number, clientY: number): Square | null => {
    const box = ref.current!.getBoundingClientRect();
    const x = Math.floor(((clientX - box.left) / box.width) * 8);
    const y = Math.floor(((clientY - box.top) / box.height) * 8);
    if (x < 0 || x > 7 || y < 0 || y > 7) return null;
    return flipped ? sq(7 - x, y) : sq(x, 7 - y);
  };

  const down = (e: ReactPointerEvent) => {
    if (e.button !== 0) return;
    const s = squareAt(e.clientX, e.clientY);
    if (s === null) return;
    setDropped(null);
    const startsDrag = !props.targeting && props.movable?.has(s);
    // Pressing a piece that is already selected should not deselect it mid-drag.
    if (!(startsDrag && props.selected === s)) props.onPick?.(s);
    if (startsDrag) {
      ref.current!.setPointerCapture(e.pointerId);
      setDrag({ from: s, x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, moved: false });
    }
  };
  const moveTo = (e: ReactPointerEvent) => {
    if (props.targeting) props.onHover?.(squareAt(e.clientX, e.clientY));
    if (!drag) return;
    const moved = drag.moved || Math.hypot(e.clientX - drag.startX, e.clientY - drag.startY) > 5;
    setDrag({ ...drag, x: e.clientX, y: e.clientY, moved });
  };
  const up = (e: ReactPointerEvent) => {
    if (!drag) return;
    const s = squareAt(e.clientX, e.clientY);
    if (drag.moved && s !== null && s !== drag.from) {
      if (props.targets?.has(s)) setDropped(board[drag.from]?.id ?? null);
      props.onDrop?.(drag.from, s);
    }
    setDrag(null);
  };

  const pieces = board
    .map((piece, square) => (piece ? { piece, square } : null))
    .filter((p) => p !== null)
    // A stable order keeps the DOM node, so the slide animation survives.
    .sort((a, b) => a.piece.id - b.piece.id);

  const dragStyle = (square: Square) => {
    const box = ref.current!.getBoundingClientRect();
    const { x, y } = place(square);
    const cell = box.width / 8;
    const dx = drag!.x - box.left - cell / 2 - x * cell;
    const dy = drag!.y - box.top - cell / 2 - y * cell;
    return `translate(calc(${x * 100}% + ${dx}px), calc(${y * 100}% + ${dy}px))`;
  };

  return (
    <div
      ref={ref}
      className={`board${props.targeting ? ' targeting' : ''}`}
      onPointerDown={down}
      onPointerMove={moveTo}
      onPointerUp={up}
      onPointerCancel={() => setDrag(null)}
      onPointerLeave={() => props.onHover?.(null)}
    >
      {Array.from({ length: 64 }, (_, i) => {
        const s = flipped ? sq(7 - (i % 8), Math.floor(i / 8)) : sq(i % 8, 7 - Math.floor(i / 8));
        const piece = board[s];
        const classes = [
          'square',
          (fileOf(s) + rankOf(s)) % 2 ? 'light' : 'dark',
          props.lastMove && (props.lastMove.from === s || props.lastMove.to === s) && 'last',
          props.selected === s && 'selected',
          props.danger?.includes(s) && 'danger',
          props.meteor?.includes(s) && 'meteor',
          props.targets?.has(s) && (piece ? 'capture' : 'target'),
          props.movable?.has(s) && 'movable',
        ]
          .filter(Boolean)
          .join(' ');
        const label = `${squareName(s)}${piece ? `, ${piece.color === 'w' ? 'white' : 'black'} ${PIECE_NAMES[piece.type]}` : ''}`;
        return (
          <button
            type="button"
            key={s}
            className={classes}
            data-square={squareName(s)}
            aria-label={label}
            // Keyboard activation only; pointers are handled on the board.
            onClick={(e) => e.detail === 0 && props.onPick?.(s)}
          >
            {i % 8 === 0 && <span className="coord rank">{rankOf(s) + 1}</span>}
            {i >= 56 && <span className="coord file">{'abcdefgh'[fileOf(s)]}</span>}
          </button>
        );
      })}

      <div className="layer">
        {props.barricades?.map((s) => (
          <div key={s} className="cell barricade" style={{ transform: translate(s) }}>
            <CardIcon card="barricade" size={100} />
          </div>
        ))}
        {props.traps?.map((t) => (
          <div key={`${t.card}${t.square}`} className="cell mytrap" style={{ transform: translate(t.square) }}>
            <span>
              <CardIcon card={t.card} size={100} />
            </span>
          </div>
        ))}
        {pieces.map(({ piece, square }) => {
          const dragging = drag?.moved && drag.from === square;
          return (
            <div
              key={piece.id}
              className={`cell piece${dragging ? ' dragging' : ''}${dropped === piece.id ? ' instant' : ''}`}
              style={{ transform: dragging ? dragStyle(square) : translate(square) }}
            >
              <img src={pieceImage(piece.color, piece.type)} alt="" draggable={false} />
              {props.frozen?.has(piece.id) && <span className="badge frozen"><CardIcon card="freeze" size={100} /></span>}
              {props.shielded?.has(piece.id) && <span className="badge shielded"><CardIcon card="shield" size={100} /></span>}
              {props.costumed?.has(piece.id) && <span className="badge costumed"><CardIcon card="horse" size={100} /></span>}
            </div>
          );
        })}
        {props.burst && (
          <div key={props.burst.key} className="cell burst" style={{ transform: translate(props.burst.square) }}>
            <span>{props.burst.card && <CardIcon card={props.burst.card} size={100} />}</span>
          </div>
        )}
      </div>
    </div>
  );
}
