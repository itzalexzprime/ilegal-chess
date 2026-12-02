/** What the game screen needs, whoever the opponent is. */
import { computeTriggers, isStuck, toMove } from '../engine';
import type { Action, Color, GameEvent, GameState } from '../engine';

export interface Session {
  /** Already redacted: holds only the viewer's hidden information. */
  view: GameState;
  /** Whose side is at the bottom of the board. */
  viewer: Color;
  names: Record<Color, string>;
  /** Latest events, with a counter so each batch is handled once. */
  events: { seq: number; list: GameEvent[] };
  /** False while it is someone else's decision. */
  canAct: boolean;
  submit(action: Action): void;
  resign(): void;
  leave(): void;
  /** Hides the screen between two players sharing a device. */
  curtain?: { name: string; lift(): void };
  draw?: { status: 'none' | 'sent' | 'received'; offer(): void; answer(accept: boolean): void };
  rematch?: { label: string; disabled?: boolean; request(): void };
  /** Connection or verification news. */
  notice?: { text: string; action?: { label: string; run(): void } };
}

/**
 * The next thing that needs no decision, for the colours this device controls:
 * reacting with face-down cards, or conceding a draw when nothing can be done.
 */
export function automaticAction(state: GameState, controls: readonly Color[]): Action | null {
  const { pub } = state;
  if (pub.phase === 'respond') {
    const color = pub.pending!.waiting[0];
    if (!controls.includes(color)) return null;
    const traps = state.priv[color]?.traps ?? [];
    return { type: 'respond', color, triggers: computeTriggers(pub, color, traps, pub.pending!.arrivals) };
  }
  if (pub.phase === 'play' && controls.includes(toMove(pub)) && isStuck(state)) return { type: 'nomove' };
  return null;
}

/** Whose decision the game is waiting for. */
export const decider = (state: GameState): Color =>
  state.pub.phase === 'draft' ? state.pub.draftFor! : toMove(state.pub);

export const cryptoRandom = () => crypto.getRandomValues(new Uint32Array(1))[0] / 2 ** 32;
