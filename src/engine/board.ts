import type { Board, Color, Move, Piece, PieceType, PublicState, Square } from './types';

export const fileOf = (s: Square) => s & 7;
export const rankOf = (s: Square) => s >> 3;
export const sq = (file: number, rank: number): Square => rank * 8 + file;
export const onBoard = (file: number, rank: number) => file >= 0 && file < 8 && rank >= 0 && rank < 8;
export const other = (c: Color): Color => (c === 'w' ? 'b' : 'w');
export const colorAt = (ply: number): Color => (ply % 2 === 0 ? 'w' : 'b');
export const forward = (c: Color) => (c === 'w' ? 1 : -1);
export const isEdgeRank = (s: Square) => rankOf(s) === 0 || rankOf(s) === 7;
export const squareName = (s: Square) => 'abcdefgh'[fileOf(s)] + (rankOf(s) + 1);
export const parseSquare = (name: string): Square => sq(name.charCodeAt(0) - 97, Number(name[1]) - 1);

const KNIGHT = [[1, 2], [2, 1], [2, -1], [1, -2], [-1, -2], [-2, -1], [-2, 1], [-1, 2]];
const ORTHO = [[1, 0], [-1, 0], [0, 1], [0, -1]];
const DIAG = [[1, 1], [1, -1], [-1, 1], [-1, -1]];

/** Offsets precomputed per square so move generation stays cheap inside bot search. */
const table = (offsets: number[][]) =>
  Array.from({ length: 64 }, (_, s) =>
    offsets.flatMap(([df, dr]) => (onBoard(fileOf(s) + df, rankOf(s) + dr) ? [sq(fileOf(s) + df, rankOf(s) + dr)] : [])),
  );
const rayTable = (dirs: number[][]) =>
  Array.from({ length: 64 }, (_, s) =>
    dirs.map(([df, dr]) => {
      const ray: Square[] = [];
      for (let f = fileOf(s) + df, r = rankOf(s) + dr; onBoard(f, r); f += df, r += dr) ray.push(sq(f, r));
      return ray;
    }),
  );

export const KNIGHT_STEPS = table(KNIGHT);
export const KING_STEPS = table([...ORTHO, ...DIAG]);
const ORTHO_RAYS = rayTable(ORTHO);
const DIAG_RAYS = rayTable(DIAG);
const QUEEN_RAYS = rayTable([...ORTHO, ...DIAG]);

export const findPiece = (board: Board, id: number): Square => board.findIndex((p) => p?.id === id);
export const kingSquare = (board: Board, color: Color): Square =>
  board.findIndex((p) => p !== null && p.type === 'k' && p.color === color);

/** The next ply on which `color` gets to move, counting the current one. */
export const nextPlyOf = (ply: number, color: Color) => (colorAt(ply) === color ? ply : ply + 1);

export function barricaded(pub: PublicState, square: Square, ply: number): boolean {
  for (const e of pub.effects) if (e.kind === 'barricade' && e.square === square && e.until >= ply) return true;
  return false;
}

export function hasEffect(pub: PublicState, kind: 'shield' | 'frozen' | 'horse', pieceId: number, ply: number): boolean {
  for (const e of pub.effects) if (e.kind === kind && e.pieceId === pieceId && e.until >= ply) return true;
  return false;
}

/** Could `by` capture whatever stands on `target` on their next turn? */
export function isAttacked(pub: PublicState, target: Square, by: Color): boolean {
  const { board } = pub;
  const ply = nextPlyOf(pub.ply, by);
  const effects = pub.effects.length > 0;
  const victim = board[target];
  if (victim && effects && hasEffect(pub, 'shield', victim.id, ply)) return false;

  const able = (s: Square, type: PieceType) => {
    const p = board[s];
    return p !== null && p.color === by && p.type === type && !(effects && hasEffect(pub, 'frozen', p.id, ply));
  };
  const f = fileOf(target);
  const pawnRank = rankOf(target) - forward(by);
  if (onBoard(f - 1, pawnRank) && able(sq(f - 1, pawnRank), 'p')) return true;
  if (onBoard(f + 1, pawnRank) && able(sq(f + 1, pawnRank), 'p')) return true;
  for (const s of KNIGHT_STEPS[target]) if (able(s, 'n')) return true;
  for (const s of KING_STEPS[target]) if (able(s, 'k')) return true;

  for (const [rays, slider] of [[ORTHO_RAYS, 'r'], [DIAG_RAYS, 'b']] as const) {
    for (const ray of rays[target]) {
      for (const s of ray) {
        if (effects && barricaded(pub, s, ply)) break;
        if (!board[s]) continue;
        if (able(s, slider) || able(s, 'q')) return true;
        break;
      }
    }
  }
  return false;
}

/**
 * Every move `color` could physically make, ignoring king safety.
 * Castling already refuses to leave, cross or enter an attacked square.
 */
export function pseudoMoves(pub: PublicState, color: Color, only?: Square): Move[] {
  const { board } = pub;
  const ply = nextPlyOf(pub.ply, color);
  const effects = pub.effects.length > 0;
  const moves: Move[] = [];
  const blocked = (s: Square) => effects && barricaded(pub, s, ply);
  const takeable = (p: Piece) => p.color !== color && !(effects && hasEffect(pub, 'shield', p.id, ply));
  const open = (s: Square) => {
    if (blocked(s)) return false;
    const p = board[s];
    return p === null || takeable(p);
  };

  for (let from = 0; from < 64; from++) {
    if (only !== undefined && from !== only) continue;
    const piece = board[from];
    if (!piece || piece.color !== color) continue;
    if (effects && hasEffect(pub, 'frozen', piece.id, ply)) continue;
    const first = moves.length;
    const add = (to: Square) => moves.push({ from, to });

    if (piece.type === 'p') {
      const dir = forward(color);
      const f = fileOf(from);
      const r = rankOf(from) + dir;
      const push = (to: Square, extra?: Partial<Move>) => {
        if (isEdgeRank(to)) for (const promo of ['q', 'r', 'b', 'n'] as const) moves.push({ from, to, promo });
        else moves.push({ from, to, ...extra });
      };
      if (onBoard(f, r)) {
        const one = sq(f, r);
        if (!board[one] && !blocked(one)) {
          push(one);
          if (rankOf(from) === (color === 'w' ? 1 : 6)) {
            const two = sq(f, r + dir);
            if (!board[two] && !blocked(two)) add(two);
          }
        }
        for (const df of [-1, 1]) {
          if (!onBoard(f + df, r)) continue;
          const to = sq(f + df, r);
          if (blocked(to)) continue;
          const target = board[to];
          if (target) {
            if (takeable(target)) push(to);
          } else if (pub.enPassant && pub.enPassant.target === to && pub.enPassant.ply >= pub.ply - 1) {
            const victim = board[sq(f + df, rankOf(from))];
            if (victim && victim.id === pub.enPassant.pawnId && takeable(victim)) push(to, { enPassant: true });
          }
        }
      }
    } else if (piece.type === 'n') {
      for (const to of KNIGHT_STEPS[from]) if (open(to)) add(to);
    } else if (piece.type === 'k') {
      for (const to of KING_STEPS[from]) if (open(to)) add(to);
      const home = color === 'w' ? 4 : 60;
      if (!piece.moved && from === home && !isAttacked(pub, from, other(color))) {
        for (const [side, rookAt, between, path] of [
          ['k', home + 3, [home + 1, home + 2], [home + 1, home + 2]],
          ['q', home - 4, [home - 1, home - 2, home - 3], [home - 1, home - 2]],
        ] as const) {
          const rook = board[rookAt];
          if (!rook || rook.type !== 'r' || rook.color !== color || rook.moved) continue;
          if (effects && hasEffect(pub, 'frozen', rook.id, ply)) continue;
          if (between.some((s) => board[s] || blocked(s))) continue;
          if (path.some((s) => attackedAfterStep(pub, from, s, color))) continue;
          moves.push({ from, to: path[1], castle: side });
        }
      }
    } else {
      const rays = piece.type === 'r' ? ORTHO_RAYS : piece.type === 'b' ? DIAG_RAYS : QUEEN_RAYS;
      for (const ray of rays[from]) {
        for (const to of ray) {
          if (blocked(to)) break;
          const target = board[to];
          if (!target) add(to);
          else {
            if (takeable(target)) add(to);
            break;
          }
        }
      }
    }

    if (effects && piece.type !== 'n' && hasEffect(pub, 'horse', piece.id, ply)) {
      for (const to of KNIGHT_STEPS[from]) {
        if (!open(to) || moves.some((m, i) => i >= first && m.to === to)) continue;
        if (piece.type === 'p' && isEdgeRank(to)) continue;
        add(to);
      }
    }
  }
  return moves;
}

/** Would the king standing on `from` be attacked if it stood on `to`? */
function attackedAfterStep(pub: PublicState, from: Square, to: Square, color: Color): boolean {
  const board = pub.board.slice();
  board[to] = board[from];
  board[from] = null;
  return isAttacked({ ...pub, board }, to, other(color));
}

/** Applies a move to a copy of the board. Does not touch traps, effects or turn order. */
export function moveOnBoard(board: Board, move: Move): { board: Board; captured: Piece | null; capturedAt: Square } {
  const next = board.slice();
  const piece = next[move.from]!;
  let capturedAt = move.to;
  if (move.enPassant) capturedAt = sq(fileOf(move.to), rankOf(move.from));
  const captured = next[capturedAt];
  next[capturedAt] = null;
  next[move.from] = null;
  next[move.to] = move.promo
    ? { ...piece, type: move.promo, moved: true, promoted: true }
    : { ...piece, moved: true };
  if (move.castle) {
    const rookFrom = move.castle === 'k' ? move.from + 3 : move.from - 4;
    const rookTo = move.castle === 'k' ? move.from + 1 : move.from - 1;
    next[rookTo] = { ...next[rookFrom]!, moved: true };
    next[rookFrom] = null;
  }
  return { board: next, captured, capturedAt };
}
