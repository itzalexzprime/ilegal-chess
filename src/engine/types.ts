export type Color = 'w' | 'b';
export type PieceType = 'p' | 'n' | 'b' | 'r' | 'q' | 'k';
/** 0..63, a1 = 0, h1 = 7, a8 = 56. */
export type Square = number;

export interface Piece {
  id: number;
  type: PieceType;
  color: Color;
  moved: boolean;
  /** A promoted piece goes back to being a pawn when it leaves the board. */
  promoted?: boolean;
}

export type Board = (Piece | null)[];

export interface Move {
  from: Square;
  to: Square;
  promo?: PieceType;
  castle?: 'k' | 'q';
  enPassant?: boolean;
}

/** Effects stay active while state.ply <= until. */
export type Effect =
  | { kind: 'shield'; pieceId: number; until: number }
  | { kind: 'frozen'; pieceId: number; until: number }
  | { kind: 'horse'; pieceId: number; until: number }
  | { kind: 'barricade'; square: Square; until: number }
  /** Strikes at the end of ply `until`. */
  | { kind: 'meteor'; squares: Square[]; until: number };

export type CardId =
  | 'shield' | 'sidestep' | 'freeze' | 'shove' | 'banana' | 'tripwire'
  | 'teleport' | 'doublemove' | 'landmine' | 'swap' | 'barricade' | 'horse' | 'stampede' | 'boobytrap'
  | 'meteor' | 'revive' | 'mindcontrol' | 'promotion';

/** A face-down card. Only its owner knows `card` and where it sits. */
export interface Trap {
  id: number;
  card: CardId;
  square?: Square;
  pieceId?: number;
}

/** A piece that just landed somewhere; face-down cards may react to it. */
export interface Arrival {
  pieceId: number;
  color: Color;
  from: Square;
  to: Square;
  captured?: { id: number; color: Color };
}

export interface Trigger {
  trapId: number;
  card: CardId;
  square?: Square;
  pieceId?: number;
  arrival: number;
}

export type EndReason = 'king' | 'both-kings' | 'no-move' | 'resign' | 'agreed' | 'no-progress' | 'abandoned';

export interface Result {
  winner: Color | null;
  reason: EndReason;
}

export type Phase = 'play' | 'respond' | 'draft' | 'over';

export interface PublicState {
  board: Board;
  /** Completed turns. White moves on even plies. */
  ply: number;
  phase: Phase;
  effects: Effect[];
  captured: Record<Color, PieceType[]>;
  handCount: Record<Color, number>;
  /** Ids of armed face-down cards. */
  armed: Record<Color, number[]>;
  turnsTaken: Record<Color, number>;
  cardPlayed: boolean;
  movesLeft: number;
  enPassant: { target: Square; pawnId: number; ply: number } | null;
  /** `queued` holds landings caused by traps, still to be reacted to. */
  pending: { arrivals: Arrival[]; waiting: Color[]; queued: Arrival[]; resume: 'card' | 'move' } | null;
  draftFor: Color | null;
  quietPlies: number;
  nextId: number;
  lastMove: { from: Square; to: Square } | null;
  result: Result | null;
}

export interface PrivateState {
  hand: CardId[];
  traps: Trap[];
  offer: CardId[] | null;
}

export interface GameState {
  pub: PublicState;
  /** Holds only what the holder of this state is allowed to know. */
  priv: Partial<Record<Color, PrivateState>>;
}

export type Action =
  | { type: 'move'; from: Square; to: Square; promo?: PieceType }
  | { type: 'card'; card: CardId; targets: Square[]; choice?: PieceType }
  /** Place a face-down card. `secret` is present only for its owner. */
  | { type: 'trap'; trapId: number; secret?: { card: CardId; square?: Square; pieceId?: number } }
  | { type: 'respond'; color: Color; triggers: Trigger[] }
  /** keep: index into the offer, or null to skip. replace: hand index to throw away when full. */
  | { type: 'draft'; color: Color; keep: number | null; replace?: number }
  | { type: 'nomove' }
  | { type: 'resign'; color: Color }
  /** The opponent stayed disconnected too long. */
  | { type: 'claim'; color: Color }
  | { type: 'agreeDraw' };

export type GameEvent =
  | { type: 'move'; from: Square; to: Square }
  | { type: 'capture'; square: Square }
  | { type: 'destroy'; square: Square }
  | { type: 'card'; card: CardId; color: Color; squares: Square[] }
  | { type: 'facedown'; color: Color }
  | { type: 'trap'; card: CardId; square: Square }
  | { type: 'check'; color: Color }
  | { type: 'end'; result: Result };
