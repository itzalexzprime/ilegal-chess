/**
 * One player's side of an online game: follows the shared log, checks every entry with the
 * rules engine, and publishes this player's decisions. No React here, so two of these can be
 * played against each other in a test.
 */
import { get, onDisconnect, onValue, ref, runTransaction, serverTimestamp, set, update, type Database, type Unsubscribe } from 'firebase/database';
import { other, redact } from '../engine';
import type { Action, Color, GameEvent, GameState } from '../engine';
import { automaticAction } from '../game/session';
import { audit, dealOffer, newRecords, randomHex, receive, seal, sha256, startMatch, withPrivate } from './protocol';
import type { Entry, Keys, Match, Message, Records } from './protocol';

interface GameData {
  players?: Partial<Record<Color, { uid: string; name: string }>>;
  setup?: Record<string, { commit?: string; nonce?: string }>;
  count?: number;
  log?: Record<string, { by: string; m: string; claim?: true }>;
  presence?: Record<string, true | number>;
  reveal?: Record<string, string>;
  rematch?: Record<string, string>;
}

export interface Snapshot {
  status: 'connecting' | 'waiting' | 'playing' | 'full' | 'broken';
  problem?: string;
  color: Color;
  names: Record<Color, string>;
  state: GameState;
  events: GameEvent[];
  seq: number;
  opponentGoneSince: number | null;
  draw: 'none' | 'sent' | 'received';
  /** Result of checking the opponent's revealed secrets after the game. */
  verdict: 'pending' | 'verified' | string;
  rematch: { mine: string | null; theirs: string | null };
}

export const newGameId = () => randomHex(10);

export const cleanName = (name: string) => name.trim().slice(0, 16) || 'Guest';

/** Takes a seat, preferring `wanted`. Returns the colour held, or null if the game is full. */
export async function takeSeat(db: Database, uid: string, gameId: string, name: string, wanted?: Color): Promise<Color | null> {
  const first: Color = wanted ?? (Math.random() < 0.5 ? 'w' : 'b');
  for (let attempt = 0; attempt < 2; attempt++) {
    let players: GameData['players'];
    try {
      players = (await get(ref(db, `games/${gameId}/players`))).val() ?? {};
    } catch {
      return null; // Both seats belong to other people.
    }
    for (const c of ['w', 'b'] as const) if (players?.[c]?.uid === uid) return c;
    const free = [first, other(first)].find((c) => !players?.[c]);
    if (!free) return null;
    try {
      await set(ref(db, `games/${gameId}/players/${free}`), { uid, name: cleanName(name) });
      return free;
    } catch {
      // Someone else got there first.
    }
  }
  return null;
}

export class OnlineGame {
  private data: GameData = {};
  private records: Records = newRecords();
  private match: Match = startMatch();
  private entries: Entry[] = [];
  private applied: string[] = [];
  private events: GameEvent[] = [];
  private seq = 0;
  private color: Color = 'w';
  private problem: string | undefined;
  private status: Snapshot['status'] = 'connecting';
  private verdict: Snapshot['verdict'] = 'pending';
  private goneSince: number | null = null;
  private unsubscribe: Unsubscribe[] = [];
  private queue: Promise<void> = Promise.resolve();
  private sending = false;
  private revealing = false;
  private auditing = false;
  private disposed = false;
  private caughtUp = false;

  constructor(
    private db: Database,
    private uid: string,
    readonly gameId: string,
    private onChange: (snapshot: Snapshot) => void,
    /** Delay before automatic reactions, so a piece is seen to land. */
    private pause = 220,
  ) {}

  private path = (rest: string) => ref(this.db, `games/${this.gameId}/${rest}`);
  private privatePath = () => `private/${this.gameId}/${this.uid}`;

  async start(name: string, wanted?: Color): Promise<void> {
    const color = await takeSeat(this.db, this.uid, this.gameId, name, wanted);
    if (this.disposed) return;
    if (!color) {
      this.status = 'full';
      return this.emit();
    }
    this.color = color;
    this.status = 'waiting';

    // Secrets survive a reload because they are read back from our private node.
    const saved = (await get(ref(this.db, this.privatePath()))).val() as string | null;
    if (saved) this.records = JSON.parse(saved) as Records;
    else {
      await set(ref(this.db, this.privatePath()), JSON.stringify(this.records));
    }
    if (!(await get(this.path(`setup/${this.uid}/commit`))).exists()) {
      await set(this.path(`setup/${this.uid}/commit`), await sha256(this.records.secret));
    }
    if (this.disposed) return;
    this.match = withPrivate(startMatch(), [color]);

    this.unsubscribe.push(
      onValue(
        ref(this.db, `games/${this.gameId}`),
        (snapshot) => {
          this.data = (snapshot.val() as GameData | null) ?? {};
          this.schedule();
        },
        (error) => this.fail(error.message),
      ),
      onValue(ref(this.db, '.info/connected'), (snapshot) => {
        if (snapshot.val() !== true) return;
        const presence = this.path(`presence/${this.uid}`);
        void onDisconnect(presence)
          .set(serverTimestamp())
          .then(() => set(presence, true));
      }),
    );
    this.emit();
  }

  dispose() {
    this.disposed = true;
    this.unsubscribe.forEach((stop) => stop());
    if (this.status === 'waiting' || this.status === 'playing') {
      void set(this.path(`presence/${this.uid}`), serverTimestamp()).catch(() => {});
    }
  }

  private fail(problem: string) {
    this.status = 'broken';
    this.problem = problem;
    this.emit();
  }

  /** Database updates are handled one at a time, in order. */
  private schedule() {
    this.queue = this.queue.then(() => this.process()).catch((error: Error) => this.fail(error.message));
  }

  private opponentUid() {
    return this.data.players?.[other(this.color)]?.uid;
  }

  private keys(): Keys {
    const setup = this.data.setup ?? {};
    const nonce = (c: Color) => setup[this.data.players?.[c]?.uid ?? '']?.nonce ?? '';
    return { records: { [this.color]: this.records }, nonces: { w: nonce('w'), b: nonce('b') } };
  }

  private async process() {
    if (this.disposed || this.status === 'broken' || this.status === 'full') return;
    const them = this.opponentUid();
    if (!them) return this.emit();

    // Both commit to a secret first, and only then reveal a nonce.
    const mine = this.data.setup?.[this.uid];
    const theirs = this.data.setup?.[them];
    if (!theirs?.commit) return this.emit();
    if (!mine?.nonce) {
      await set(this.path(`setup/${this.uid}/nonce`), randomHex(16)).catch(() => {});
      return;
    }
    if (!theirs.nonce) return this.emit();

    const presence = this.data.presence?.[them];
    this.goneSince = typeof presence === 'number' ? presence : null;

    const count = this.data.count ?? 0;
    const raw = Array.from({ length: count }, (_, i) => this.data.log?.[`e${i}`]);
    if (raw.some((e) => !e)) return;
    // A rejected write is rolled back locally: if history changed, replay from the start.
    if (this.applied.some((text, i) => raw[i]?.m !== text)) {
      this.match = withPrivate(startMatch(), [this.color]);
      this.entries = [];
      this.applied = [];
      this.caughtUp = false;
    }

    const events: GameEvent[] = [];
    for (let i = this.applied.length; i < raw.length; i++) {
      const entry = raw[i]!;
      const color = (['w', 'b'] as const).find((c) => this.data.players?.[c]?.uid === entry.by);
      try {
        if (!color) throw new Error('Unknown sender');
        const message = JSON.parse(entry.m) as Message;
        // The database only checks "are they really gone?" on flagged entries.
        if (message.kind === 'action' && message.action.type === 'claim' && !entry.claim)
          throw new Error('Unverified claim of abandonment');
        const result = await receive(this.match, color, message, this.keys());
        this.match = result.match;
        events.push(...result.events);
        this.entries.push({ color, message });
        this.applied.push(entry.m);
      } catch (error) {
        return this.fail(`An invalid move arrived, so the game was stopped. (${(error as Error).message})`);
      }
    }
    this.match = await dealOffer(this.match, this.keys());
    this.status = 'playing';
    // Reconnecting replays the whole game: don't replay its sounds too.
    if (events.length > 0 && this.caughtUp) {
      this.events = events;
      this.seq++;
    }
    this.caughtUp = true;

    if (this.match.state.pub.phase === 'over') this.settleUp(theirs.commit);
    else this.scheduleAutomatic();
    this.emit();
  }

  private scheduleAutomatic() {
    const action = automaticAction(this.match.state, [this.color]);
    if (!action) return;
    const at = this.applied.length;
    setTimeout(() => {
      if (!this.disposed && this.applied.length === at) void this.submit(action);
    }, this.pause);
  }

  /** After the game: show our secrets and check theirs. */
  private settleUp(theirCommit: string) {
    if (!this.data.reveal?.[this.uid] && !this.revealing) {
      this.revealing = true;
      void set(this.path(`reveal/${this.uid}`), JSON.stringify(this.records)).catch(() => {});
    }
    const theirs = this.data.reveal?.[this.opponentUid()!];
    if (!theirs || this.auditing) return;
    this.auditing = true;
    const opponent = other(this.color);
    const { nonces } = this.keys();
    void (async () => {
      try {
        const revealed = JSON.parse(theirs) as Records;
        const problem = await audit(this.entries, opponent, revealed, theirCommit, nonces);
        this.verdict = problem ?? 'verified';
      } catch {
        this.verdict = 'Their reveal could not be read';
      }
      this.emit();
    })();
  }

  private async publish(message: Message, extra: Record<string, unknown> = {}) {
    if (this.sending || this.disposed || this.status !== 'playing') return;
    this.sending = true;
    const n = this.applied.length;
    try {
      await update(ref(this.db), {
        [`games/${this.gameId}/log/e${n}`]: { by: this.uid, m: JSON.stringify(message), ...extra },
        [`games/${this.gameId}/count`]: n + 1,
        [this.privatePath()]: JSON.stringify(this.records),
      });
    } catch (error) {
      // Usually the other side wrote first; the listener brings us up to date.
      console.warn('Could not publish:', (error as Error).message);
    } finally {
      this.sending = false;
    }
  }

  async submit(action: Action): Promise<void> {
    if (this.status !== 'playing') return;
    const message = await seal(this.match, this.color, action, this.records);
    // Check our own action before anyone else sees it.
    try {
      await receive(this.match, this.color, message, this.keys());
    } catch (error) {
      console.warn('Refused to send:', (error as Error).message);
      return;
    }
    await this.publish(message, action.type === 'claim' ? { claim: true } : {});
  }

  offerDraw = () => this.publish({ kind: 'offerDraw' });
  answerDraw = (accept: boolean) =>
    accept ? this.submit({ type: 'agreeDraw' }) : this.publish({ kind: 'declineDraw' });
  claimWin = () => this.submit({ type: 'claim', color: this.color });

  /** Starts (or accepts) a rematch with colours swapped, and returns the new game's id. */
  async requestRematch(name: string): Promise<string> {
    const them = this.opponentUid();
    const theirs = them ? this.data.rematch?.[them] : undefined;
    const id = theirs ?? this.data.rematch?.[this.uid] ?? newGameId();
    if (!theirs) await takeSeat(this.db, this.uid, id, name, other(this.color));
    await set(this.path(`rematch/${this.uid}`), id);
    return id;
  }

  private emit() {
    if (this.disposed) return;
    const them = this.opponentUid();
    const name = (c: Color) => this.data.players?.[c]?.name ?? 'Waiting…';
    const offer = this.match.drawOffer;
    this.onChange({
      status: this.status,
      problem: this.problem,
      color: this.color,
      names: { w: name('w'), b: name('b') },
      state: redact(this.match.state, this.color),
      events: this.events,
      seq: this.seq,
      opponentGoneSince: this.goneSince,
      draw: offer === null ? 'none' : offer === this.color ? 'sent' : 'received',
      verdict: this.verdict,
      rematch: { mine: this.data.rematch?.[this.uid] ?? null, theirs: (them && this.data.rematch?.[them]) || null },
    });
  }
}

const STALE_AFTER = 45_000;

/**
 * Pairs up two strangers through a single waiting slot. Resolves with the game to join;
 * call `cancel` to stop waiting.
 */
export function findMatch(db: Database, uid: string, name: string): { result: Promise<{ gameId: string; color: Color }>; cancel(): void } {
  const slot = ref(db, 'queue/slot');
  const cleanups: (() => void)[] = [];
  let cancelled = false;
  const cancel = () => {
    cancelled = true;
    cleanups.splice(0).forEach((stop) => stop());
  };

  const result = (async () => {
    const mine = newGameId();
    const color = (await takeSeat(db, uid, mine, name))!;
    let theirs: string | null = null;
    for (let attempt = 0; attempt < 5 && !cancelled; attempt++) {
      theirs = null;
      const outcome = await runTransaction(slot, (current: { uid: string; game: string; at: number } | null) => {
        if (!current || current.uid === uid || current.at < Date.now() - STALE_AFTER) {
          theirs = null;
          return { uid, game: mine, at: Date.now() };
        }
        theirs = current.game;
        return null; // Claim it by emptying the slot.
      });
      if (!outcome.committed) continue;
      if (!theirs) break;
      const joined = await takeSeat(db, uid, theirs, name);
      if (joined) return { gameId: theirs as string, color: joined };
    }

    // We are the one waiting: keep the slot fresh until somebody takes the other seat.
    const gone = onDisconnect(slot);
    await gone.remove();
    const beat = setInterval(() => void set(slot, { uid, game: mine, at: serverTimestamp() }).catch(() => {}), 15_000);
    cleanups.push(() => clearInterval(beat), () => void gone.cancel());
    return new Promise<{ gameId: string; color: Color }>((resolve) => {
      const stop = onValue(ref(db, `games/${mine}/players/${other(color)}`), (snapshot) => {
        if (!snapshot.exists()) return;
        cleanups.splice(0).forEach((end) => end());
        resolve({ gameId: mine, color });
      });
      cleanups.push(stop, () => {
        void runTransaction(slot, (current: { uid: string } | null) => (current && current.uid === uid ? null : current));
      });
    });
  })();

  return { result, cancel };
}
