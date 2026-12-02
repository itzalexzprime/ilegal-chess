import { useState } from 'react';
import { CARD_IDS, CARDS, newGame, parseSquare } from '../engine';
import type { Color } from '../engine';
import type { Level } from '../bots/client';
import { Board } from './Board';
import { CardView } from './CardView';
import { Logo } from './CardIcon';

/** The menu board shows the game already misbehaving. */
function showcase() {
  const { board } = newGame().pub;
  const shift = (from: string, to: string) => {
    board[parseSquare(to)] = board[parseSquare(from)];
    board[parseSquare(from)] = null;
  };
  shift('e2', 'e4');
  shift('e7', 'e5');
  shift('b1', 'd5'); // a knight that teleported
  shift('f8', 'b4');
  shift('d1', 'h5');
  shift('g8', 'f6');
  shift('a8', 'a6');
  return board;
}
const SHOWCASE = showcase();

export function Menu({
  nickname,
  onNickname,
  onBot,
  onHotseat,
  onInvite,
  onFind,
  online,
}: {
  nickname: string;
  onNickname(name: string): void;
  onBot(level: Level, color: Color): void;
  onHotseat(): void;
  onInvite(): void;
  onFind(): void;
  /** False until Firebase is configured. */
  online: boolean;
}) {
  const [level, setLevel] = useState<Level>('medium');
  const [side, setSide] = useState<Color | 'random'>('w');
  const [showCards, setShowCards] = useState(false);

  return (
    <main className="game menu">
      <div className="table">
        <div className="board-wrap">
          <Board
            board={SHOWCASE}
            meteor={['f2', 'g2', 'f3', 'g3'].map(parseSquare)}
            barricades={[parseSquare('c5')]}
            traps={[{ square: parseSquare('d4'), card: 'landmine' }]}
          />
        </div>
      </div>

      <aside className="panel">
        <h1 className="brand">
          <Logo size={40} />
          <span>Ilegal Chess</span>
        </h1>
        <p className="tagline">Chess, until somebody plays a card.</p>

        <label className="field">
          Nickname
          <input value={nickname} maxLength={16} placeholder="Guest" onChange={(e) => onNickname(e.target.value)} autoComplete="nickname" />
        </label>

        <section className="group">
          <h2>Play the computer</h2>
          <div className="segmented" role="group" aria-label="Difficulty">
            {(['easy', 'medium', 'hard'] as const).map((l) => (
              <button key={l} aria-pressed={level === l} onClick={() => setLevel(l)}>{l[0].toUpperCase() + l.slice(1)}</button>
            ))}
          </div>
          <div className="segmented" role="group" aria-label="Your colour">
            {([['w', 'White'], ['b', 'Black'], ['random', 'Random']] as const).map(([value, label]) => (
              <button key={value} aria-pressed={side === value} onClick={() => setSide(value)}>{label}</button>
            ))}
          </div>
          <button className="primary big" onClick={() => onBot(level, side === 'random' ? (Math.random() < 0.5 ? 'w' : 'b') : side)}>
            Start game
          </button>
        </section>

        <section className="group">
          <h2>Play a person</h2>
          <button className="big" disabled={!online} onClick={onFind}>Find a match</button>
          <button className="big" disabled={!online} onClick={onInvite}>Invite a friend</button>
          <button className="big" onClick={onHotseat}>Two players, one screen</button>
          {!online && <p className="empty">Online play isn't set up on this copy yet. See FIREBASE_SETUP.md.</p>}
        </section>

        <button className="quiet" onClick={() => setShowCards(true)}>How to play and all {CARD_IDS.length} cards</button>
        <p className="credit">
          Chess pieces by <a href="https://commons.wikimedia.org/wiki/Category:SVG_chess_pieces">Cburnett</a>,{' '}
          <a href="https://creativecommons.org/licenses/by-sa/3.0/">CC BY-SA 3.0</a>.
        </p>
      </aside>

      {showCards && (
        <div className="modal" role="dialog" aria-label="How to play">
          <div className="modal-body">
            <header>
              <h2>How to play</h2>
              <button onClick={() => setShowCards(false)}>Close</button>
            </header>
            <ul>
              <li>Pieces move as in normal chess. Capture or destroy the enemy king to win. There is no checkmate.</li>
              <li>An ordinary move can't leave your king attacked. If nothing can save it, you may move anywhere, and it can be taken.</li>
              <li>After every 5 of your moves you see 3 cards and keep 1. You can hold 3.</li>
              <li>Play at most one card a turn, before moving. You can't take a king on a turn you played a card.</li>
              <li>Face-down cards stay secret until something sets them off.</li>
              <li>No possible move or card, or both kings gone at once, is a draw.</li>
            </ul>
            <div className="gallery">
              {[...CARD_IDS]
                .sort((a, b) => ['common', 'rare', 'legendary'].indexOf(CARDS[a].rarity) - ['common', 'rare', 'legendary'].indexOf(CARDS[b].rarity))
                .map((id) => <CardView key={id} card={id} />)}
            </div>
          </div>
        </div>
      )}
    </main>
  );
}
