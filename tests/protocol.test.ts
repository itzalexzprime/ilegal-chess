import { describe, expect, it } from 'vitest';
import { CARDS, cardAction, cardPlays, legalMoves, toMove } from '../src/engine';
import type { Action, Color } from '../src/engine';
import { BadMessage, audit, newRecords, randomHex, receive, seal, sha256, startMatch, withPrivate } from '../src/net/protocol';
import type { Entry, Keys, Match, Message, Records } from '../src/net/protocol';
import { automaticAction, decider } from '../src/game/session';

const colors = ['w', 'b'] as const;

/** Two players who only ever exchange messages, exactly as over the network. */
class Table {
  records: Record<Color, Records> = { w: newRecords(), b: newRecords() };
  nonces: Record<Color, string> = { w: randomHex(16), b: randomHex(16) };
  views: Record<Color, Match> = { w: withPrivate(startMatch(), ['w']), b: withPrivate(startMatch(), ['b']) };
  log: Entry[] = [];

  keys = (c: Color): Keys => ({ records: { [c]: this.records[c] }, nonces: this.nonces });

  async deliver(color: Color, message: Message) {
    const wire = JSON.parse(JSON.stringify(message)) as Message;
    for (const c of colors) this.views[c] = (await receive(this.views[c], color, wire, this.keys(c))).match;
    this.log.push({ color, message: wire });
  }

  async send(color: Color, action: Action) {
    await this.deliver(color, await seal(this.views[color], color, action, this.records[color]));
  }

  /** Whatever needs doing next: reactions, drafts, a card when possible, else a move. */
  async step(random: () => number) {
    const pick = <T>(list: T[]) => list[Math.floor(random() * list.length)];
    for (const c of colors) {
      const auto = automaticAction(this.views[c].state, [c]);
      if (auto) return this.send(c, auto);
    }
    const color = decider(this.views.w.state);
    const { state } = this.views[color];
    const own = state.priv[color]!;
    if (state.pub.phase === 'draft') {
      return this.send(color, { type: 'draft', color, keep: Math.floor(random() * 3), replace: Math.floor(random() * 3) });
    }
    expect(toMove(state.pub)).toBe(color);
    if (!state.pub.cardPlayed && own.hand.length > 0) {
      const id = pick(own.hand);
      const plays = [...cardPlays(CARDS[id], { pub: state.pub, color, own })];
      if (plays.length > 0 && (random() < 0.7 || legalMoves(state).length === 0)) {
        const play = pick(plays);
        return this.send(color, cardAction(state, id, play.targets, play.choice));
      }
    }
    const m = pick(legalMoves(state));
    return this.send(color, { type: 'move', from: m.from, to: m.to, promo: m.promo });
  }

  async playOut(seed: number, steps: number) {
    const random = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
    for (let i = 0; i < steps && this.views.w.state.pub.phase !== 'over'; i++) await this.step(random);
  }

  audit = async (c: Color) =>
    audit(this.log, c, this.records[c], await sha256(this.records[c].secret), this.nonces);
}

describe('online protocol', () => {
  it('keeps both sides in step and passes the audit', async () => {
    let traps = 0;
    for (let seed = 1; seed <= 12; seed++) {
      const table = new Table();
      await table.playOut(seed * 977, 220);
      expect(table.views.w.state.pub).toEqual(table.views.b.state.pub);
      expect(table.views.w.state.priv.b).toBeUndefined();
      expect(await table.audit('w')).toBeNull();
      expect(await table.audit('b')).toBeNull();
      traps += table.log.filter((e) => e.message.kind === 'action' && e.message.action.type === 'trap').length;
    }
    expect(traps).toBeGreaterThan(0);
  });

  it('never puts a hand or a trap’s location on the wire', async () => {
    const table = new Table();
    await table.playOut(5, 150);
    for (const { message } of table.log) {
      if (message.kind !== 'action') continue;
      if (message.action.type === 'trap') expect(Object.keys(message.action)).toEqual(['type', 'trapId']);
      if (message.action.type === 'draft') expect([0, null]).toContain(message.action.keep);
    }
  });

  it('rejects an illegal move and a move sent out of turn', async () => {
    const table = new Table();
    await expect(table.send('w', { type: 'move', from: 0, to: 63 })).rejects.toThrow(BadMessage);
    await expect(table.deliver('b', { kind: 'action', action: { type: 'move', from: 52, to: 36 } })).rejects.toThrow(BadMessage);
  });

  it('rejects a draw agreement nobody offered', async () => {
    const table = new Table();
    await expect(table.deliver('b', { kind: 'action', action: { type: 'agreeDraw' } })).rejects.toThrow(BadMessage);
    await table.deliver('w', { kind: 'offerDraw' });
    await table.deliver('b', { kind: 'action', action: { type: 'agreeDraw' } });
    expect(table.views.w.state.pub.result?.reason).toBe('agreed');
  });

  it('catches a card that was never drawn', async () => {
    const table = new Table();
    // Black's browser accepts it blind, because it cannot see White's hand...
    for (let i = 0; i < 10; i++) {
      const move = [['g1', 'f3'], ['g8', 'f6'], ['f3', 'g1'], ['f6', 'g8']][i % 4];
      const square = (n: string) => n.charCodeAt(0) - 97 + (Number(n[1]) - 1) * 8;
      if (table.views.w.state.pub.phase === 'draft') await table.send(table.views.w.state.pub.draftFor!, { type: 'draft', color: table.views.w.state.pub.draftFor!, keep: 0 });
      await table.send(toMove(table.views.w.state.pub), { type: 'move', from: square(move[0]), to: square(move[1]) });
    }
    await table.send('b', { type: 'draft', color: 'b', keep: null });
    const missing = table.views.w.state.priv.w!.hand[0] === 'meteor' ? 'teleport' : 'meteor';
    const fake: Message = {
      kind: 'action',
      action: missing === 'meteor' ? { type: 'card', card: 'meteor', targets: [18] } : { type: 'card', card: 'teleport', targets: [1, 18] },
    };
    table.views.b = (await receive(table.views.b, 'w', fake, table.keys('b'))).match;
    table.log.push({ color: 'w', message: fake });
    // ...but the reveal at the end exposes it.
    expect(await table.audit('w')).toMatch(/not in your hand/);
  });

  it('catches a changed secret', async () => {
    const table = new Table();
    const promised = await sha256(table.records.w.secret);
    expect(await audit([], 'w', newRecords(), promised, table.nonces)).toMatch(/secret/);
  });
});
