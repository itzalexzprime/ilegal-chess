import { legalMoves } from '../engine';
import type { Action, Color, GameState } from '../engine';

export type Level = 'easy' | 'medium' | 'hard';

/** Placeholder until the bots stage: any legal move. */
export async function chooseInWorker(state: GameState, color: Color, _level: Level): Promise<Action> {
  if (state.pub.phase === 'draft') return { type: 'draft', color, keep: null };
  const moves = legalMoves(state);
  const m = moves[Math.floor(Math.random() * moves.length)];
  return { type: 'move', from: m.from, to: m.to, promo: m.promo };
}
