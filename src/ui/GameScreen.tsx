import { useEffect, useMemo, useState } from 'react';
import { CARDS, HAND_LIMIT, cardAction, findPiece, hasEffect, inDanger, isPlayable, isSafeMove, kingSquare, legalMoves, meteorArea, nextPlyOf, other, toMove } from '../engine';
import type { CardId, Color, Move, PieceType, PublicState, Square } from '../engine';
import type { Session } from '../game/session';
import { Board, PIECE_NAMES, pieceImage } from './Board';
import { CardView } from './CardView';
import { Logo } from './CardIcon';
import { isMuted, playEvents, setMuted } from './sounds';

interface Targeting {
  card: CardId;
  index: number;
  choice?: PieceType;
  picked: Square[];
  /** Picked only to read it: the card can't be played right now. */
  blocked?: boolean;
}

const sideName = (c: Color) => (c === 'w' ? 'White' : 'Black');

function resultText(session: Session): { title: string; detail: string } {
  const { winner, reason } = session.view.pub.result!;
  const detail = {
    king: 'The king is gone.',
    'both-kings': 'Both kings were destroyed at once.',
    'no-move': 'No possible move or card.',
    resign: 'By resignation.',
    agreed: 'Draw agreed.',
    'no-progress': '75 turns each with nothing happening.',
    abandoned: 'The opponent did not come back.',
  }[reason];
  const title = winner === null ? 'Draw' : `${session.names[winner]} wins`;
  return { title, detail };
}

function Player({ session, color }: { session: Session; color: Color }) {
  const { pub } = session.view;
  const turn = pub.phase !== 'over' && (pub.phase === 'draft' ? pub.draftFor : toMove(pub)) === color;
  return (
    <div className={`player${turn ? ' turn' : ''}`}>
      <span className={`dot ${color}`} aria-label={sideName(color)} />
      <span className="player-name">{session.names[color]}</span>
      <span className="taken-wrap">
        <span className="taken" aria-label="Pieces captured by this player">
          {[...pub.captured[other(color)]].sort().map((type, i) => (
            <img key={i} src={pieceImage(other(color), type)} alt={PIECE_NAMES[type]} />
          ))}
        </span>
      </span>
      {color !== session.viewer && (
        <span className="backs" aria-label={`${pub.handCount[color]} cards in hand`}>
          {Array.from({ length: pub.handCount[color] }, (_, i) => (
            <span key={i} className="back" />
          ))}
        </span>
      )}
      {pub.armed[color].length > 0 && (
        <span className="armed">
          {pub.armed[color].length} face-down
        </span>
      )}
    </div>
  );
}

const effectIds = (pub: PublicState, kind: 'frozen' | 'shield' | 'horse') =>
  new Set(pub.effects.flatMap((e) => (e.kind === kind && e.until >= pub.ply ? [e.pieceId] : [])));

export function GameScreen({ session }: { session: Session }) {
  const { view, viewer, canAct } = session;
  const { pub } = view;
  const own = view.priv[viewer];
  const [selected, setSelected] = useState<Square | null>(null);
  const [targeting, setTargeting] = useState<Targeting | null>(null);
  const [promotion, setPromotion] = useState<Move | null>(null);
  const [hover, setHover] = useState<Square | null>(null);
  const [burst, setBurst] = useState<{ square: Square; card?: CardId; key: number } | null>(null);
  const [muted, setMutedState] = useState(isMuted);
  const [confirmResign, setConfirmResign] = useState(false);
  const [replace, setReplace] = useState<number | null>(null);

  // Anything half-chosen is stale once the position changes.
  useEffect(() => {
    setSelected(null);
    setTargeting(null);
    setPromotion(null);
    setHover(null);
    setReplace(null);
    setConfirmResign(false);
  }, [pub]);

  useEffect(() => {
    const { seq, list } = session.events;
    playEvents(list);
    const trap = list.find((e) => e.type === 'trap');
    const destroyed = list.find((e) => e.type === 'destroy');
    if (trap || destroyed) {
      setBurst({ square: (trap ?? destroyed)!.square, card: trap?.card, key: seq });
    }
  }, [session.events.seq]);

  const myTurn = canAct && pub.phase === 'play';
  const moves = useMemo(() => (myTurn ? legalMoves(view) : []), [view.pub, own, myTurn]);
  const ctx = { pub, color: viewer, own, choice: targeting?.choice };
  const aiming = targeting !== null && !targeting.blocked;
  const options = aiming && CARDS[targeting.card].options ? CARDS[targeting.card].options!(ctx, targeting.picked) : [];
  const targets = new Set(aiming ? options : moves.filter((m) => m.from === selected).map((m) => m.to));

  const playCard = (card: CardId, picked: Square[], choice?: PieceType) => {
    session.submit(cardAction(view, card, picked, choice));
    setTargeting(null);
  };

  const tryMove = (from: Square, to: Square) => {
    const found = moves.filter((m) => m.from === from && m.to === to);
    if (found.length === 0) return false;
    if (found.length > 1) setPromotion(found[0]);
    else session.submit({ type: 'move', from, to });
    setSelected(null);
    return true;
  };

  const pick = (s: Square) => {
    if (targeting && aiming) {
      if (!options.includes(s)) return;
      const picked = [...targeting.picked, s];
      if (picked.length === CARDS[targeting.card].prompts.length) playCard(targeting.card, picked, targeting.choice);
      else setTargeting({ ...targeting, picked });
      return;
    }
    setTargeting(null);
    if (selected !== null && tryMove(selected, s)) return;
    setSelected(moves.some((m) => m.from === s) && selected !== s ? s : null);
  };

  const selectCard = (card: CardId, index: number) => {
    setSelected(null);
    if (targeting?.index === index) return setTargeting(null);
    const choices = CARDS[card].choices?.({ pub, color: viewer, own });
    const blocked = !myTurn || pub.cardPlayed || !isPlayable(CARDS[card], { pub, color: viewer, own });
    setTargeting({ card, index, picked: [], choice: choices?.[0], blocked });
  };

  // What the board should show.
  const live = pub.effects.filter((e) => e.until >= pub.ply);
  const meteorPreview = targeting?.card === 'meteor' && hover !== null ? meteorArea(hover) : [];
  const danger = (['w', 'b'] as const).filter((c) => pub.phase !== 'over' && inDanger(pub, c)).map((c) => kingSquare(pub.board, c));
  const traps = (own?.traps ?? []).flatMap((t) => {
    const square = t.pieceId !== undefined ? findPiece(pub.board, t.pieceId) : t.square!;
    return square >= 0 ? [{ square, card: t.card }] : [];
  });

  const hand = own?.hand ?? [];
  const inCheck = myTurn && inDanger(pub, viewer);
  const trapped = inCheck && moves.some((m) => !isSafeMove(pub, viewer, m));

  const status = (() => {
    if (pub.phase === 'over') return resultText(session).title;
    if (targeting && aiming) {
      const def = CARDS[targeting.card];
      return def.prompts[targeting.picked.length] ?? `Play ${def.name}?`;
    }
    if (pub.phase === 'respond') return 'Checking for traps…';
    if (pub.phase === 'draft') return pub.draftFor === viewer ? 'Choose a card' : `${session.names[pub.draftFor!]} is choosing a card`;
    if (!canAct) return `${session.names[toMove(pub)]} to move`;
    if (trapped) return 'Nothing can save your king. Make any move.';
    if (inCheck && moves.length === 0) return 'Your king is under attack. Play a card to save it.';
    if (inCheck) return 'Your king is under attack';
    if (pub.movesLeft === 2) return 'Your turn: two moves';
    return pub.cardPlayed ? 'Card played. Now move.' : 'Your turn';
  })();

  const drafting = pub.phase === 'draft' && pub.draftFor === viewer && canAct ? own?.offer : null;
  const full = hand.length >= HAND_LIMIT;
  const untilDraft = 5 - (pub.turnsTaken[viewer] % 5);
  const choices = targeting ? CARDS[targeting.card].choices?.({ pub, color: viewer, own }) : undefined;

  return (
    <main className="game">
      <div className="table">
        <Player session={session} color={other(viewer)} />
        <div className="board-wrap">
          <Board
            // A flip remounts the board, so pieces don't all slide across it.
            key={viewer}
            board={pub.board}
            flipped={viewer === 'b'}
            movable={new Set(moves.map((m) => m.from))}
            selected={aiming ? (targeting.picked[0] ?? null) : selected}
            targets={targets}
            targeting={aiming}
            lastMove={pub.lastMove}
            danger={danger}
            meteor={[...live.flatMap((e) => (e.kind === 'meteor' ? e.squares : [])), ...meteorPreview]}
            barricades={live.flatMap((e) => (e.kind === 'barricade' ? [e.square] : []))}
            frozen={effectIds(pub, 'frozen')}
            shielded={new Set([...effectIds(pub, 'shield')].filter((id) => {
              const s = findPiece(pub.board, id);
              return s >= 0 && hasEffect(pub, 'shield', id, nextPlyOf(pub.ply, other(pub.board[s]!.color)));
            }))}
            costumed={effectIds(pub, 'horse')}
            traps={traps}
            burst={burst}
            onPick={pick}
            onDrop={(from, to) => void tryMove(from, to)}
            onHover={setHover}
          />

          {promotion && (
            <div className="overlay">
              <div className="sheet">
                <h2>Promote to</h2>
                <div className="promos">
                  {(['q', 'r', 'b', 'n'] as const).map((type) => (
                    <button key={type} onClick={() => session.submit({ type: 'move', from: promotion.from, to: promotion.to, promo: type })} aria-label={PIECE_NAMES[type]}>
                      <img src={pieceImage(viewer, type)} alt="" />
                    </button>
                  ))}
                </div>
                <button className="quiet" onClick={() => setPromotion(null)}>Cancel</button>
              </div>
            </div>
          )}

          {drafting && (
            <div className="overlay">
              <div className="sheet draft">
                <h2>{full && replace === null ? 'Your hand is full' : 'Keep one card'}</h2>
                {full && (
                  <>
                    <p>{replace === null ? 'Pick a card to throw away, or skip.' : 'Now pick the new card.'}</p>
                    <div className="discard">
                      {hand.map((card, i) => (
                        <button key={i} className={replace === i ? 'chosen' : ''} aria-pressed={replace === i} onClick={() => setReplace(i)}>
                          {CARDS[card].name}
                        </button>
                      ))}
                    </div>
                  </>
                )}
                <div className="cards">
                  {drafting.map((card, i) => (
                    <CardView
                      key={card}
                      card={card}
                      disabled={full && replace === null}
                      onClick={() => session.submit({ type: 'draft', color: viewer, keep: i, replace: replace ?? undefined })}
                    />
                  ))}
                </div>
                <button className="quiet" onClick={() => session.submit({ type: 'draft', color: viewer, keep: null })}>Skip</button>
              </div>
            </div>
          )}

          {session.curtain && (
            <div className="overlay solid">
              <div className="sheet">
                <h2>Pass to {session.curtain.name}</h2>
                <p>Hands and traps stay hidden until you're ready.</p>
                <button className="primary" onClick={session.curtain.lift}>I'm {session.curtain.name}</button>
              </div>
            </div>
          )}
        </div>
        <Player session={session} color={viewer} />
      </div>

      <aside className="panel">
        <button className="brand" onClick={session.leave}>
          <Logo size={28} />
          <span>Ilegal Chess</span>
        </button>

        <p className={`status${inCheck ? ' alarm' : ''}`} role="status">{status}</p>

        {pub.result && (
          <div className="result">
            <p>{resultText(session).detail}</p>
            <div className="row">
              {session.rematch && (
                <button className="primary" disabled={session.rematch.disabled} onClick={session.rematch.request}>{session.rematch.label}</button>
              )}
              <button onClick={session.leave}>Main menu</button>
            </div>
          </div>
        )}

        {session.notice && (
          <div className="notice">
            <p>{session.notice.text}</p>
            {session.notice.action && <button onClick={session.notice.action.run}>{session.notice.action.label}</button>}
          </div>
        )}

        {session.draw?.status === 'received' && !pub.result && (
          <div className="notice">
            <p>Your opponent offers a draw.</p>
            <div className="row">
              <button className="primary" onClick={() => session.draw!.answer(true)}>Accept draw</button>
              <button onClick={() => session.draw!.answer(false)}>Keep playing</button>
            </div>
          </div>
        )}

        <section className="hand" aria-label="Your cards">
          <h2>Your cards</h2>
          {hand.length === 0 ? (
            <p className="empty">
              {pub.result ? 'No cards left in hand.' : `Your next card comes in ${untilDraft} ${untilDraft === 1 ? 'move' : 'moves'}.`}
            </p>
          ) : (
            <div className="cards">
              {hand.map((card, i) => (
                <CardView
                  key={`${card}${i}`}
                  card={card}
                  compact
                  selected={targeting?.index === i}
                  unplayable={!myTurn || pub.cardPlayed || !isPlayable(CARDS[card], { pub, color: viewer, own })}
                  onClick={() => selectCard(card, i)}
                />
              ))}
            </div>
          )}
          {targeting && (
            <div className="targeting-bar">
              <p>{CARDS[targeting.card].text}</p>
              {targeting.blocked && <p className="empty">You can't play this right now.</p>}
              {choices && aiming && (
                <div className="row">
                  {choices.map((type) => (
                    <button
                      key={type}
                      className={`choice${targeting.choice === type ? ' chosen' : ''}`}
                      aria-pressed={targeting.choice === type}
                      aria-label={PIECE_NAMES[type]}
                      onClick={() => setTargeting({ ...targeting, choice: type, picked: [] })}
                    >
                      <img src={pieceImage(viewer, type)} alt="" />
                    </button>
                  ))}
                </div>
              )}
              <div className="row">
                {aiming && CARDS[targeting.card].prompts.length === 0 && (
                  <button className="primary" onClick={() => playCard(targeting.card, [])}>Play {CARDS[targeting.card].name}</button>
                )}
                <button onClick={() => setTargeting(null)}>{aiming ? 'Cancel' : 'Close'}</button>
              </div>
            </div>
          )}
        </section>

        <div className="actions">
          {!pub.result && (
            <>
              {session.draw && (
                <button disabled={session.draw.status === 'sent'} onClick={session.draw.offer}>
                  {session.draw.status === 'sent' ? 'Draw offered' : 'Offer draw'}
                </button>
              )}
              {confirmResign ? (
                <button className="danger-button" onClick={session.resign}>Yes, resign</button>
              ) : (
                <button disabled={session.curtain !== undefined} onClick={() => setConfirmResign(true)}>Resign</button>
              )}
            </>
          )}
          <button
            aria-pressed={!muted}
            onClick={() => {
              setMuted(!muted);
              setMutedState(!muted);
            }}
          >
            Sound {muted ? 'off' : 'on'}
          </button>
        </div>
      </aside>
    </main>
  );
}
