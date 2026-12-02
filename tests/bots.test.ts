import { describe, expect, it } from 'vitest';
import { apply, fromFen, newGame, redact, rollOffer } from '../src/engine';
import type { Color, GameState } from '../src/engine';
import { chooseAction, type Level } from '../src/bots/bot';
import { automaticAction, decider } from '../src/game/session';
import { give, s } from './helpers';

const seeded = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

/** Plays a whole game between two bots; throws if either ever tries something illegal. */
function selfPlay(white: Level, black: Level, seed: number, maxPlies = 200) {
  const random = seeded(seed);
  let state: GameState = newGame();
  const used = new Set<string>();
  while (state.pub.phase !== 'over' && state.pub.ply < maxPlies) {
    if (state.pub.phase === 'draft') {
      const c = state.pub.draftFor!;
      if (!state.priv[c]!.offer) state = { pub: state.pub, priv: { ...state.priv, [c]: { ...state.priv[c]!, offer: rollOffer(random) } } };
    }
    let action = automaticAction(state, ['w', 'b']);
    if (!action) {
      const color: Color = decider(state);
      const level = color === 'w' ? white : black;
      // Fixed depth and no clock, so the same seed plays the same game on any machine.
      const depth = { easy: 1, medium: 2, hard: 3 }[level];
      action = chooseAction(redact(state, color), color, level, { random, depth, budget: 1e9 });
      if (action.type === 'card') used.add(action.card);
      if (action.type === 'trap') used.add(action.secret!.card);
    }
    state = apply(state, action).state;
  }
  return { state, used };
}

describe('bots', () => {
  it('takes a free queen', () => {
    const action = chooseAction(fromFen('4k3/8/8/3q4/8/8/8/3RK3 w'), 'w', 'hard', { budget: 300 });
    expect(action).toMatchObject({ type: 'move', from: s('d1'), to: s('d5') });
  });

  it('takes the king when it can', () => {
    for (const level of ['easy', 'medium', 'hard'] as const) {
      const action = chooseAction(fromFen('4k3/8/8/8/8/8/8/4RK2 w'), 'w', level, { budget: 200 });
      expect(action).toMatchObject({ to: s('e8') });
    }
  });

  it('plays a card when that is the only way to save its king', () => {
    const state = give(fromFen('7k/8/8/8/8/8/5PPP/r5K1 w'), 'w', 'shield');
    expect(chooseAction(state, 'w', 'medium').type).toBe('card');
  });

  it('only ever plays legal actions, and does use its cards', () => {
    const used = new Set<string>();
    for (let seed = 1; seed <= 6; seed++) {
      const game = selfPlay(seed % 2 ? 'medium' : 'easy', 'medium', seed * 101, 120);
      game.used.forEach((c) => used.add(c));
    }
    expect(used.size).toBeGreaterThan(4);
  });

  it('hard beats easy', () => {
    let hard = 0;
    let easy = 0;
    for (let seed = 1; seed <= 4; seed++) {
      const hardIs: Color = seed % 2 ? 'w' : 'b';
      const { state } = selfPlay(hardIs === 'w' ? 'hard' : 'easy', hardIs === 'b' ? 'hard' : 'easy', seed * 7919);
      if (state.pub.result?.winner === hardIs) hard++;
      else if (state.pub.result?.winner) easy++;
    }
    expect(hard).toBeGreaterThan(easy);
  });
});
