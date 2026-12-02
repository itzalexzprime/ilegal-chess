/**
 * The whole game as one pure function: apply(state, action) gives the next state.
 * No randomness and no I/O. Hidden information is optional, so the same code checks an
 * opponent's actions without knowing their hand or their traps.
 */
import { barricaded, colorAt, fileOf, findPiece, hasEffect, isAttacked, isEdgeRank, kingSquare, moveOnBoard, onBoard, other, pseudoMoves, rankOf, sq } from './board';
import { CARDS, cardPlays, removePiece, trapSecret, validPlay } from './cards';
import type { Action, Arrival, CardId, Color, GameEvent, GameState, Move, PieceType, PrivateState, PublicState, Result, Square, Trap, Trigger } from './types';

export class IllegalAction extends Error {}

export const HAND_LIMIT = 3;
export const DRAFT_EVERY = 5;
const QUIET_LIMIT = 150;

const clonePublic = (p: PublicState): PublicState => ({
  ...p,
  board: p.board.slice(),
  effects: p.effects.slice(),
  captured: { w: p.captured.w.slice(), b: p.captured.b.slice() },
  handCount: { ...p.handCount },
  armed: { w: p.armed.w.slice(), b: p.armed.b.slice() },
  turnsTaken: { ...p.turnsTaken },
});

const clonePrivate = (p: PrivateState): PrivateState => ({
  hand: p.hand.slice(),
  traps: p.traps.slice(),
  offer: p.offer?.slice() ?? null,
});

const clone = (s: GameState): GameState => ({
  pub: clonePublic(s.pub),
  priv: {
    ...(s.priv.w && { w: clonePrivate(s.priv.w) }),
    ...(s.priv.b && { b: clonePrivate(s.priv.b) }),
  },
});

/** What `side` is allowed to see. */
export const redact = (state: GameState, side: Color): GameState => ({
  pub: state.pub,
  priv: state.priv[side] ? { [side]: state.priv[side] } : {},
});

export const toMove = (pub: PublicState): Color => colorAt(pub.ply);

/** Is the king about to be lost: attacked, or standing under a falling meteor? */
export function inDanger(pub: PublicState, color: Color): boolean {
  const king = kingSquare(pub.board, color);
  if (king < 0) return false;
  for (const e of pub.effects) if (e.kind === 'meteor' && e.until >= pub.ply && e.squares.includes(king)) return true;
  return isAttacked(pub, king, other(color));
}

export function isSafeMove(pub: PublicState, color: Color, move: Move): boolean {
  if (pub.board[move.to]?.type === 'k') return true;
  return !inDanger({ ...pub, board: moveOnBoard(pub.board, move).board }, color);
}

const candidateMoves = (pub: PublicState, color: Color): Move[] => {
  const moves = pseudoMoves(pub, color);
  return pub.cardPlayed ? moves.filter((m) => pub.board[m.to]?.type !== 'k') : moves;
};

/** Could some card in hand open up a safe move? Only the hand's owner can answer. */
export function canRescue(state: GameState): boolean {
  const { pub } = state;
  const color = toMove(pub);
  const own = state.priv[color];
  if (!own || pub.cardPlayed || pub.phase !== 'play') return false;
  for (const id of new Set(own.hand)) {
    const card = CARDS[id];
    if (card.trap) continue;
    for (const play of cardPlays(card, { pub, color, own })) {
      const next = clonePublic(pub);
      next.cardPlayed = true;
      card.play!({ pub: next, color, own, choice: play.choice }, play.targets);
      if (kingSquare(next.board, color) < 0) continue;
      if (candidateMoves(next, color).some((m) => isSafeMove(next, color, m))) return true;
    }
  }
  return false;
}

const moveCache = new WeakMap<PublicState, { own: PrivateState | undefined; moves: Move[] }>();

/**
 * Moves the player on turn may make. The king is protected: while any safe move or saving
 * card exists, only safe moves count. A king that is attacked and cannot be saved loses
 * that protection.
 */
export function legalMoves(state: GameState): Move[] {
  const own = state.priv[toMove(state.pub)];
  const hit = moveCache.get(state.pub);
  if (hit && hit.own === own) return hit.moves;
  const moves = computeMoves(state);
  moveCache.set(state.pub, { own, moves });
  return moves;
}

/** Uncached: used while a state is still being changed. */
function computeMoves(state: GameState): Move[] {
  const { pub } = state;
  if (pub.phase !== 'play') return [];
  const color = toMove(pub);
  const all = candidateMoves(pub, color);
  let moves = all.filter((m) => isSafeMove(pub, color, m));
  if (moves.length === 0 && inDanger(pub, color) && !canRescue(state)) moves = all;
  return moves;
}

/** True when the player on turn has nothing left to do: the game is drawn. */
export const isStuck = (state: GameState): boolean =>
  state.pub.phase === 'play' && legalMoves(state).length === 0 && !canRescue(state);

/** Which of `color`'s face-down cards go off for these landings. */
export function computeTriggers(pub: PublicState, color: Color, traps: Trap[], arrivals: Arrival[]): Trigger[] {
  const out: Trigger[] = [];
  const used = new Set<number>();
  const dead = new Set<number>();
  arrivals.forEach((a, arrival) => {
    const matches = (t: Trap) =>
      !used.has(t.id) &&
      (t.card === 'boobytrap'
        ? a.captured?.color === color && a.captured.id === t.pieceId
        : a.color !== color && a.to === t.square);
    // A booby trap goes first: a piece it destroys never reaches the square trap.
    for (const t of [...traps].sort((x, y) => Number(y.card === 'boobytrap') - Number(x.card === 'boobytrap'))) {
      if (!matches(t) || dead.has(a.pieceId) || pub.board[a.to]?.id !== a.pieceId) continue;
      used.add(t.id);
      if (t.card === 'boobytrap' || t.card === 'landmine') dead.add(a.pieceId);
      out.push({ trapId: t.id, card: t.card, square: t.square, pieceId: t.pieceId, arrival });
    }
  });
  return out;
}

function finish(pub: PublicState, events: GameEvent[], result: Result) {
  pub.phase = 'over';
  pub.result = result;
  pub.pending = null;
  pub.draftFor = null;
  events.push({ type: 'end', result });
}

function checkKings(pub: PublicState, events: GameEvent[]): boolean {
  const white = kingSquare(pub.board, 'w') >= 0;
  const black = kingSquare(pub.board, 'b') >= 0;
  if (white && black) return false;
  if (!white && !black) finish(pub, events, { winner: null, reason: 'both-kings' });
  else finish(pub, events, { winner: white ? 'w' : 'b', reason: 'king' });
  return true;
}

function destroy(pub: PublicState, square: Square, events: GameEvent[]) {
  if (!removePiece(pub, square)) return;
  pub.quietPlies = -1;
  events.push({ type: 'destroy', square });
}

/** After pieces land: wait for face-down cards if any could react, otherwise carry on. */
function settle(state: GameState, arrivals: Arrival[], resume: 'card' | 'move', events: GameEvent[]) {
  const { pub } = state;
  if (checkKings(pub, events)) return;
  const waiting = (['w', 'b'] as const).filter(
    (c) => pub.armed[c].length > 0 && arrivals.some((a) => a.color !== c || a.captured?.color === c),
  );
  if (waiting.length > 0) {
    pub.phase = 'respond';
    pub.pending = { arrivals, waiting, queued: [], resume };
    return;
  }
  pub.pending = null;
  pub.phase = 'play';
  if (resume === 'move') {
    pub.movesLeft--;
    if (pub.movesLeft <= 0 || computeMoves(state).length === 0) endTurn(state, events);
  }
}

function endTurn(state: GameState, events: GameEvent[]) {
  const { pub } = state;
  const mover = toMove(pub);
  for (const e of pub.effects) {
    if (e.kind === 'meteor' && e.until <= pub.ply) for (const s of e.squares) destroy(pub, s, events);
  }
  if (checkKings(pub, events)) return;
  pub.turnsTaken[mover]++;
  pub.quietPlies++;
  pub.ply++;
  pub.effects = pub.effects.filter((e) => e.until >= pub.ply);
  pub.cardPlayed = false;
  pub.movesLeft = 1;
  pub.pending = null;
  if (pub.quietPlies >= QUIET_LIMIT) return finish(pub, events, { winner: null, reason: 'no-progress' });
  if (pub.turnsTaken[mover] % DRAFT_EVERY === 0) {
    pub.phase = 'draft';
    pub.draftFor = mover;
  } else {
    pub.phase = 'play';
  }
  if (inDanger(pub, other(mover))) events.push({ type: 'check', color: other(mover) });
}

function takeFromHand(state: GameState, color: Color, card: CardId | undefined) {
  const { pub } = state;
  if (pub.handCount[color] <= 0) throw new IllegalAction('No cards in hand');
  pub.handCount[color]--;
  const own = state.priv[color];
  if (!own || !card) return;
  const index = own.hand.indexOf(card);
  if (index < 0) throw new IllegalAction('That card is not in your hand');
  own.hand.splice(index, 1);
}

function doMove(state: GameState, action: Extract<Action, { type: 'move' }>, events: GameEvent[]) {
  const { pub } = state;
  const move = computeMoves(state).find(
    (m) => m.from === action.from && m.to === action.to && (!m.promo || m.promo === (action.promo ?? 'q')),
  );
  if (!move) throw new IllegalAction('Illegal move');
  const piece = pub.board[move.from]!;
  const { board, captured, capturedAt } = moveOnBoard(pub.board, move);
  pub.board = board;
  events.push({ type: 'move', from: move.from, to: move.to });
  const arrival: Arrival = { pieceId: piece.id, color: piece.color, from: move.from, to: move.to };
  if (captured) {
    if (captured.type !== 'k') pub.captured[captured.color].push(captured.promoted ? 'p' : captured.type);
    arrival.captured = { id: captured.id, color: captured.color };
    events.push({ type: 'capture', square: capturedAt });
  }
  const arrivals = [arrival];
  if (move.castle) {
    const to = move.castle === 'k' ? move.from + 1 : move.from - 1;
    const from = move.castle === 'k' ? move.from + 3 : move.from - 4;
    arrivals.push({ pieceId: board[to]!.id, color: piece.color, from, to });
    events.push({ type: 'move', from, to });
  }
  if (piece.type === 'p' && Math.abs(move.to - move.from) === 16) {
    pub.enPassant = { target: (move.from + move.to) / 2, pawnId: piece.id, ply: pub.ply };
  }
  if (captured || piece.type === 'p') pub.quietPlies = -1;
  pub.lastMove = { from: move.from, to: move.to };
  settle(state, arrivals, 'move', events);
}

function doCard(state: GameState, action: Extract<Action, { type: 'card' }>, events: GameEvent[]) {
  const { pub } = state;
  const color = toMove(pub);
  const card = CARDS[action.card];
  if (pub.phase !== 'play' || pub.cardPlayed || !card || card.trap) throw new IllegalAction('Cannot play that now');
  const ctx = { pub, color, own: state.priv[color], choice: action.choice };
  if (!validPlay(card, ctx, action)) throw new IllegalAction('Bad target');
  takeFromHand(state, color, action.card);
  pub.cardPlayed = true;
  pub.quietPlies = -1;
  events.push({ type: 'card', card: action.card, color, squares: action.targets });
  const arrivals = card.play!(ctx, action.targets);
  for (const a of arrivals) events.push({ type: 'move', from: a.from, to: a.to });
  settle(state, arrivals, 'card', events);
}

function doTrap(state: GameState, action: Extract<Action, { type: 'trap' }>, events: GameEvent[]) {
  const { pub } = state;
  const color = toMove(pub);
  if (pub.phase !== 'play' || pub.cardPlayed) throw new IllegalAction('Cannot play that now');
  if (action.trapId !== pub.nextId) throw new IllegalAction('Bad trap id');
  const own = state.priv[color];
  if (action.secret) {
    const { card, square, pieceId } = action.secret;
    const target = pieceId !== undefined ? findPiece(pub.board, pieceId) : square!;
    if (!CARDS[card]?.trap || !validPlay(CARDS[card], { pub, color, own }, { targets: [target] }))
      throw new IllegalAction('Bad trap');
    own?.traps.push({ id: action.trapId, card, square, pieceId });
  }
  takeFromHand(state, color, action.secret?.card);
  pub.nextId++;
  pub.armed[color].push(action.trapId);
  pub.cardPlayed = true;
  pub.quietPlies = -1;
  events.push({ type: 'facedown', color });
}

/** Where a piece that slips on a banana ends up, if anywhere. */
function slipTarget(pub: PublicState, a: Arrival): Square | null {
  const df = fileOf(a.to) - fileOf(a.from);
  const dr = rankOf(a.to) - rankOf(a.from);
  const long = Math.max(Math.abs(df), Math.abs(dr));
  if (long === 0) return null;
  const f = fileOf(a.to) + (Math.abs(df) * 2 > long ? Math.sign(df) : 0);
  const r = rankOf(a.to) + (Math.abs(dr) * 2 > long ? Math.sign(dr) : 0);
  if (!onBoard(f, r)) return null;
  const to = sq(f, r);
  const piece = pub.board[a.to]!;
  if (pub.board[to] || barricaded(pub, to, pub.ply) || (piece.type === 'p' && isEdgeRank(to))) return null;
  return to;
}

function fire(pub: PublicState, trigger: Trigger, a: Arrival, events: GameEvent[]): Arrival | null {
  events.push({ type: 'trap', card: trigger.card, square: a.to });
  const piece = pub.board[a.to];
  if (!piece || piece.id !== a.pieceId) return null;
  if (trigger.card === 'landmine' || trigger.card === 'boobytrap') {
    destroy(pub, a.to, events);
  } else if (trigger.card === 'tripwire') {
    const nextTurn = pub.ply + (toMove(pub) === piece.color ? 2 : 1);
    if (!hasEffect(pub, 'frozen', piece.id, nextTurn)) pub.effects.push({ kind: 'frozen', pieceId: piece.id, until: nextTurn });
  } else if (trigger.card === 'banana') {
    const to = slipTarget(pub, a);
    if (to === null) return null;
    pub.board[to] = piece;
    pub.board[a.to] = null;
    events.push({ type: 'move', from: a.to, to });
    return { pieceId: piece.id, color: piece.color, from: a.to, to };
  }
  return null;
}

function doRespond(state: GameState, action: Extract<Action, { type: 'respond' }>, events: GameEvent[]) {
  const { pub } = state;
  const { color } = action;
  const pending = pub.pending;
  if (pub.phase !== 'respond' || !pending || pending.waiting[0] !== color) throw new IllegalAction('Not your reaction');
  const own = state.priv[color];
  const queued = pending.queued.slice();
  for (const t of action.triggers) {
    const a = pending.arrivals[t.arrival];
    if (!a || !pub.armed[color].includes(t.trapId) || !CARDS[t.card]?.trap) throw new IllegalAction('Unknown trap');
    const fits =
      t.card === 'boobytrap'
        ? a.captured?.color === color && a.captured.id === t.pieceId
        : a.color !== color && a.to === t.square;
    if (!fits) throw new IllegalAction('Trap does not match');
    if (own) {
      const mine = own.traps.find((x) => x.id === t.trapId);
      if (!mine || mine.card !== t.card || mine.square !== t.square || mine.pieceId !== t.pieceId)
        throw new IllegalAction('Trap does not match');
      own.traps = own.traps.filter((x) => x.id !== t.trapId);
    }
    pub.armed[color] = pub.armed[color].filter((id) => id !== t.trapId);
    const slid = fire(pub, t, a, events);
    if (slid) queued.push(slid);
  }
  if (checkKings(pub, events)) return;
  const waiting = pending.waiting.slice(1);
  if (waiting.length > 0) {
    pub.pending = { ...pending, waiting, queued };
  } else if (queued.length > 0) {
    settle(state, queued, pending.resume, events);
  } else {
    // Nothing left to react to.
    pub.pending = null;
    pub.phase = 'play';
    if (pending.resume === 'move') {
      pub.movesLeft--;
      if (pub.movesLeft <= 0 || computeMoves(state).length === 0) endTurn(state, events);
    }
  }
}

function doDraft(state: GameState, action: Extract<Action, { type: 'draft' }>) {
  const { pub } = state;
  const { color, keep, replace } = action;
  if (pub.phase !== 'draft' || pub.draftFor !== color) throw new IllegalAction('Not drafting');
  const own = state.priv[color];
  if (keep !== null) {
    if (![0, 1, 2].includes(keep)) throw new IllegalAction('Bad pick');
    const full = pub.handCount[color] >= HAND_LIMIT;
    if (full && !(replace !== undefined && replace >= 0 && replace < HAND_LIMIT))
      throw new IllegalAction('Hand is full');
    if (own) {
      if (!own.offer) throw new IllegalAction('No cards offered');
      const card = own.offer[keep];
      if (full) own.hand[replace!] = card;
      else own.hand.push(card);
    }
    if (!full) pub.handCount[color]++;
  }
  if (own) own.offer = null;
  pub.phase = 'play';
  pub.draftFor = null;
}

export function apply(previous: GameState, action: Action): { state: GameState; events: GameEvent[] } {
  if (previous.pub.phase === 'over') throw new IllegalAction('The game is over');
  const state = clone(previous);
  const events: GameEvent[] = [];
  switch (action.type) {
    case 'move':
      doMove(state, action, events);
      break;
    case 'card':
      doCard(state, action, events);
      break;
    case 'trap':
      doTrap(state, action, events);
      break;
    case 'respond':
      doRespond(state, action, events);
      break;
    case 'draft':
      doDraft(state, action);
      break;
    case 'nomove':
      if (!isStuck(previous)) throw new IllegalAction('There is still something to do');
      finish(state.pub, events, { winner: null, reason: 'no-move' });
      break;
    case 'resign':
      finish(state.pub, events, { winner: other(action.color), reason: 'resign' });
      break;
    case 'claim':
      finish(state.pub, events, { winner: action.color, reason: 'abandoned' });
      break;
    case 'agreeDraw':
      finish(state.pub, events, { winner: null, reason: 'agreed' });
      break;
    default:
      throw new IllegalAction('Unknown action');
  }
  return { state, events };
}

/** Turns "play this card on these squares" into the action to apply. */
export function cardAction(state: GameState, card: CardId, targets: Square[], choice?: PieceType): Action {
  if (!CARDS[card].trap) return { type: 'card', card, targets, choice };
  return { type: 'trap', trapId: state.pub.nextId, secret: trapSecret(state.pub, card, targets) };
}
