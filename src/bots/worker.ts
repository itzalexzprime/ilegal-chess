import { chooseAction } from './bot';
import type { Request, Response } from './client';

self.onmessage = (event: MessageEvent<Request>) => {
  const { id, state, color, level } = event.data;
  const response: Response = { id, action: chooseAction(state, color, level) };
  self.postMessage(response);
};
