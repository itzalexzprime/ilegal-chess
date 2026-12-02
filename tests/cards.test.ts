import { describe, expect, it } from 'vitest';
import { CARDS, CARD_IDS, computeTriggers, fromFen, hasEffect, newGame, rollOffer, toMove } from '../src/engine';
import type { GameState } from '../src/engine';
import { act, at, give, move, play, s, targets } from './helpers';

/** The responder's browser: work out which face-down cards go off and report them. */
function respond(state: GameState): GameState {
  while (state.pub.phase === 'respond') {
    const color = state.pub.pending!.waiting[0];
    const triggers = computeTriggers(state.pub, color, state.priv[color]!.traps, state.pub.pending!.arrivals);
    state = act(state, { type: 'respond', color, triggers });
  }
  return state;
}
const go = (state: GameState, text: string) => respond(move(state, text));

const open = (fen = 'r3k3/pppp4/8/8/8/8/PPPP4/R2QK3 w') => fromFen(fen);

describe('card list', () => {
  it('has at least 15 cards across three rarities', () => {
    expect(CARD_IDS.length).toBeGreaterThanOrEqual(15);
    expect(new Set(CARD_IDS.map((id) => CARDS[id].rarity)).size).toBe(3);
  });

  it('offers three different cards, rare ones less often', () => {
    let seed = 1;
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    const seen = { common: 0, rare: 0, legendary: 0 };
    for (let i = 0; i < 3000; i++) {
      const offer = rollOffer(random);
      expect(new Set(offer).size).toBe(3);
      for (const id of offer) seen[CARDS[id].rarity]++;
    }
    expect(seen.common).toBeGreaterThan(seen.rare);
    expect(seen.rare).toBeGreaterThan(seen.legendary);
  });
});

describe('no card wins on the spot', () => {
  it('forbids capturing a king on a turn when a card was played', () => {
    let state = give(fromFen('4k3/8/8/8/8/8/8/Q3K3 w'), 'w', 'teleport');
    state = play(state, 'teleport', ['a1', 'e7']);
    expect(targets(state, 'e7')).not.toContain('e8');
  });

  it('delays the meteor so the opponent can step out', () => {
    let state = give(open('8/8/8/3k4/8/8/8/K7 w'), 'w', 'meteor');
    state = play(state, 'meteor', ['d5']);
    expect(at(state, 'd5')).toBe('bk');
    state = go(state, 'a1a2');
    // d5, e5, d6 and e6 are marked, so the king has to leave all four.
    expect(targets(state, 'd5')).toEqual(['c4', 'c5', 'c6', 'd4', 'e4']);
  });

  it('strikes after the opponent’s turn, your own pieces included', () => {
    let state = give(open('4k3/8/8/3pP3/8/8/8/K7 w'), 'w', 'meteor');
    state = play(state, 'meteor', ['d4']);
    state = go(state, 'a1a2');
    state = go(state, 'e8e7');
    expect(at(state, 'd5')).toBeNull();
    expect(at(state, 'e5')).toBeNull();
    expect(state.pub.captured.w).toContain('p');
  });

  it('calls it a draw when one meteor takes both kings', () => {
    let state = fromFen('8/8/8/3kK3/8/8/P7/8 w');
    // The meteor lands at the end of this turn and white's king is frozen inside it.
    state.pub.effects.push({ kind: 'meteor', squares: [s('d5'), s('e5')], until: 0 });
    state.pub.effects.push({ kind: 'frozen', pieceId: state.pub.board[s('e5')]!.id, until: 0 });
    state = go(state, 'a2a3');
    expect(state.pub.result).toEqual({ winner: null, reason: 'both-kings' });
  });
});

describe('common cards', () => {
  it('Shield blocks capture for one opponent turn', () => {
    let state = give(fromFen('3rk3/8/8/8/8/8/8/3QK3 w'), 'w', 'shield');
    state = play(state, 'shield', ['d1']);
    state = go(state, 'e1e2');
    expect(targets(state, 'd8')).not.toContain('d1');
    state = go(state, 'e8e7');
    state = go(state, 'e2f2');
    expect(targets(state, 'd8')).toContain('d1');
  });

  it('Sidestep moves one square and you still move', () => {
    let state = give(newGame(), 'w', 'sidestep');
    state = play(state, 'sidestep', ['e2', 'e3']);
    expect(at(state, 'e3')).toBe('wp');
    expect(toMove(state.pub)).toBe('w');
  });

  it('Freeze stops an enemy piece for one turn', () => {
    let state = give(newGame(), 'w', 'freeze');
    state = play(state, 'freeze', ['b8']);
    state = go(state, 'e2e4');
    expect(targets(state, 'b8')).toEqual([]);
    state = go(state, 'e7e5');
    state = go(state, 'd2d3');
    expect(targets(state, 'b8').length).toBeGreaterThan(0);
  });

  it('Shove pushes an enemy back toward its own side', () => {
    let state = give(fromFen('4k3/8/8/4n3/8/8/8/4K3 w'), 'w', 'shove');
    state = play(state, 'shove', ['e5']);
    expect(at(state, 'e6')).toBe('bn');
  });

  it('Banana Peel slides the piece one more square', () => {
    let state = give(newGame(), 'w', 'banana');
    state = play(state, 'banana', ['e5']);
    state = go(state, 'e2e3');
    state = go(state, 'e7e5');
    expect(at(state, 'e4')).toBe('bp');
    expect(state.pub.armed.w).toEqual([]);
  });

  it('Tripwire holds the piece for its next turn', () => {
    let state = give(newGame(), 'w', 'tripwire');
    state = play(state, 'tripwire', ['c6']);
    state = go(state, 'e2e3');
    state = go(state, 'b8c6');
    state = go(state, 'd2d3');
    expect(targets(state, 'c6')).toEqual([]);
    state = go(state, 'e7e6');
    state = go(state, 'a2a3');
    expect(targets(state, 'c6').length).toBeGreaterThan(0);
  });
});

describe('rare cards', () => {
  it('Teleport sends any piece but the king to any empty square', () => {
    let state = give(newGame(), 'w', 'teleport');
    expect(() => play(state, 'teleport', ['e1', 'e4'])).toThrow();
    state = play(state, 'teleport', ['b1', 'd5']);
    expect(at(state, 'd5')).toBe('wn');
  });

  it('Double Move gives two moves as one turn', () => {
    let state = give(newGame(), 'w', 'doublemove');
    state = play(state, 'doublemove');
    state = go(state, 'e2e4');
    expect(toMove(state.pub)).toBe('w');
    state = go(state, 'd2d4');
    expect(toMove(state.pub)).toBe('b');
    expect(state.pub.turnsTaken.w).toBe(1);
  });

  it('Landmine destroys the piece that lands on it', () => {
    let state = give(newGame(), 'w', 'landmine');
    state = play(state, 'landmine', ['c6']);
    state = go(state, 'e2e3');
    state = go(state, 'b8c6');
    expect(at(state, 'c6')).toBeNull();
    expect(state.pub.captured.b).toEqual(['n']);
  });

  it('Landmine can destroy the king', () => {
    let state = give(fromFen('8/8/3k4/8/8/8/8/K7 w'), 'w', 'landmine');
    state = play(state, 'landmine', ['d5']);
    state = go(state, 'a1a2');
    state = go(state, 'd6d5');
    expect(state.pub.result).toEqual({ winner: 'w', reason: 'king' });
  });

  it('keeps a trap secret in the public state', () => {
    const state = play(give(newGame(), 'w', 'landmine'), 'landmine', ['c6']);
    expect(JSON.stringify(state.pub)).not.toContain('landmine');
    expect(state.pub.armed.w).toHaveLength(1);
  });

  it('Swap trades two pieces', () => {
    const state = play(give(newGame(), 'w', 'swap'), 'swap', ['a1', 'b1']);
    expect(at(state, 'a1')).toBe('wn');
    expect(at(state, 'b1')).toBe('wr');
  });

  it('Barricade blocks sliding pieces', () => {
    const state = play(give(open('4k3/8/8/8/8/8/8/R3K3 w'), 'w', 'barricade'), 'barricade', ['a4']);
    expect(targets(state, 'a1')).not.toContain('a4');
    expect(targets(state, 'a1')).not.toContain('a6');
    expect(targets(state, 'a1')).toContain('a3');
  });

  it('Horse Costume adds knight moves for one turn', () => {
    const state = play(give(newGame(), 'w', 'horse'), 'horse', ['a1']);
    expect(targets(state, 'a1')).toContain('b3');
  });

  it('Stampede pushes every free pawn, both colours', () => {
    const state = play(give(newGame(), 'w', 'stampede'), 'stampede');
    expect(at(state, 'e3')).toBe('wp');
    expect(at(state, 'e6')).toBe('bp');
  });

  it('Booby Trap takes the attacker with it', () => {
    let state = give(fromFen('3rk3/8/8/8/8/8/8/3NK3 w'), 'w', 'boobytrap');
    state = play(state, 'boobytrap', ['d1']);
    state = go(state, 'e1e2');
    state = go(state, 'd8d1');
    expect(at(state, 'd1')).toBeNull();
    expect(state.pub.captured.b).toEqual(['r']);
  });
});

describe('legendary cards', () => {
  it('Revive returns a captured piece to the back two ranks', () => {
    const start = give(open('4k3/8/8/8/8/8/8/4K3 w'), 'w', 'revive');
    start.pub.captured.w = ['q'];
    expect(() => play(start, 'revive', ['d4'], 'q')).toThrow();
    const state = play(start, 'revive', ['d2'], 'q');
    expect(at(state, 'd2')).toBe('wq');
    expect(state.pub.captured.w).toEqual([]);
  });

  it('Mind Control moves an enemy piece, never the king', () => {
    let state = give(newGame(), 'w', 'mindcontrol');
    expect(() => play(state, 'mindcontrol', ['e8', 'e7'])).toThrow();
    state = play(state, 'mindcontrol', ['b8', 'a6']);
    expect(at(state, 'a6')).toBe('bn');
    expect(toMove(state.pub)).toBe('w');
  });

  it('Field Promotion upgrades a pawn to a knight or bishop only', () => {
    const state = give(newGame(), 'w', 'promotion');
    expect(() => play(state, 'promotion', ['e2'], 'q')).toThrow();
    expect(at(play(state, 'promotion', ['e2'], 'b'), 'e2')).toBe('wb');
  });

  it('never leaves a pawn on the first or last rank', () => {
    const state = give(newGame(), 'w', 'teleport');
    state.pub.board[s('h8')] = null;
    expect(() => play(state, 'teleport', ['a2', 'h8'])).toThrow();
  });
});

describe('effects', () => {
  it('expire on their own', () => {
    let state = play(give(newGame(), 'w', 'shield'), 'shield', ['e2']);
    state = go(state, 'd2d3');
    state = go(state, 'd7d6');
    expect(hasEffect(state.pub, 'shield', state.pub.board[s('e2')]!.id, state.pub.ply)).toBe(false);
  });
});
