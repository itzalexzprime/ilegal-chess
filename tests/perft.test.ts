import { describe, expect, it } from 'vitest';
import { fromFen, isSafeMove, moveOnBoard, newGame, other, pseudoMoves, toMove } from '../src/engine';
import type { PublicState } from '../src/engine';

/** Counts leaf positions. Published totals catch any error in move generation. */
function perft(pub: PublicState, depth: number): number {
  const color = toMove(pub);
  let nodes = 0;
  for (const m of pseudoMoves(pub, color)) {
    if (!isSafeMove(pub, color, m)) continue;
    if (depth === 1) {
      nodes++;
      continue;
    }
    const piece = pub.board[m.from]!;
    const double = piece.type === 'p' && Math.abs(m.to - m.from) === 16;
    nodes += perft(
      {
        ...pub,
        board: moveOnBoard(pub.board, m).board,
        ply: pub.ply + 1,
        enPassant: double ? { target: (m.from + m.to) / 2, pawnId: piece.id, ply: pub.ply } : null,
      },
      depth - 1,
    );
  }
  return nodes;
}

describe('normal chess move generation (perft)', () => {
  it('start position', () => {
    expect(perft(newGame().pub, 4)).toBe(197281);
  });
  it('castling, en passant, promotion and pins ("Kiwipete")', () => {
    expect(perft(fromFen('r3k2r/p1ppqpb1/bn2pnp1/3PN3/1p2P3/2N2Q1p/PPPBBPPP/R3K2R w KQkq -').pub, 3)).toBe(97862);
  });
  it('rook endgame with en passant checks', () => {
    expect(perft(fromFen('8/2p5/3p4/KP5r/1R3p1k/8/4P1P1/8 w - -').pub, 4)).toBe(43238);
  });
  it('promotions', () => {
    expect(perft(fromFen('rnbq1k1r/pp1Pbppp/2p5/8/2B5/8/PPP1NnPP/RNBQK2R w KQ -').pub, 3)).toBe(62379);
  });
  it('colours alternate', () => {
    expect(other(toMove(newGame().pub))).toBe('b');
  });
});
