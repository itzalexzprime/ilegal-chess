import { describe, expect, it } from 'vitest';
import { apply, fromFen, inDanger, isStuck, legalMoves, newGame, redact } from '../src/engine';
import { act, at, give, move, play, s, targets } from './helpers';

describe('protected king', () => {
  it('refuses a move that leaves the king attacked', () => {
    // The e2 rook is pinned by the e8 rook.
    const state = fromFen('4r2k/8/8/8/8/8/4R3/4K3 w');
    expect(targets(state, 'e2')).not.toContain('d2');
    expect(() => move(state, 'e2d2')).toThrow();
  });

  it('drops the protection when an attacked king cannot be saved, and the capture wins', () => {
    // Back-rank mate: every white move leaves the king attacked.
    let state = fromFen('7k/8/8/8/8/8/5PPP/r5K1 w');
    expect(inDanger(state.pub, 'w')).toBe(true);
    expect(legalMoves(state).length).toBeGreaterThan(0);
    state = move(state, 'g2g3');
    expect(state.pub.result).toBeNull();
    state = move(state, 'a1g1');
    expect(state.pub.result).toEqual({ winner: 'b', reason: 'king' });
  });

  it('keeps the protection while a card can save the king', () => {
    const state = give(fromFen('7k/8/8/8/8/8/5PPP/r5K1 w'), 'w', 'shield');
    expect(legalMoves(state)).toHaveLength(0);
    expect(isStuck(state)).toBe(false);
    const shielded = play(state, 'shield', ['g1']);
    expect(targets(shielded, 'g2')).toContain('g3');
  });

  it('is a draw when there is no safe move and the king is not attacked', () => {
    const state = fromFen('7k/5Q2/6K1/8/8/8/8/8 b');
    expect(isStuck(state)).toBe(true);
    expect(act(state, { type: 'nomove' }).pub.result).toEqual({ winner: null, reason: 'no-move' });
  });

  it('does not let a player claim a draw while moves remain', () => {
    expect(() => act(newGame(), { type: 'nomove' })).toThrow();
  });
});

describe('turns and drafting', () => {
  const shuffle = ['g1f3', 'g8f6', 'f3g1', 'f6g8'];
  const fiveTurnsEach = () => {
    let state = newGame();
    for (let i = 0; i < 9; i++) state = move(state, shuffle[i % 4]);
    return state;
  };

  it('offers a draft after a player’s 5th move', () => {
    const state = fiveTurnsEach();
    expect(state.pub.phase).toBe('draft');
    expect(state.pub.draftFor).toBe('w');
  });

  it('keeps one card, and the opponent only learns the count', () => {
    let state = fiveTurnsEach();
    state.priv.w!.offer = ['shield', 'meteor', 'swap'];
    state = act(state, { type: 'draft', color: 'w', keep: 1 });
    expect(state.priv.w!.hand).toEqual(['meteor']);
    expect(state.pub.handCount.w).toBe(1);
    expect(redact(state, 'b').priv.w).toBeUndefined();
  });

  it('requires a swap when the hand is full, or a skip', () => {
    const full = () => {
      const state = give(fiveTurnsEach(), 'w', 'shield', 'swap', 'freeze');
      state.priv.w!.offer = ['meteor', 'revive', 'horse'];
      return state;
    };
    expect(() => act(full(), { type: 'draft', color: 'w', keep: 0 })).toThrow();
    expect(act(full(), { type: 'draft', color: 'w', keep: 0, replace: 1 }).priv.w!.hand).toEqual(['shield', 'meteor', 'freeze']);
    expect(act(full(), { type: 'draft', color: 'w', keep: null }).pub.handCount.w).toBe(3);
  });

  it('allows only one card per turn', () => {
    const state = give(newGame(), 'w', 'shield', 'shield');
    expect(() => play(play(state, 'shield', ['e2']), 'shield', ['d2'])).toThrow();
  });

  it('never changes the state it was given', () => {
    const state = newGame();
    const before = JSON.stringify(state);
    apply(state, { type: 'move', from: s('e2'), to: s('e4') });
    expect(JSON.stringify(state)).toBe(before);
  });

  it('handles resigning and agreed draws', () => {
    expect(act(newGame(), { type: 'resign', color: 'w' }).pub.result).toEqual({ winner: 'b', reason: 'resign' });
    expect(act(newGame(), { type: 'agreeDraw' }).pub.result?.winner).toBeNull();
  });

  it('promotes to the chosen piece', () => {
    const state = move(fromFen('8/P6k/8/8/8/8/7K/8 w'), 'a7a8n');
    expect(at(state, 'a8')).toBe('wn');
  });
});
