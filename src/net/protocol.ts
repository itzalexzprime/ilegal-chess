/**
 * What travels between two players, and how each side checks it. Pure apart from hashing.
 *
 * Hidden things are sealed: a hash is published when the choice is made, and the choice is
 * revealed later, so it cannot be changed after the fact. Card drafts come from the
 * drafter's secret mixed with the opponent's nonce, so neither side controls them.
 */
import { HAND_LIMIT, apply, computeTriggers, newGame, rollOffer, toMove } from '../engine';
import type { Action, Color, GameEvent, GameState, Trap } from '../engine';

export interface Pick {
  keep: number | null;
  replace?: number;
}

/** One player's secrets. Stored where only that player can read them. */
export interface Records {
  secret: string;
  /** Keyed by draft number: 1 after the 5th move, 2 after the 10th, and so on. */
  picks: Record<number, Pick>;
  traps: Record<number, Omit<Trap, 'id'>>;
}

export type Message =
  | { kind: 'action'; action: Action; seal?: string; salts?: Record<number, string> }
  | { kind: 'offerDraw' }
  | { kind: 'declineDraw' };

export interface Match {
  state: GameState;
  /** Sealed picks and traps, as published. */
  seals: Record<string, string>;
  drawOffer: Color | null;
}

export interface Keys {
  /** Secrets this device is allowed to know. */
  records: Partial<Record<Color, Records>>;
  nonces: Record<Color, string>;
}

export class BadMessage extends Error {}

export async function sha256(text: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export const randomHex = (bytes: number) =>
  [...crypto.getRandomValues(new Uint8Array(bytes))].map((b) => b.toString(16).padStart(2, '0')).join('');

export const newRecords = (): Records => ({ secret: randomHex(32), picks: {}, traps: {} });

export const startMatch = (): Match => {
  const { pub } = newGame();
  return { state: { pub, priv: {} }, seals: {}, drawOffer: null };
};

/** Gives this device the private side(s) it holds secrets for. */
export function withPrivate(match: Match, colors: Color[]): Match {
  const priv: GameState['priv'] = { ...match.state.priv };
  for (const c of colors) priv[c] ??= { hand: [], traps: [], offer: null };
  return { ...match, state: { pub: match.state.pub, priv } };
}

export async function draftOffer(secret: string, otherNonce: string, round: number) {
  const hex = await sha256(`${secret}|${otherNonce}|${round}`);
  let i = 0;
  return rollOffer(() => parseInt(hex.slice((i++ % 8) * 8, (i % 8 || 8) * 8), 16) / 2 ** 32);
}

const trapSalt = (secret: string, trapId: number) => sha256(`${secret}|trap|${trapId}`);
const pickSalt = (secret: string, round: number) => sha256(`${secret}|pick|${round}`);
const sealTrap = (salt: string, t: Omit<Trap, 'id'>) => sha256(JSON.stringify([salt, t.card, t.square ?? null, t.pieceId ?? null]));
const sealPick = (salt: string, p: Pick) => sha256(JSON.stringify([salt, p.keep, p.replace ?? null]));

const draftRound = (match: Match, color: Color) => match.state.pub.turnsTaken[color] / 5;

/** Fills in the drafting player's three cards, when this device is entitled to see them. */
export async function dealOffer(match: Match, keys: Keys): Promise<Match> {
  const { pub, priv } = match.state;
  const color = pub.draftFor;
  if (pub.phase !== 'draft' || !color) return match;
  const records = keys.records[color];
  const own = priv[color];
  if (!records || !own || own.offer) return match;
  const offer = await draftOffer(records.secret, keys.nonces[color === 'w' ? 'b' : 'w'], draftRound(match, color));
  return { ...match, state: { pub, priv: { ...priv, [color]: { ...own, offer } } } };
}

/**
 * Turns a local decision into the message to publish, recording any new secret in
 * `records`. The opponent never receives anything it shouldn't.
 */
export async function seal(match: Match, color: Color, action: Action, records: Records): Promise<Message> {
  if (action.type === 'trap') {
    const secret = action.secret!;
    records.traps[action.trapId] = secret;
    return {
      kind: 'action',
      action: { type: 'trap', trapId: action.trapId },
      seal: await sealTrap(await trapSalt(records.secret, action.trapId), secret),
    };
  }
  if (action.type === 'draft') {
    const round = draftRound(match, color);
    const full = match.state.pub.handCount[color] >= HAND_LIMIT;
    const pick: Pick = { keep: action.keep, replace: action.keep !== null && full ? action.replace : undefined };
    records.picks[round] = pick;
    const kept = pick.keep !== null;
    return {
      kind: 'action',
      // Which card was kept, and which was thrown away, are nobody's business.
      action: { type: 'draft', color, keep: kept ? 0 : null, ...(kept && full && { replace: 0 }) },
      seal: await sealPick(await pickSalt(records.secret, round), pick),
    };
  }
  if (action.type === 'respond') {
    const salts: Record<number, string> = {};
    for (const t of action.triggers) salts[t.trapId] = await trapSalt(records.secret, t.trapId);
    return { kind: 'action', action, salts };
  }
  return { kind: 'action', action };
}

/** Only the player whose decision it is may send an action. */
function checkAuthor(match: Match, color: Color, action: Action) {
  const { pub } = match.state;
  const expect = (ok: boolean) => {
    if (!ok) throw new BadMessage('Sent out of turn');
  };
  switch (action.type) {
    case 'move':
    case 'card':
    case 'trap':
    case 'nomove':
      return expect(toMove(pub) === color);
    case 'respond':
    case 'draft':
    case 'resign':
    case 'claim':
      return expect(action.color === color);
    case 'agreeDraw':
      return expect(match.drawOffer !== null && match.drawOffer !== color);
    default:
      throw new BadMessage('Unknown action');
  }
}

/** Checks one message from `color` and applies it. Throws if it breaks any rule. */
export async function receive(
  match: Match,
  color: Color,
  message: Message,
  keys: Keys,
): Promise<{ match: Match; events: GameEvent[] }> {
  if (message.kind === 'offerDraw') return { match: { ...match, drawOffer: match.drawOffer ?? color }, events: [] };
  if (message.kind === 'declineDraw') return { match: { ...match, drawOffer: null }, events: [] };
  if (message.kind !== 'action') throw new BadMessage('Unknown message');

  let { action } = message;
  let current = await dealOffer(match, keys);
  checkAuthor(current, color, action);
  const records = keys.records[color];
  const seals = { ...current.seals };

  if (action.type === 'trap') {
    if (!message.seal) throw new BadMessage('Unsealed trap');
    seals[`trap${action.trapId}`] = message.seal;
    let secret: Omit<Trap, 'id'> | undefined;
    if (records) {
      secret = records.traps[action.trapId];
      if (!secret || (await sealTrap(await trapSalt(records.secret, action.trapId), secret)) !== message.seal)
        throw new BadMessage('The trap does not match its seal');
    }
    // Never trust a secret that came over the wire.
    action = { type: 'trap', trapId: action.trapId, secret };
  } else if (action.type === 'draft') {
    if (!message.seal) throw new BadMessage('Unsealed pick');
    const round = draftRound(current, color);
    seals[`pick${color}${round}`] = message.seal;
    if (records) {
      const pick = records.picks[round];
      if (!pick || (await sealPick(await pickSalt(records.secret, round), pick)) !== message.seal)
        throw new BadMessage('The pick does not match its seal');
      action = { type: 'draft', color, keep: pick.keep, replace: pick.replace };
    }
  } else if (action.type === 'respond') {
    for (const t of action.triggers) {
      const salt = message.salts?.[t.trapId];
      if (!salt || (await sealTrap(salt, t)) !== seals[`trap${t.trapId}`])
        throw new BadMessage('A revealed trap does not match its seal');
    }
    if (records) {
      // With the secrets in hand we can also catch a trap that should have gone off.
      const { pub, priv } = current.state;
      const due = computeTriggers(pub, color, priv[color]!.traps, pub.pending!.arrivals);
      const key = (list: typeof due) => list.map((t) => `${t.trapId}@${t.arrival}`).sort().join();
      if (key(due) !== key(action.triggers)) throw new BadMessage('A trap was held back');
    }
  }

  let result;
  try {
    result = apply(current.state, action);
  } catch (error) {
    throw new BadMessage((error as Error).message);
  }
  // Moving instead of answering a draw offer turns it down.
  const declined = (action.type === 'move' || action.type === 'card' || action.type === 'trap') && current.drawOffer !== color;
  current = { state: result.state, seals, drawOffer: declined ? null : current.drawOffer };
  return { match: await dealOffer(current, keys), events: result.events };
}

export interface Entry {
  color: Color;
  message: Message;
}

/**
 * Replays a whole game with the opponent's revealed secrets, which proves every card they
 * played was really drawn and every trap behaved. Returns what went wrong, or null.
 */
export async function audit(
  entries: Entry[],
  opponent: Color,
  revealed: Records,
  commitment: string,
  nonces: Record<Color, string>,
): Promise<string | null> {
  if ((await sha256(revealed.secret)) !== commitment) return 'Their secret does not match what they committed to';
  const keys: Keys = { records: { [opponent]: revealed }, nonces };
  let match = withPrivate(startMatch(), [opponent]);
  try {
    for (const { color, message } of entries) match = (await receive(match, color, message, keys)).match;
  } catch (error) {
    return (error as Error).message;
  }
  return null;
}
