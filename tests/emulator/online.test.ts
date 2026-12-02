import { afterAll, describe, expect, it } from 'vitest';
import { deleteApp, initializeApp, type FirebaseApp } from 'firebase/app';
import { connectAuthEmulator, inMemoryPersistence, initializeAuth, signInAnonymously } from 'firebase/auth';
import { connectDatabaseEmulator, get, getDatabase, ref, set, update, type Database } from 'firebase/database';
import { legalMoves, toMove } from '../../src/engine';
import { OnlineGame, findMatch, newGameId, type Snapshot } from '../../src/net/online';

const apps: FirebaseApp[] = [];

async function client() {
  const app = initializeApp(
    { apiKey: 'demo-key', projectId: 'demo-ilegal', databaseURL: 'http://127.0.0.1:9000/?ns=demo-ilegal-default-rtdb' },
    `c${apps.length}-${Math.random()}`,
  );
  apps.push(app);
  const auth = initializeAuth(app, { persistence: inMemoryPersistence });
  connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getDatabase(app);
  connectDatabaseEmulator(db, '127.0.0.1', 9000);
  const { user } = await signInAnonymously(auth);
  return { db, uid: user.uid };
}

afterAll(() => Promise.all(apps.map(deleteApp)));

class Player {
  last!: Snapshot;
  game: OnlineGame;
  constructor(readonly db: Database, readonly uid: string, gameId: string) {
    this.game = new OnlineGame(db, uid, gameId, (s) => (this.last = s), 10);
  }
}

async function until(test: () => boolean, what: string, ms = 15000) {
  const end = Date.now() + ms;
  while (!test()) {
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
}

async function pair() {
  const [a, b] = [await client(), await client()];
  const id = newGameId();
  const host = new Player(a.db, a.uid, id);
  const guest = new Player(b.db, b.uid, id);
  await host.game.start('Ann', 'w');
  await guest.game.start('Bo');
  await until(() => host.last?.status === 'playing' && guest.last?.status === 'playing', 'both to be playing');
  return { id, w: host, b: guest };
}

/** Whoever has something to decide does the next thing. */
async function turn(players: { w: Player; b: Player }, choose: () => number) {
  const view = players.w.last.state.pub;
  const color = view.phase === 'draft' ? view.draftFor! : toMove(view);
  const me = players[color];
  const before = me.last.state.pub;
  await until(() => players.w.last.state.pub.ply === players.b.last.state.pub.ply, 'sync');
  const state = me.last.state;
  if (state.pub.phase === 'draft') {
    await until(() => Boolean(me.last.state.priv[color]?.offer), 'an offer');
    await me.game.submit({ type: 'draft', color, keep: 0, replace: 0 });
  } else if (state.pub.phase === 'play') {
    const moves = legalMoves(state);
    const m = moves[Math.floor(choose() * moves.length)];
    await me.game.submit({ type: 'move', from: m.from, to: m.to, promo: m.promo });
  }
  await until(() => me.last.state.pub !== before, 'my own action');
  const done = () => {
    const [x, y] = [players.w.last.state.pub, players.b.last.state.pub];
    return JSON.stringify(x) === JSON.stringify(y);
  };
  await until(done, 'the other side to agree');
}

const shuffle = (seed: number) => () => (seed = (seed * 16807) % 2147483647) / 2147483647;

describe('online play against the emulator', () => {
  it('plays through two drafts, resigns and verifies both sides', async () => {
    const players = await pair();
    const random = shuffle(42);
    for (let i = 0; i < 24 && players.w.last.state.pub.phase !== 'over'; i++) await turn(players, random);
    expect(players.w.last.state.pub.handCount).toEqual(players.b.last.state.pub.handCount);
    expect(players.w.last.state.priv.b).toBeUndefined();
    if (players.w.last.state.pub.phase !== 'over') await players.b.game.submit({ type: 'resign', color: 'b' });
    await until(() => players.w.last.verdict !== 'pending' && players.b.last.verdict !== 'pending', 'verification');
    expect(players.w.last.verdict).toBe('verified');
    expect(players.b.last.verdict).toBe('verified');
  });

  it('restores the board and the hand after a reload', async () => {
    const players = await pair();
    const random = shuffle(7);
    for (let i = 0; i < 12; i++) await turn(players, random);
    const before = players.w.last.state;
    expect(before.priv.w!.hand).toHaveLength(1);
    players.w.game.dispose();
    await until(() => players.b.last.opponentGoneSince !== null, 'the disconnect to show');

    const back = new Player(players.w.db, players.w.uid, players.id);
    await back.game.start('Ann');
    await until(() => back.last?.status === 'playing', 'rejoin');
    expect(back.last.color).toBe('w');
    expect(back.last.state.pub).toEqual(before.pub);
    expect(back.last.state.priv.w).toEqual(before.priv.w);
    await until(() => players.b.last.opponentGoneSince === null, 'the return to show');
  });

  it('matches two strangers and turns a third away from their game', async () => {
    const [a, b, c] = [await client(), await client(), await client()];
    const first = findMatch(a.db, a.uid, 'Ann');
    await until(() => true, 'start');
    await new Promise((r) => setTimeout(r, 600));
    const second = findMatch(b.db, b.uid, 'Bo');
    const [x, y] = await Promise.all([first.result, second.result]);
    expect(x.gameId).toBe(y.gameId);
    expect(x.color).not.toBe(y.color);
    const third = new Player(c.db, c.uid, x.gameId);
    await third.game.start('Cy');
    expect(third.last.status).toBe('full');
  });

  it('offers a rematch with colours swapped', async () => {
    const players = await pair();
    await players.b.game.submit({ type: 'resign', color: 'b' });
    await until(() => players.w.last.state.pub.phase === 'over', 'the end');
    const id = await players.w.game.requestRematch('Ann');
    await until(() => players.b.last.rematch.theirs === id, 'the offer');
    expect(await players.b.game.requestRematch('Bo')).toBe(id);
    expect((await get(ref(players.b.db, `games/${id}/players/b`))).val().name).toBe('Ann');
  });
});

describe('security rules', () => {
  const denied = (p: Promise<unknown>) => expect(p).rejects.toThrow(/permission|denied/i);

  it('keeps each hand private', async () => {
    const players = await pair();
    await denied(get(ref(players.b.db, `private/${players.id}/${players.w.uid}`)));
    await denied(set(ref(players.b.db, `private/${players.id}/${players.w.uid}`), '{}'));
    await denied(get(ref(players.b.db, `private/${players.id}`)));
    expect((await get(ref(players.w.db, `private/${players.id}/${players.w.uid}`))).exists()).toBe(true);
  });

  it('shuts outsiders out of a full game', async () => {
    const players = await pair();
    const outsider = await client();
    await denied(get(ref(outsider.db, `games/${players.id}`)));
    await denied(set(ref(outsider.db, `games/${players.id}/count`), 1));
    await denied(set(ref(outsider.db, `games/${players.id}/players/w`), { uid: outsider.uid, name: 'x' }));
  });

  it('makes the log append-only and in order', async () => {
    const { id, w, b } = await pair();
    const entry = (by: string) => ({ by, m: JSON.stringify({ kind: 'offerDraw' }) });
    // Wrong slot, missing counter, someone else's name.
    await denied(update(ref(w.db), { [`games/${id}/log/e5`]: entry(w.uid), [`games/${id}/count`]: 1 }));
    await denied(set(ref(w.db, `games/${id}/log/e0`), entry(w.uid)));
    await denied(set(ref(w.db, `games/${id}/count`), 1));
    await denied(update(ref(w.db), { [`games/${id}/log/e0`]: entry(b.uid), [`games/${id}/count`]: 1 }));
    await update(ref(w.db), { [`games/${id}/log/e0`]: entry(w.uid), [`games/${id}/count`]: 1 });
    await denied(set(ref(w.db, `games/${id}/log/e0`), entry(w.uid)));
    await denied(set(ref(b.db, `games/${id}/log/e0`), null));
    await update(ref(b.db), { [`games/${id}/log/e1`]: entry(b.uid), [`games/${id}/count`]: 2 });
  });

  it('refuses an abandonment claim while the opponent is connected', async () => {
    const { id, w } = await pair();
    await denied(
      update(ref(w.db), {
        [`games/${id}/log/e0`]: { by: w.uid, m: JSON.stringify({ kind: 'action', action: { type: 'claim', color: 'w' } }), claim: true },
        [`games/${id}/count`]: 1,
      }),
    );
  });

  it('stops the game when a claim skips the database check', async () => {
    const { id, w, b } = await pair();
    const sneaky = { kind: 'action', action: { type: 'claim', color: 'w' } };
    await update(ref(w.db), { [`games/${id}/log/e0`]: { by: w.uid, m: JSON.stringify(sneaky) }, [`games/${id}/count`]: 1 });
    await until(() => b.last.status === 'broken', 'the cheat to be spotted');
    expect(b.last.state.pub.result).toBeNull();
  });

  it('stops the game when an illegal move arrives', async () => {
    const { id, w, b } = await pair();
    const cheat = { kind: 'action', action: { type: 'move', from: 3, to: 59 } };
    await update(ref(w.db), { [`games/${id}/log/e0`]: { by: w.uid, m: JSON.stringify(cheat) }, [`games/${id}/count`]: 1 });
    await until(() => b.last.status === 'broken', 'the cheat to be spotted');
    expect(b.last.problem).toMatch(/invalid move/i);
  });
});
