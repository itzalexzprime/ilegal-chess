/**
 * Every card is one entry in CARDS: its text, how many squares it needs, which squares are
 * allowed, and what it does. The UI, the bots and the validator all read the same entry,
 * so adding a card means adding an entry (plus an icon in ui/CardIcon).
 */
import { KING_STEPS, KNIGHT_STEPS, barricaded, fileOf, forward, hasEffect, isEdgeRank, other, pseudoMoves, rankOf, sq } from './board';
import type { Arrival, CardId, Color, Piece, PieceType, PrivateState, PublicState, Square, Trap } from './types';

export type Rarity = 'common' | 'rare' | 'legendary';

export interface CardContext {
  pub: PublicState;
  color: Color;
  /** The player's own hidden state, when we know it. */
  own?: PrivateState;
  choice?: PieceType;
}

export interface CardDef {
  id: CardId;
  name: string;
  rarity: Rarity;
  /** Trap cards are placed face down. */
  trap?: boolean;
  text: string;
  /** One instruction per square the player has to pick. */
  prompts: string[];
  /** Squares allowed for the next pick, given what has been picked so far. */
  options?(ctx: CardContext, picked: Square[]): Square[];
  /** Non-square decisions, such as which piece to bring back. */
  choices?(ctx: CardContext): PieceType[];
  /** Cards with no squares can still be unplayable. */
  usable?(ctx: CardContext): boolean;
  /** Changes `ctx.pub` (already a private copy) and reports pieces that landed somewhere. */
  play?(ctx: CardContext, targets: Square[]): Arrival[];
}

const ALL_SQUARES: Square[] = Array.from({ length: 64 }, (_, i) => i);

const piecesWhere = (pub: PublicState, test: (p: Piece, s: Square) => boolean): Square[] =>
  ALL_SQUARES.filter((s) => pub.board[s] !== null && test(pub.board[s]!, s));

const isFree = (pub: PublicState, s: Square) => pub.board[s] === null && !barricaded(pub, s, pub.ply);
const isFrozen = (pub: PublicState, p: Piece) => hasEffect(pub, 'frozen', p.id, pub.ply);
/** Cards never put a pawn on the first or last rank. */
const mayStand = (p: Piece, s: Square) => p.type !== 'p' || !isEdgeRank(s);

function relocate(pub: PublicState, from: Square, to: Square): Arrival {
  const piece = pub.board[from]!;
  pub.board[to] = { ...piece, moved: true };
  pub.board[from] = null;
  return { pieceId: piece.id, color: piece.color, from, to };
}

export function removePiece(pub: PublicState, s: Square): Piece | null {
  const piece = pub.board[s];
  if (!piece) return null;
  pub.board[s] = null;
  if (piece.type !== 'k') pub.captured[piece.color] = [...pub.captured[piece.color], piece.promoted ? 'p' : piece.type];
  return piece;
}

/** Where a shoved piece ends up: one step back toward its own side. */
const shoveTarget = (p: Piece, s: Square): Square | null => {
  const rank = rankOf(s) - forward(p.color);
  return rank >= 0 && rank <= 7 ? sq(fileOf(s), rank) : null;
};

const trapSquares = ({ pub, own }: CardContext): Square[] =>
  ALL_SQUARES.filter(
    (s) => rankOf(s) >= 2 && rankOf(s) <= 5 && isFree(pub, s) && !own?.traps.some((t) => t.square === s),
  );

const stampedeMoves = (pub: PublicState): [Square, Square][] => {
  const wanted: [Square, Square][] = [];
  for (const from of piecesWhere(pub, (p) => p.type === 'p' && !isFrozen(pub, p))) {
    const to = from + 8 * forward(pub.board[from]!.color);
    if (!isEdgeRank(to) && isFree(pub, to)) wanted.push([from, to]);
  }
  // Two pawns charging into the same square both pull up short.
  return wanted.filter(([, to]) => wanted.filter(([, t]) => t === to).length === 1);
};

const mindControlMoves = (pub: PublicState, from: Square): Square[] =>
  pseudoMoves(pub, pub.board[from]!.color, from)
    .filter((m) => !m.castle && !m.enPassant && !m.promo && pub.board[m.to]?.type !== 'k')
    .map((m) => m.to);

export const meteorArea = (anchor: Square): Square[] => {
  const f = Math.min(fileOf(anchor), 6);
  const r = Math.min(rankOf(anchor), 6);
  return [sq(f, r), sq(f + 1, r), sq(f, r + 1), sq(f + 1, r + 1)];
};

const defs: CardDef[] = [
  {
    id: 'shield',
    name: 'Shield',
    rarity: 'common',
    text: "One of your pieces can't be captured during your opponent's next turn.",
    prompts: ['Pick your piece to protect'],
    options: ({ pub, color }) => piecesWhere(pub, (p) => p.color === color),
    play({ pub }, [s]) {
      pub.effects.push({ kind: 'shield', pieceId: pub.board[s]!.id, until: pub.ply + 1 });
      return [];
    },
  },
  {
    id: 'sidestep',
    name: 'Sidestep',
    rarity: 'common',
    text: 'Move one of your pieces one square in any direction, onto an empty square.',
    prompts: ['Pick your piece', 'Pick an empty square next to it'],
    options({ pub, color }, picked) {
      const steps = (from: Square) => KING_STEPS[from].filter((to) => isFree(pub, to) && mayStand(pub.board[from]!, to));
      if (picked.length === 0)
        return piecesWhere(pub, (p, s) => p.color === color && !isFrozen(pub, p) && steps(s).length > 0);
      return steps(picked[0]);
    },
    play: ({ pub }, [from, to]) => [relocate(pub, from, to)],
  },
  {
    id: 'freeze',
    name: 'Freeze',
    rarity: 'common',
    text: "An enemy piece can't move or capture on their next turn. Kings can't be frozen.",
    prompts: ['Pick an enemy piece'],
    options: ({ pub, color }) => piecesWhere(pub, (p) => p.color !== color && p.type !== 'k' && !isFrozen(pub, p)),
    play({ pub }, [s]) {
      pub.effects.push({ kind: 'frozen', pieceId: pub.board[s]!.id, until: pub.ply + 1 });
      return [];
    },
  },
  {
    id: 'shove',
    name: 'Shove',
    rarity: 'common',
    text: "Push an enemy piece one square back toward its own side. Kings don't budge.",
    prompts: ['Pick an enemy piece to push'],
    options: ({ pub, color }) =>
      piecesWhere(pub, (p, s) => {
        const to = shoveTarget(p, s);
        return p.color !== color && p.type !== 'k' && to !== null && isFree(pub, to) && mayStand(p, to);
      }),
    play: ({ pub }, [s]) => [relocate(pub, s, shoveTarget(pub.board[s]!, s)!)],
  },
  {
    id: 'banana',
    name: 'Banana Peel',
    rarity: 'common',
    trap: true,
    text: 'Face down. The enemy piece that lands here slips one more square.',
    prompts: ['Pick an empty square on ranks 3 to 6'],
    options: trapSquares,
  },
  {
    id: 'tripwire',
    name: 'Tripwire',
    rarity: 'common',
    trap: true,
    text: 'Face down. The enemy piece that lands here is stuck for its next turn.',
    prompts: ['Pick an empty square on ranks 3 to 6'],
    options: trapSquares,
  },
  {
    id: 'teleport',
    name: 'Teleport',
    rarity: 'rare',
    text: 'Move one of your pieces, not the king, to any empty square.',
    prompts: ['Pick your piece', 'Pick where it goes'],
    options({ pub, color }, picked) {
      if (picked.length === 0) return piecesWhere(pub, (p) => p.color === color && p.type !== 'k' && !isFrozen(pub, p));
      return ALL_SQUARES.filter((s) => isFree(pub, s) && mayStand(pub.board[picked[0]]!, s));
    },
    play: ({ pub }, [from, to]) => [relocate(pub, from, to)],
  },
  {
    id: 'doublemove',
    name: 'Double Move',
    rarity: 'rare',
    text: 'Make two moves this turn. Neither can capture a king.',
    prompts: [],
    play({ pub }) {
      pub.movesLeft = 2;
      return [];
    },
  },
  {
    id: 'landmine',
    name: 'Landmine',
    rarity: 'rare',
    trap: true,
    text: 'Face down. The enemy piece that lands here is destroyed.',
    prompts: ['Pick an empty square on ranks 3 to 6'],
    options: trapSquares,
  },
  {
    id: 'swap',
    name: 'Swap',
    rarity: 'rare',
    text: 'Two of your pieces trade places.',
    prompts: ['Pick your first piece', 'Pick the piece to trade with'],
    options({ pub, color }, picked) {
      const mine = piecesWhere(pub, (p) => p.color === color && !isFrozen(pub, p));
      const canTrade = (a: Square, b: Square) =>
        a !== b && mayStand(pub.board[a]!, b) && mayStand(pub.board[b]!, a) && pub.board[a]!.type !== pub.board[b]!.type;
      if (picked.length === 0) return mine.filter((a) => mine.some((b) => canTrade(a, b)));
      return mine.filter((b) => canTrade(picked[0], b));
    },
    play({ pub }, [a, b]) {
      const first = pub.board[a]!;
      const second = pub.board[b]!;
      pub.board[a] = { ...second, moved: true };
      pub.board[b] = { ...first, moved: true };
      return [
        { pieceId: first.id, color: first.color, from: a, to: b },
        { pieceId: second.id, color: second.color, from: b, to: a },
      ];
    },
  },
  {
    id: 'barricade',
    name: 'Barricade',
    rarity: 'rare',
    text: 'Block an empty square for your next three turns. Knights can still jump over it.',
    prompts: ['Pick an empty square'],
    options: ({ pub }) => ALL_SQUARES.filter((s) => isFree(pub, s)),
    play({ pub }, [s]) {
      pub.effects.push({ kind: 'barricade', square: s, until: pub.ply + 6 });
      return [];
    },
  },
  {
    id: 'horse',
    name: 'Horse Costume',
    rarity: 'rare',
    text: 'One of your pieces may also move like a knight this turn.',
    prompts: ['Pick the piece to dress up'],
    options: ({ pub, color }) =>
      piecesWhere(
        pub,
        (p, s) =>
          p.color === color &&
          p.type !== 'n' &&
          p.type !== 'k' &&
          !isFrozen(pub, p) &&
          KNIGHT_STEPS[s].some((to) => !barricaded(pub, to, pub.ply) && pub.board[to]?.color !== color && mayStand(p, to)),
      ),
    play({ pub }, [s]) {
      pub.effects.push({ kind: 'horse', pieceId: pub.board[s]!.id, until: pub.ply });
      return [];
    },
  },
  {
    id: 'stampede',
    name: 'Stampede',
    rarity: 'rare',
    text: 'Every pawn on the board, yours and theirs, charges one square forward if it can.',
    prompts: [],
    usable: ({ pub }) => stampedeMoves(pub).length > 0,
    play: ({ pub }) => stampedeMoves(pub).map(([from, to]) => relocate(pub, from, to)),
  },
  {
    id: 'boobytrap',
    name: 'Booby Trap',
    rarity: 'rare',
    trap: true,
    text: 'Face down on your own piece. Whatever captures it is destroyed too.',
    prompts: ['Pick your piece to rig'],
    options: ({ pub, color, own }) =>
      piecesWhere(pub, (p) => p.color === color && p.type !== 'k' && !own?.traps.some((t) => t.pieceId === p.id)),
  },
  {
    id: 'meteor',
    name: 'Meteor',
    rarity: 'legendary',
    text: "Mark a 2×2 area. After your opponent's next turn, everything in it is destroyed, yours too.",
    prompts: ['Pick where it lands'],
    options: () => ALL_SQUARES.filter((s) => fileOf(s) < 7 && rankOf(s) < 7),
    play({ pub }, [anchor]) {
      pub.effects.push({ kind: 'meteor', squares: meteorArea(anchor), until: pub.ply + 1 });
      return [];
    },
  },
  {
    id: 'revive',
    name: 'Revive',
    rarity: 'legendary',
    text: 'Bring a captured piece back to an empty square on your back two ranks.',
    prompts: ['Pick an empty square for it'],
    choices: ({ pub, color }) => [...new Set(pub.captured[color])],
    options({ pub, color, choice }) {
      const ranks = color === 'w' ? [0, 1] : [7, 6];
      const allowed = choice === 'p' ? [ranks[1]] : ranks;
      return choice ? ALL_SQUARES.filter((s) => allowed.includes(rankOf(s)) && isFree(pub, s)) : [];
    },
    play({ pub, color, choice }, [s]) {
      const list = pub.captured[color].slice();
      list.splice(list.indexOf(choice!), 1);
      pub.captured[color] = list;
      pub.board[s] = { id: pub.nextId++, type: choice!, color, moved: true };
      return [{ pieceId: pub.board[s]!.id, color, from: s, to: s }];
    },
  },
  {
    id: 'mindcontrol',
    name: 'Mind Control',
    rarity: 'legendary',
    text: "Move one of your opponent's pieces once, by its own rules. Not the king.",
    prompts: ['Pick an enemy piece', 'Move it'],
    options({ pub, color }, picked) {
      if (picked.length === 0)
        return piecesWhere(
          pub,
          (p, s) => p.color === other(color) && p.type !== 'k' && mindControlMoves(pub, s).length > 0,
        );
      return mindControlMoves(pub, picked[0]);
    },
    play({ pub }, [from, to]) {
      const victim = removePiece(pub, to);
      const arrival = relocate(pub, from, to);
      return [victim ? { ...arrival, captured: { id: victim.id, color: victim.color } } : arrival];
    },
  },
  {
    id: 'promotion',
    name: 'Field Promotion',
    rarity: 'legendary',
    text: 'Turn one of your pawns into a knight or a bishop where it stands.',
    prompts: ['Pick your pawn'],
    choices: () => ['n', 'b'],
    options: ({ pub, color }) => piecesWhere(pub, (p) => p.color === color && p.type === 'p'),
    play({ pub, choice }, [s]) {
      pub.board[s] = { ...pub.board[s]!, type: choice!, promoted: true };
      return [];
    },
  },
];

export const CARDS = Object.fromEntries(defs.map((d) => [d.id, d])) as Record<CardId, CardDef>;
export const CARD_IDS = defs.map((d) => d.id);

export interface CardPlay {
  targets: Square[];
  choice?: PieceType;
}

/** Is this exact selection allowed? */
export function validPlay(card: CardDef, ctx: CardContext, play: CardPlay): boolean {
  const withChoice = { ...ctx, choice: play.choice };
  if (card.choices && (!play.choice || !card.choices(ctx).includes(play.choice))) return false;
  if (card.usable && !card.usable(withChoice)) return false;
  if (play.targets.length !== card.prompts.length) return false;
  return play.targets.every((s, i) => card.options!(withChoice, play.targets.slice(0, i)).includes(s));
}

/** Every way the card could be played right now. */
export function* cardPlays(card: CardDef, ctx: CardContext): Generator<CardPlay> {
  for (const choice of card.choices ? card.choices(ctx) : [undefined]) {
    const withChoice = { ...ctx, choice };
    if (card.usable && !card.usable(withChoice)) continue;
    if (card.prompts.length === 0) {
      yield { targets: [], choice };
      continue;
    }
    for (const first of card.options!(withChoice, [])) {
      if (card.prompts.length === 1) yield { targets: [first], choice };
      else for (const second of card.options!(withChoice, [first])) yield { targets: [first, second], choice };
    }
  }
}

export const isPlayable = (card: CardDef, ctx: CardContext) => !cardPlays(card, ctx).next().done;

/** Where a face-down card sits, from the squares picked for it. */
export function trapSecret(pub: PublicState, card: CardId, targets: Square[]): Omit<Trap, 'id'> {
  return card === 'boobytrap' ? { card, pieceId: pub.board[targets[0]]!.id } : { card, square: targets[0] };
}
