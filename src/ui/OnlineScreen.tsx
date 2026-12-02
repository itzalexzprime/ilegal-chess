/** Everything between "play a person" and the game itself. */
import { useEffect, useRef, useState } from 'react';
import { other } from '../engine';
import { decider, type Session } from '../game/session';
import type { OnlineGame, Snapshot } from '../net/online';
import { Logo } from './CardIcon';
import { GameScreen } from './GameScreen';

/** Slightly over the 60 seconds the database rules insist on. */
const CLAIM_AFTER = 62_000;

export const inviteLink = (gameId: string) => `${location.origin}${location.pathname}#/play/${gameId}`;

function Lobby({ title, children, leave }: { title: string; children?: React.ReactNode; leave(): void }) {
  return (
    <main className="lobby">
      <section className="panel">
        <button className="brand" onClick={leave}>
          <Logo size={28} />
          <span>Ilegal Chess</span>
        </button>
        <p className="status" role="status">{title}</p>
        {children}
        <button onClick={leave}>Back to menu</button>
      </section>
    </main>
  );
}

/** Looks for a stranger, then hands over the game to join. */
export function FindMatch({ name, onFound, leave }: { name: string; onFound(gameId: string): void; leave(): void }) {
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let cancel = () => {};
    let stopped = false;
    void (async () => {
      try {
        const [{ connect }, { findMatch }] = await Promise.all([import('../net/firebase'), import('../net/online')]);
        const { db, uid } = await connect();
        if (stopped) return;
        const search = findMatch(db, uid, name);
        cancel = search.cancel;
        const { gameId } = await search.result;
        if (!stopped) onFound(gameId);
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
    })();
    return () => {
      stopped = true;
      cancel();
    };
  }, [name]);

  return (
    <Lobby title={error ? "Couldn't reach the server" : 'Looking for an opponent…'} leave={leave}>
      <p className="empty">{error ?? 'The game starts as soon as someone else searches.'}</p>
    </Lobby>
  );
}

export function OnlineScreen({
  gameId,
  name,
  searching,
  goTo,
  leave,
}: {
  gameId: string;
  name: string;
  /** True when matched with a stranger, so there is no link to share. */
  searching?: boolean;
  goTo(gameId: string): void;
  leave(): void;
}) {
  const [snapshot, setSnapshot] = useState<Snapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [offline, setOffline] = useState(false);
  const [now, setNow] = useState(Date.now);
  const [copied, setCopied] = useState(false);
  const game = useRef<OnlineGame | null>(null);
  const skew = useRef(0);

  useEffect(() => {
    let stopped = false;
    const stops: (() => void)[] = [];
    void (async () => {
      try {
        const [{ connect }, { OnlineGame }, { ref, onValue }] = await Promise.all([
          import('../net/firebase'),
          import('../net/online'),
          import('firebase/database'),
        ]);
        const { db, uid } = await connect();
        if (stopped) return;
        const current = new OnlineGame(db, uid, gameId, setSnapshot);
        game.current = current;
        let wasConnected = false;
        stops.push(
          () => current.dispose(),
          onValue(ref(db, '.info/serverTimeOffset'), (s) => (skew.current = Number(s.val() ?? 0))),
          onValue(ref(db, '.info/connected'), (s) => {
            wasConnected ||= s.val() === true;
            setOffline(wasConnected && s.val() !== true);
          }),
        );
        await current.start(name);
      } catch (e) {
        if (!stopped) setError((e as Error).message);
      }
    })();
    return () => {
      stopped = true;
      stops.forEach((stop) => stop());
      game.current = null;
    };
  }, [gameId]);

  const gone = snapshot?.opponentGoneSince ?? null;
  useEffect(() => {
    if (gone === null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [gone]);

  // Move on once both have asked for the rematch. If both created one, White's wins.
  const rematch = snapshot?.rematch;
  useEffect(() => {
    if (!rematch?.mine || !rematch.theirs) return;
    goTo(rematch.mine === rematch.theirs || snapshot!.color === 'w' ? rematch.mine : rematch.theirs);
  }, [rematch?.mine, rematch?.theirs]);

  if (error) return <Lobby title="Couldn't join the game" leave={leave}><p className="empty">{error}</p></Lobby>;
  if (!snapshot || snapshot.status === 'connecting') return <Lobby title="Connecting…" leave={leave} />;
  if (snapshot.status === 'full')
    return <Lobby title="This game already has two players" leave={leave} />;
  if (snapshot.status === 'waiting') {
    return (
      <Lobby title={searching ? 'Opponent found. Setting up…' : 'Waiting for your friend…'} leave={leave}>
        {!searching && (
          <>
            <p className="empty">Send them this link. The game starts when they open it.</p>
            <div className="link-row">
              <input readOnly value={inviteLink(gameId)} aria-label="Invite link" onFocus={(e) => e.target.select()} />
              <button
                className="primary"
                onClick={() => void navigator.clipboard.writeText(inviteLink(gameId)).then(() => setCopied(true))}
              >
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </>
        )}
      </Lobby>
    );
  }

  const { state, color } = snapshot;
  const over = state.pub.phase === 'over';
  const broken = snapshot.status === 'broken';

  const notice: Session['notice'] = (() => {
    if (broken) return { text: snapshot.problem! };
    if (offline) return { text: "You're offline. Reconnecting…" };
    if (over) {
      if (snapshot.verdict === 'pending') return { text: "Waiting to check your opponent's cards…" };
      if (snapshot.verdict === 'verified') return { text: "Checked: your opponent's cards and traps match what they sealed." };
      return { text: `Warning: your opponent's cards didn't check out. ${snapshot.verdict}.` };
    }
    if (gone !== null) {
      const left = Math.ceil((CLAIM_AFTER - (now + skew.current - gone)) / 1000);
      return left > 0
        ? { text: `Your opponent disconnected. You can claim the win in ${left} s.` }
        : { text: 'Your opponent has been gone over a minute.', action: { label: 'Claim the win', run: () => void game.current?.claimWin() } };
    }
    return undefined;
  })();

  const session: Session = {
    view: state,
    viewer: color,
    names: snapshot.names,
    events: { seq: snapshot.seq, list: snapshot.events },
    canAct: !over && !broken && !offline && decider(state) === color,
    submit: (action) => void game.current?.submit(action),
    resign: () => void game.current?.submit({ type: 'resign', color }),
    leave,
    notice,
    draw: broken
      ? undefined
      : {
          status: snapshot.draw,
          offer: () => void game.current?.offerDraw(),
          answer: (accept) => void game.current?.answerDraw(accept),
        },
    rematch: broken
      ? undefined
      : {
          label: rematch?.theirs ? 'Accept rematch' : rematch?.mine ? `Waiting for ${snapshot.names[other(color)]}…` : 'Rematch',
          disabled: Boolean(rematch?.mine) && !rematch?.theirs,
          request: () => void game.current?.requestRematch(name),
        },
  };
  return <GameScreen key={gameId} session={session} />;
}

/** Shown to someone arriving by invite link, so they can pick a name first. */
export function JoinScreen({
  nickname,
  onNickname,
  onJoin,
  leave,
}: {
  nickname: string;
  onNickname(name: string): void;
  onJoin(): void;
  leave(): void;
}) {
  return (
    <Lobby title="You've been invited to a game" leave={leave}>
      <label className="field">
        Nickname
        <input value={nickname} maxLength={16} placeholder="Guest" onChange={(e) => onNickname(e.target.value)} />
      </label>
      <button className="primary big" onClick={onJoin}>Join game</button>
    </Lobby>
  );
}
