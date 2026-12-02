/**
 * A small alpha-beta search over the public board. It treats capturing the king as winning
 * and knows about effects everyone can see, but nothing about face-down cards.
 */
import { fileOf, moveOnBoard, other, pseudoMoves, rankOf, toMove } from '../engine';
import type { Board, Color, Move, PieceType, PublicState } from '../engine';

export const VALUE: Record<PieceType, number> = { p: 100, n: 320, b: 330, r: 500, q: 900, k: 20000 };
export const WIN = 1_000_000;
/** How much each step forward is worth per file: centre pawns matter, edge pawns barely. */
const PAWN_STEP = [1, 3, 8, 16, 16, 8, 3, 1];

export class OutOfTime extends Error {}

export interface Clock {
  deadline: number;
  nodes: number;
}

/** How good the board is for `color`. */
export function evaluate(board: Board, color: Color): number {
  let score = 0;
  for (let s = 0; s < 64; s++) {
    const p = board[s];
    if (!p) continue;
    const centre = 6 - Math.abs(fileOf(s) - 3.5) - Math.abs(rankOf(s) - 3.5);
    const advance = p.color === 'w' ? rankOf(s) : 7 - rankOf(s);
    let v = VALUE[p.type];
    if (p.type === 'p') v += (advance - 1) * PAWN_STEP[fileOf(s)] + Math.max(0, advance - 3) ** 2 * 12;
    else if (p.type === 'n' || p.type === 'b') v += centre * 9 + (advance > 0 ? 12 : 0);
    else if (p.type === 'r' || p.type === 'q') v += centre * 2;
    else v -= advance * 14;
    score += p.color === color ? v : -v;
  }
  return score;
}

/** The position after a move: next turn, with any meteor due this turn landing. */
export function child(pub: PublicState, move: Move): PublicState {
  const piece = pub.board[move.from]!;
  const { board } = moveOnBoard(pub.board, move);
  let effects = pub.effects;
  if (effects.length > 0) {
    for (const e of effects) if (e.kind === 'meteor' && e.until <= pub.ply) for (const s of e.squares) board[s] = null;
    effects = effects.filter((e) => e.until > pub.ply);
  }
  const double = piece.type === 'p' && Math.abs(move.to - move.from) === 16;
  return {
    ...pub,
    board,
    effects,
    ply: pub.ply + 1,
    cardPlayed: false,
    enPassant: double ? { target: (move.from + move.to) / 2, pawnId: piece.id, ply: pub.ply } : null,
  };
}

const hasKing = (board: Board, color: Color) => board.some((p) => p?.type === 'k' && p.color === color);

/** Most valuable victim first, cheapest attacker first: alpha-beta prunes far more. */
const order = (board: Board, moves: Move[]) => {
  const rank = (m: Move) => {
    const victim = board[m.to];
    return (victim ? VALUE[victim.type] * 10 - VALUE[board[m.from]!.type] / 100 : 0) + (m.promo === 'q' ? 8000 : 0);
  };
  return moves.sort((a, b) => rank(b) - rank(a));
};

function tick(clock: Clock) {
  if ((++clock.nodes & 1023) === 0 && performance.now() > clock.deadline) throw new OutOfTime();
}

/** Follows captures only, so the search never stops in the middle of an exchange. */
function quiet(pub: PublicState, alpha: number, beta: number, depth: number, clock: Clock): number {
  tick(clock);
  const color = toMove(pub);
  const stand = evaluate(pub.board, color);
  if (stand >= beta || depth === 0) return stand;
  let best = Math.max(alpha, stand);
  const captures = pseudoMoves(pub, color).filter((m) => pub.board[m.to] !== null);
  for (const m of order(pub.board, captures)) {
    if (pub.board[m.to]!.type === 'k') return WIN;
    const score = -quiet(child(pub, m), -beta, -best, depth - 1, clock);
    if (score >= beta) return score;
    if (score > best) best = score;
  }
  return best;
}

/** Score of the position for the player on turn. */
export function negamax(pub: PublicState, depth: number, alpha: number, beta: number, clock: Clock): number {
  const color = toMove(pub);
  // A meteor can take a king between turns.
  if (!hasKing(pub.board, color)) return hasKing(pub.board, other(color)) ? -WIN - depth : 0;
  if (!hasKing(pub.board, other(color))) return WIN + depth;
  if (depth <= 0) return quiet(pub, alpha, beta, 4, clock);
  tick(clock);
  const moves = order(pub.board, pseudoMoves(pub, color));
  if (moves.length === 0) return 0;
  let best = -Infinity;
  for (const m of moves) {
    if (pub.board[m.to]?.type === 'k') return WIN + depth;
    const score = -negamax(child(pub, m), depth - 1, -beta, -Math.max(alpha, best), clock);
    if (score > best) best = score;
    if (best >= beta) break;
  }
  return best;
}
