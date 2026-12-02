/** Runs the bot in a Web Worker so thinking never freezes the board. */
import type { Action, Color, GameState } from '../engine';
import type { Level } from './bot';

export type { Level };
export interface Request {
  id: number;
  state: GameState;
  color: Color;
  level: Level;
}
export interface Response {
  id: number;
  action: Action;
}

let worker: Worker | null = null;
let nextId = 0;
const waiting = new Map<number, (action: Action) => void>();

export function chooseInWorker(state: GameState, color: Color, level: Level): Promise<Action> {
  if (!worker) {
    worker = new Worker(new URL('./worker.ts', import.meta.url), { type: 'module' });
    worker.onmessage = (event: MessageEvent<Response>) => {
      waiting.get(event.data.id)?.(event.data.action);
      waiting.delete(event.data.id);
    };
    worker.onerror = (event) => console.error('Bot worker failed:', event.message);
  }
  const id = ++nextId;
  return new Promise((resolve) => {
    waiting.set(id, resolve);
    worker!.postMessage({ id, state, color, level } satisfies Request);
  });
}
