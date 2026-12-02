/**
 * Picks the bot's next action. It is only ever given a redacted state, so it cannot see the
 * other hand or the other side's face-down cards.
 */
import { CARDS, HAND_LIMIT, apply, cardAction, cardPlays, computeTriggers, legalMoves, other, pseudoMoves, toMove } from '../engine';
import type { Action, CardId, Color, GameState, Move, PublicState, Square } from '../engine';
import { OutOfTime, VALUE, WIN, child, evaluate, negamax, type Clock } from './search';

export type Level = 'easy' | 'medium' | 'hard';

export interface Settings {
  depth: number;
  /** Milliseconds for one decision. */
  budget: number;
  noise: number;
  /** How often it just plays any move. */
  blunder: number;
  random: () => number;
}

const SETTINGS: Record<Level, Omit<Settings, 'random'>> = {
  easy: { depth: 1, budget: 300, noise: 90, blunder: 0.3 },
  medium: { depth: 2, budget: 900, noise: 20, blunder: 0 },
  hard: { depth: 6, budget: 2000, noise: 4, blunder: 0 },
};

/** Roughly what a card is worth, in centipawns: used for drafting and for not wasting it. */
const WORTH: Record<CardId, number> = {
  shield: 90, sidestep: 70, freeze: 110, shove: 70, banana: 50, tripwire: 90,
  teleport: 220, doublemove: 260, landmine: 230, swap: 120, barricade: 100, horse: 160, stampede: 50, boobytrap: 170,
  meteor: 380, revive: 330, mindcontrol: 340, promotion: 220,
};

type MoveAction = Extract<Action, { type: 'move' }>;
const asAction = (m: Move): MoveAction => ({ type: 'move', from: m.from, to: m.to, promo: m.promo });

/** Resolves pending reactions as far as this player can know them. */
function assumeResolved(state: GameState): GameState {
  while (state.pub.phase === 'respond') {
    const color = state.pub.pending!.waiting[0];
    const traps = state.priv[color]?.traps ?? [];
    state = apply(state, { type: 'respond', color, triggers: computeTriggers(state.pub, color, traps, state.pub.pending!.arrivals) }).state;
  }
  return state;
}

/** Value for `color` of making `move`, looking `depth - 1` further turns ahead. */
function moveScore(state: GameState, color: Color, move: Move, depth: number, clock: Clock): number {
  if (state.pub.board[move.to]?.type === 'k') return WIN + depth;
  // With two moves to spend, the second one matters as much as the first.
  if (state.pub.movesLeft === 2) {
    const next = assumeResolved(apply(state, asAction(move)).state);
    if (next.pub.phase === 'over') return next.pub.result!.winner === color ? WIN : -WIN;
    if (toMove(next.pub) === color && next.pub.phase === 'play') {
      let best = -Infinity;
      for (const second of legalMoves(next)) {
        best = Math.max(best, -negamax(child(next.pub, second), Math.min(depth, 2) - 1, -Infinity, -best, clock));
      }
      if (best > -Infinity) return best;
    }
  }
  return -negamax(child(state.pub, move), depth - 1, -Infinity, Infinity, clock);
}

interface Scored {
  move: Move;
  score: number;
}

/** Scores every legal move, deepening until the depth or the time runs out. */
function rankMoves(state: GameState, color: Color, settings: Settings, deadline: number): Scored[] {
  const moves = legalMoves(state);
  let ranked: Scored[] = moves.map((move) => ({ move, score: 0 }));
  for (let depth = 1; depth <= settings.depth; depth++) {
    // The first pass always finishes, so there is always a sensible answer.
    const clock: Clock = { deadline: depth === 1 ? Infinity : deadline, nodes: 0 };
    try {
      const next: Scored[] = [];
      let best = -Infinity;
      for (const { move } of ranked) {
        let score: number;
        if (state.pub.movesLeft === 1 && depth > 1 && state.pub.board[move.to]?.type !== 'k') {
          // A narrow window just below the best is enough to rank the rest.
          const floor = best - settings.noise - 1;
          score = -negamax(child(state.pub, move), depth - 1, -Infinity, -floor, clock);
        } else {
          score = moveScore(state, color, move, depth, clock);
        }
        best = Math.max(best, score);
        next.push({ move, score });
      }
      ranked = next.sort((a, b) => b.score - a.score);
    } catch (error) {
      if (error instanceof OutOfTime) break;
      throw error;
    }
    if (ranked.length <= 1 || ranked[0].score >= WIN) break;
  }
  return ranked;
}

/** Quick value of the best thing to do from here. */
function glance(state: GameState, color: Color, depth: number, deadline: number): number {
  if (state.pub.phase === 'over') {
    const { winner } = state.pub.result!;
    return winner === null ? 0 : winner === color ? WIN : -WIN;
  }
  if (toMove(state.pub) !== color || state.pub.phase !== 'play') return evaluate(state.pub.board, color);
  const clock: Clock = { deadline, nodes: 0 };
  let moves = legalMoves(state);
  // Two-move turns are expensive: only try the moves that look best on their own.
  if (state.pub.movesLeft === 2) {
    const first = moves.map((m) => ({ m, v: -negamax(child(state.pub, m), 0, -Infinity, Infinity, clock) }));
    moves = first.sort((a, b) => b.v - a.v).slice(0, 8).map((x) => x.m);
  }
  let best = -Infinity;
  for (const m of moves) best = Math.max(best, moveScore(state, color, m, depth, clock));
  return best === -Infinity ? -WIN : best;
}

/** A face-down card is worth more where the enemy is likely to step. */
function trapScore(pub: PublicState, color: Color, card: CardId, square: Square): number {
  if (card === 'boobytrap') {
    const attacked = pseudoMoves(pub, other(color)).some((m) => m.to === square);
    return (VALUE[pub.board[square]!.type] / 4) * (attacked ? 2 : 0.4);
  }
  let score = 0;
  for (const m of pseudoMoves(pub, other(color))) {
    if (m.to === square) score += 25 + VALUE[pub.board[m.from]!.type === 'k' ? 'r' : pub.board[m.from]!.type] / 25;
  }
  return score;
}

interface CardChoice {
  action: Action;
  gain: number;
  card: CardId;
}

/** The most promising way to use a card this turn, compared with just moving. */
function bestCard(state: GameState, color: Color, settings: Settings, baseline: number, deadline: number): CardChoice | null {
  const { pub } = state;
  const own = state.priv[color]!;
  let best: CardChoice | null = null;
  const consider = (choice: CardChoice) => {
    if (!best || choice.gain - WORTH[choice.card] > best.gain - WORTH[best.card]) best = choice;
  };

  for (const id of new Set(own.hand)) {
    const card = CARDS[id];
    let plays = [...cardPlays(card, { pub, color, own })];
    if (plays.length === 0) continue;
    if (card.trap) {
      const scored = plays.map((p) => ({ p, v: trapScore(pub, color, id, p.targets[0]) + settings.random() * 12 }));
      const top = scored.sort((a, b) => b.v - a.v)[0];
      consider({ action: cardAction(state, id, top.p.targets), gain: WORTH[id] * Math.min(1.3, top.v / 40), card: id });
      continue;
    }
    // Easy bots don't look at every possibility.
    if (settings.depth === 1 && deadline !== Infinity) plays = plays.sort(() => settings.random() - 0.5).slice(0, 6);

    const after = plays.map((p) => {
      const action = cardAction(state, id, p.targets, p.choice);
      return { action, state: assumeResolved(apply(state, action).state) };
    });
    // Cheap pass over everything, then a closer look at the few that look best.
    const rough: { action: Action; state: GameState; v: number }[] = [];
    for (const a of after) {
      rough.push({ ...a, v: glance(a.state, color, 1, Infinity) });
      if (performance.now() > deadline && rough.length >= 8) break;
    }
    rough.sort((a, b) => b.v - a.v);
    for (const candidate of rough.slice(0, settings.depth === 1 ? 1 : 4)) {
      let value = candidate.v;
      if (settings.depth > 1) {
        try {
          value = glance(candidate.state, color, 2, deadline);
        } catch (error) {
          if (!(error instanceof OutOfTime)) throw error;
        }
      }
      consider({ action: candidate.action, gain: value - baseline, card: id });
    }
  }
  return best;
}

function draft(state: GameState, color: Color, settings: Settings): Action {
  const own = state.priv[color]!;
  const offer = own.offer!;
  const score = (id: CardId) => WORTH[id] + settings.random() * (settings.depth === 1 ? 400 : 60);
  const keep = offer.map((id, i) => ({ i, v: score(id) })).sort((a, b) => b.v - a.v)[0];
  if (own.hand.length < HAND_LIMIT) return { type: 'draft', color, keep: keep.i };
  const worst = own.hand.map((id, i) => ({ i, v: WORTH[id] })).sort((a, b) => a.v - b.v)[0];
  return WORTH[offer[keep.i]] > worst.v
    ? { type: 'draft', color, keep: keep.i, replace: worst.i }
    : { type: 'draft', color, keep: null };
}

export function chooseAction(state: GameState, color: Color, level: Level, overrides: Partial<Settings> = {}): Action {
  const settings: Settings = { ...SETTINGS[level], random: Math.random, ...overrides };
  if (state.pub.phase === 'draft') return draft(state, color, settings);
  const started = performance.now();
  const own = state.priv[color];
  const holding = !state.pub.cardPlayed && own !== undefined && own.hand.length > 0;
  const moves = rankMoves(state, color, settings, started + settings.budget * (holding ? 0.65 : 1));

  // Taking the king beats anything a card could do.
  const winning = moves.find((m) => state.pub.board[m.move.to]?.type === 'k');
  if (winning) return asAction(winning.move);

  // With no move available a card is the only way on, so no level may skip it.
  const mustPlay = moves.length === 0;
  if (holding && (mustPlay || settings.random() >= (level === 'easy' ? 0.65 : 0))) {
    const baseline = mustPlay ? -WIN : glance(state, color, Math.min(settings.depth, 2), Infinity);
    const choice = bestCard(state, color, settings, baseline, mustPlay ? Infinity : started + settings.budget);
    if (choice) {
      // A full hand wastes the next draft, so spend more freely then.
      const patience = own!.hand.length >= HAND_LIMIT ? 0.2 : level === 'easy' ? 0 : level === 'medium' ? 0.35 : 0.5;
      if (mustPlay || choice.gain >= WORTH[choice.card] * patience + 15) return choice.action;
    }
  }

  if (moves.length === 0) return { type: 'nomove' };
  if (settings.random() < settings.blunder) return asAction(moves[Math.floor(settings.random() * moves.length)].move);
  const noisy = moves.map((m) => ({ ...m, score: m.score + settings.random() * settings.noise }));
  return asAction(noisy.sort((a, b) => b.score - a.score)[0].move);
}
