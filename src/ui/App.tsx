import { useState } from 'react';
import { useMatch, type LocalSetup } from '../game/useMatch';
import { GameScreen } from './GameScreen';
import { Menu } from './Menu';

function LocalGame({ setup, leave }: { setup: LocalSetup; leave(): void }) {
  return <GameScreen session={useMatch(setup, leave)} />;
}

export function App() {
  const [nickname, setNickname] = useState(() => localStorage.getItem('ilegal.nickname') ?? '');
  const [local, setLocal] = useState<LocalSetup | null>(null);

  const rename = (name: string) => {
    setNickname(name);
    localStorage.setItem('ilegal.nickname', name);
  };

  if (local) return <LocalGame setup={local} leave={() => setLocal(null)} />;
  return (
    <Menu
      nickname={nickname}
      onNickname={rename}
      online={false}
      onBot={(level, color) => setLocal({ mode: 'bot', level, color, nickname: nickname.trim() || 'Guest' })}
      onHotseat={() => setLocal({ mode: 'hotseat' })}
      onInvite={() => {}}
      onFind={() => {}}
    />
  );
}
