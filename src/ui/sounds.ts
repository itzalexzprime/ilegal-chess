/** Every sound is synthesised here, so there are no audio files or licences. */
import type { GameEvent } from '../engine';

let context: AudioContext | null = null;
let muted = localStorage.getItem('ilegal.muted') === '1';

export const isMuted = () => muted;
export function setMuted(value: boolean) {
  muted = value;
  localStorage.setItem('ilegal.muted', value ? '1' : '0');
}

function tone(at: number, from: number, to: number, length: number, type: OscillatorType, volume: number) {
  const ctx = context!;
  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  const start = ctx.currentTime + at;
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + length);
  gain.gain.setValueAtTime(volume, start);
  gain.gain.exponentialRampToValueAtTime(0.001, start + length);
  osc.connect(gain).connect(ctx.destination);
  osc.start(start);
  osc.stop(start + length);
}

/** A short filtered burst of noise: a wooden knock, or a bang when longer. */
function knock(at: number, frequency: number, length: number, volume: number) {
  const ctx = context!;
  const buffer = ctx.createBuffer(1, Math.ceil(ctx.sampleRate * length), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  const source = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const gain = ctx.createGain();
  filter.type = 'lowpass';
  filter.frequency.value = frequency;
  gain.gain.value = volume;
  source.buffer = buffer;
  source.connect(filter).connect(gain).connect(ctx.destination);
  source.start(ctx.currentTime + at);
}

export function playEvents(events: GameEvent[]) {
  if (muted || events.length === 0) return;
  context ??= new AudioContext();
  void context.resume();
  const has = (type: GameEvent['type']) => events.some((e) => e.type === type);
  if (has('card') || has('facedown')) {
    tone(0, 520, 780, 0.09, 'triangle', 0.18);
    tone(0.09, 780, 1040, 0.12, 'triangle', 0.14);
  }
  if (has('destroy')) {
    knock(0.02, 500, 0.45, 0.9);
    tone(0.02, 140, 45, 0.4, 'sawtooth', 0.2);
  } else if (has('trap')) {
    tone(0, 300, 90, 0.25, 'square', 0.12);
  } else if (has('capture')) {
    knock(0, 2400, 0.09, 0.9);
    knock(0.06, 900, 0.1, 0.7);
  } else if (has('move')) {
    knock(0, 1500, 0.07, 0.7);
  }
  if (has('check')) tone(0.12, 880, 870, 0.16, 'square', 0.08);
  if (has('end')) [392, 523, 659].forEach((f, i) => tone(0.2 + i * 0.13, f, f, 0.3, 'triangle', 0.16));
}
