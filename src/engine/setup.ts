import type { Board, Color, GameState, PieceType, PrivateState, PublicState } from './types';
import { parseSquare, sq } from './board';

export function emptyPublic(board: Board = Array(64).fill(null)): PublicState {
  return {
    board,
    ply: 0,
    phase: 'play',
    effects: [],
    captured: { w: [], b: [] },
    handCount: { w: 0, b: 0 },
    armed: { w: [], b: [] },
    turnsTaken: { w: 0, b: 0 },
    cardPlayed: false,
    movesLeft: 1,
    enPassant: null,
    pending: null,
    draftFor: null,
    quietPlies: 0,
    nextId: 100,
    lastMove: null,
    result: null,
  };
}

export const emptyPrivate = (): PrivateState => ({ hand: [], traps: [], offer: null });

export function newGame(): GameState {
  const board: Board = Array(64).fill(null);
  const back: PieceType[] = ['r', 'n', 'b', 'q', 'k', 'b', 'n', 'r'];
  let id = 1;
  for (let f = 0; f < 8; f++) {
    board[sq(f, 0)] = { id: id++, type: back[f], color: 'w', moved: false };
    board[sq(f, 1)] = { id: id++, type: 'p', color: 'w', moved: false };
    board[sq(f, 6)] = { id: id++, type: 'p', color: 'b', moved: false };
    board[sq(f, 7)] = { id: id++, type: back[f], color: 'b', moved: false };
  }
  return { pub: emptyPublic(board), priv: { w: emptyPrivate(), b: emptyPrivate() } };
}

/** Builds a position from FEN. Used by tests. */
export function fromFen(fen: string): GameState {
  const [placement, turn = 'w', castling = '-', ep = '-'] = fen.split(' ');
  const board: Board = Array(64).fill(null);
  let id = 1;
  placement.split('/').forEach((row, i) => {
    let file = 0;
    for (const ch of row) {
      if (/\d/.test(ch)) file += Number(ch);
      else {
        const color: Color = ch === ch.toUpperCase() ? 'w' : 'b';
        board[sq(file++, 7 - i)] = { id: id++, type: ch.toLowerCase() as PieceType, color, moved: true };
      }
    }
  });
  const unmove = (name: string) => {
    const p = board[parseSquare(name)];
    if (p) p.moved = false;
  };
  if (castling.includes('K')) ['e1', 'h1'].forEach(unmove);
  if (castling.includes('Q')) ['e1', 'a1'].forEach(unmove);
  if (castling.includes('k')) ['e8', 'h8'].forEach(unmove);
  if (castling.includes('q')) ['e8', 'a8'].forEach(unmove);
  const pub = emptyPublic(board);
  pub.ply = turn === 'w' ? 0 : 1;
  if (ep !== '-') {
    const target = parseSquare(ep);
    const pawn = board[turn === 'w' ? target - 8 : target + 8];
    if (pawn) pub.enPassant = { target, pawnId: pawn.id, ply: pub.ply - 1 };
  }
  return { pub, priv: { w: emptyPrivate(), b: emptyPrivate() } };
}
