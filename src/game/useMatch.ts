/** A game that lives entirely on this device: against a bot, or two players sharing a screen. */
import { useCallback, useEffect, useState } from 'react';
import { apply, newGame, other, redact, rollOffer } from '../engine';
import type { Action, Color, GameEvent, GameState } from '../engine';
import { chooseInWorker, type Level } from '../bots/client';
import { automaticAction, cryptoRandom, decider, type Session } from './session';

export type LocalSetup =
  | { mode: 'bot'; level: Level; color: Color; nickname: string }
  | { mode: 'hotseat' };

const LEVEL_NAMES: Record<Level, string> = { easy: 'Easy bot', medium: 'Medium bot', hard: 'Hard bot' };

/** Rolls the cards a drafting player gets to see. */
function withOffer(state: GameState): GameState {
  const color = state.pub.draftFor;
  if (state.pub.phase !== 'draft' || !color || state.priv[color]!.offer) return state;
  return { pub: state.pub, priv: { ...state.priv, [color]: { ...state.priv[color]!, offer: rollOffer(cryptoRandom) } } };
}

export function useMatch(setup: LocalSetup, leave: () => void): Session {
  const [game, setGame] = useState(() => ({ state: newGame(), seq: 0, events: [] as GameEvent[], round: 0 }));
  const [seenBy, setSeenBy] = useState<Color | null>(setup.mode === 'hotseat' ? 'w' : null);
  // In bot games the colours swap on every rematch.
  const myColor: Color | null = setup.mode === 'bot' ? (game.round % 2 === 0 ? setup.color : other(setup.color)) : null;
  const bot: Color | null = myColor ? other(myColor) : null;

  const submit = useCallback((action: Action) => {
    setGame((g) => {
      try {
        const { state, events } = apply(g.state, action);
        return { ...g, state: withOffer(state), events, seq: g.seq + 1 };
      } catch (error) {
        console.error(error);
        return g;
      }
    });
  }, []);

  const { state } = game;

  useEffect(() => {
    if (state.pub.phase === 'over') return;
    const auto = automaticAction(state, ['w', 'b']);
    if (auto) {
      // A short pause so a piece visibly lands before a trap goes off.
      const timer = setTimeout(() => submit(auto), 220);
      return () => clearTimeout(timer);
    }
    if (!bot || setup.mode !== 'bot' || decider(state) !== bot) return;
    let cancelled = false;
    const started = performance.now();
    let timer: ReturnType<typeof setTimeout>;
    chooseInWorker(redact(state, bot), bot, setup.level).then((action) => {
      if (cancelled) return;
      timer = setTimeout(() => submit(action), Math.max(0, 450 - (performance.now() - started)));
    });
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [state, bot, setup, submit]);

  const hotseatViewer = decider(state);
  const viewer: Color = myColor ?? (state.pub.phase === 'over' ? (seenBy ?? 'w') : hotseatViewer);

  const { handCount, armed, phase } = state.pub;
  // A placed trap leaves the hand but is still a secret.
  const hasSecrets = handCount.w + handCount.b + armed.w.length + armed.b.length > 0 || phase === 'draft';
  const needsCurtain =
    setup.mode === 'hotseat' && state.pub.phase !== 'over' && state.pub.phase !== 'respond' && seenBy !== viewer && hasSecrets;

  const names: Record<Color, string> =
    setup.mode === 'bot'
      ? myColor === 'w'
        ? { w: setup.nickname, b: LEVEL_NAMES[setup.level] }
        : { w: LEVEL_NAMES[setup.level], b: setup.nickname }
      : { w: 'White', b: 'Black' };

  return {
    view: needsCurtain ? { pub: state.pub, priv: {} } : redact(state, viewer),
    viewer,
    names,
    events: { seq: game.seq, list: game.events },
    canAct: state.pub.phase !== 'over' && !needsCurtain && decider(state) === viewer,
    submit,
    resign: () => submit({ type: 'resign', color: viewer }),
    leave,
    curtain: needsCurtain ? { name: names[viewer], lift: () => setSeenBy(viewer) } : undefined,
    draw:
      setup.mode === 'hotseat'
        ? { status: 'none', offer: () => submit({ type: 'agreeDraw' }), answer: () => {} }
        : undefined,
    rematch: {
      label: 'Rematch',
      request: () => {
        setSeenBy(setup.mode === 'hotseat' ? 'w' : null);
        setGame((g) => ({ state: newGame(), seq: g.seq + 1, events: [], round: g.round + 1 }));
      },
    },
  };
}
