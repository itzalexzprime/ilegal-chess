import { useEffect, useState } from 'react';
import { useMatch, type LocalSetup } from '../game/useMatch';
import { onlineConfigured } from '../net/config';
import { randomHex } from '../net/protocol';
import { GameScreen } from './GameScreen';
import { Menu } from './Menu';
import { FindMatch, JoinScreen, OnlineScreen } from './OnlineScreen';

/** Invite links look like #/play/<game id>: a hash, because GitHub Pages has no rewrites. */
const gameInUrl = () => (onlineConfigured ? (/^#\/play\/([0-9a-f]{20})$/.exec(location.hash)?.[1] ?? null) : null);

/** Remembers which games this tab has joined, so a reload goes straight back in. */
const joinedKey = (id: string) => `ilegal.joined.${id}`;

function LocalGame({ setup, leave }: { setup: LocalSetup; leave(): void }) {
  return <GameScreen session={useMatch(setup, leave)} />;
}

export function App() {
  const [nickname, setNickname] = useState(() => localStorage.getItem('ilegal.nickname') ?? '');
  const [local, setLocal] = useState<LocalSetup | null>(null);
  const [gameId, setGameId] = useState(gameInUrl);
  const [finding, setFinding] = useState(false);
  const [matched, setMatched] = useState(false);
  // Held in state so that pressing "Join game" re-renders.
  const [joined, setJoined] = useState<string | null>(null);

  useEffect(() => {
    const follow = () => setGameId(gameInUrl());
    window.addEventListener('hashchange', follow);
    return () => window.removeEventListener('hashchange', follow);
  }, []);

  const rename = (name: string) => {
    setNickname(name);
    localStorage.setItem('ilegal.nickname', name);
  };
  const name = nickname.trim() || 'Guest';

  const open = (id: string, stranger = false) => {
    sessionStorage.setItem(joinedKey(id), '1');
    setJoined(id);
    setMatched(stranger);
    setFinding(false);
    setGameId(id);
    location.hash = `#/play/${id}`;
  };
  const leave = () => {
    history.replaceState(null, '', location.pathname);
    setGameId(null);
    setFinding(false);
    setLocal(null);
  };

  if (local) return <LocalGame setup={local} leave={leave} />;
  if (finding) return <FindMatch name={name} onFound={(id) => open(id, true)} leave={leave} />;
  if (gameId) {
    if (joined !== gameId && !sessionStorage.getItem(joinedKey(gameId)))
      return <JoinScreen nickname={nickname} onNickname={rename} onJoin={() => open(gameId)} leave={leave} />;
    return <OnlineScreen key={gameId} gameId={gameId} name={name} searching={matched} goTo={(id) => open(id, matched)} leave={leave} />;
  }
  return (
    <Menu
      nickname={nickname}
      onNickname={rename}
      online={onlineConfigured}
      onBot={(level, color) => setLocal({ mode: 'bot', level, color, nickname: name })}
      onHotseat={() => setLocal({ mode: 'hotseat' })}
      onInvite={() => open(randomHex(10))}
      onFind={() => setFinding(true)}
    />
  );
}
