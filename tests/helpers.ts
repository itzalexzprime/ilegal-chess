import { apply, cardAction, parseSquare, squareName, legalMoves } from '../src/engine';
import type { Action, CardId, Color, GameState, PieceType } from '../src/engine';

export const s = parseSquare;

export const act = (state: GameState, action: Action) => apply(state, action).state;

/** move(state, 'e2e4') or move(state, 'a7a8n') */
export const move = (state: GameState, text: string) =>
  act(state, {
    type: 'move',
    from: s(text.slice(0, 2)),
    to: s(text.slice(2, 4)),
    promo: text[4] as PieceType | undefined,
  });

export const give = (state: GameState, color: Color, ...cards: CardId[]): GameState => ({
  pub: { ...state.pub, handCount: { ...state.pub.handCount, [color]: cards.length } },
  priv: { ...state.priv, [color]: { hand: cards, traps: [], offer: null } },
});

export const play = (state: GameState, card: CardId, squares: string[] = [], choice?: PieceType) =>
  act(state, cardAction(state, card, squares.map(s), choice));

export const at = (state: GameState, name: string) => {
  const p = state.pub.board[s(name)];
  return p ? p.color + p.type : null;
};

export const targets = (state: GameState, from: string) =>
  legalMoves(state)
    .filter((m) => m.from === s(from))
    .map((m) => squareName(m.to))
    .sort();
