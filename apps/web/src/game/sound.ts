// Sound effects through the Web Audio API. Card handling (draws, auto-arrange) uses
// recorded samples from Kenney's Casino Audio pack (CC0, see src/sounds/CREDITS.md); the rest is
// synthesized, a few lines each to tune. Until the samples have loaded (or if they fail to),
// the synthesized version plays instead. Silent where there is no AudioContext (tests, old
// browsers). Whether sound is on is a per-device preference kept in localStorage.

import { readStored, writeStored } from './localKeys.ts';
import arrange from '../sounds/arrange.mp3';
import draw from '../sounds/draw.mp3';

export type SoundName = 'drawStock' | 'drawOpen' | 'discard' | 'arrange' | 'arrangeNone' | 'wild' | 'declare' | 'wrong' | 'drop' | 'shuffle' | 'turn' | 'dealWon' | 'dealLost' | 'gameWon' | 'gameOver';

const KEY = 'sound';

export function soundEnabled(): boolean {
  try {
    return readStored(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setSoundEnabled(on: boolean): void {
  try {
    writeStored(KEY, on ? 'on' : 'off');
  } catch {
    // storage blocked: the switch still works for this visit
  }
  listeners.forEach((l) => l());
}

const listeners = new Set<() => void>();
export const onSoundSetting = (listener: () => void) => {
  listeners.add(listener);
  return () => listeners.delete(listener);
};

let ctx: AudioContext | null = null;
let noise: AudioBuffer | null = null;

/** Recorded samples: several takes of a sound are picked at random so repeats don't sound mechanical. */
const SAMPLES: Partial<Record<SoundName, { urls: string[]; gain: number }>> = {
  drawStock: { urls: [draw], gain: 0.8 },
  drawOpen: { urls: [draw], gain: 0.8 },
  arrange: { urls: [arrange], gain: 0.6 },
};
const buffers = new Map<SoundName, AudioBuffer[]>();

/** Fetch and decode the samples once, in the background; sounds fall back to synthesis until then. */
function loadSamples(c: AudioContext): void {
  for (const [name, { urls }] of Object.entries(SAMPLES) as [SoundName, { urls: string[] }][]) {
    Promise.all(urls.map((u) => fetch(u).then((r) => r.arrayBuffer()).then((b) => c.decodeAudioData(b))))
      .then((decoded) => buffers.set(name, decoded))
      .catch(() => {}); // offline or blocked: keep the synthesized sound
  }
}

function playSample(c: AudioContext, at: number, name: SoundName): boolean {
  const takes = buffers.get(name);
  if (!takes?.length) return false;
  const src = c.createBufferSource();
  src.buffer = takes[Math.floor(Math.random() * takes.length)]!;
  const env = c.createGain();
  env.gain.value = SAMPLES[name]!.gain;
  src.connect(env).connect(c.destination);
  src.start(at);
  return true;
}

function audio(): AudioContext | null {
  if (ctx) return ctx;
  const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
  if (!Ctor) return null;
  ctx = new Ctor();
  // Half a second of white noise, reused for card sounds.
  noise = ctx.createBuffer(1, ctx.sampleRate / 2, ctx.sampleRate);
  const data = noise.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  loadSamples(ctx);
  return ctx;
}

/** Browsers start audio suspended until the page gets a click, tap or key press; call from one. */
export function unlockAudio(): void {
  // iOS mutes Web Audio with the ring/silent switch unless the page asks to play like media.
  const session = (navigator as { audioSession?: { type: string } }).audioSession;
  if (session) session.type = 'playback';
  const c = audio();
  if (c && c.state !== 'running') void c.resume().catch(() => {});
}

/**
 * Keep trying to unlock on each gesture until audio runs, and again after iOS suspends it
 * (switching apps, a phone call). A touch only counts as a gesture when it ends, so
 * pointerdown alone never unlocks audio on phones.
 */
export function installAudioUnlock(): void {
  const events = ['pointerup', 'touchend', 'click', 'keydown'] as const;
  const onGesture = () => {
    unlockAudio();
    if (ctx?.state === 'running') events.forEach((e) => removeEventListener(e, onGesture, true));
  };
  const listen = () => events.forEach((e) => addEventListener(e, onGesture, true));
  listen();
  // Coming back to the tab or window: wake audio straight away (allowed once the page has had a
  // gesture), so the next move isn't silent; if that isn't allowed, the next gesture does it.
  const wake = () => {
    if (document.visibilityState !== 'visible' || !ctx || ctx.state === 'running') return;
    void ctx.resume().catch(() => {});
    listen();
  };
  document.addEventListener('visibilitychange', wake);
  addEventListener('focus', wake);
}

/**
 * A burst of filtered noise: the rustle or snap of a card. With `sweepTo` the filter glides
 * from `freq` to it, and with a longer `attack` the sound swells in: a card sliding over felt.
 */
function swish(
  c: AudioContext,
  at: number,
  { freq, q, length, gain, sweepTo, attack = 0.005 }: { freq: number; q: number; length: number; gain: number; sweepTo?: number; attack?: number },
) {
  const src = c.createBufferSource();
  src.buffer = noise;
  const filter = c.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.setValueAtTime(freq, at);
  if (sweepTo) filter.frequency.exponentialRampToValueAtTime(sweepTo, at + length);
  filter.Q.value = q;
  const env = c.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + attack);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  src.connect(filter).connect(env).connect(c.destination);
  src.start(at);
  src.stop(at + length + 0.02);
}

/** A soft tone with a quick attack and a decay, like a bell or marimba note. */
function tone(c: AudioContext, at: number, freq: number, { length = 0.35, gain = 0.12, type = 'sine' as OscillatorType } = {}) {
  const osc = c.createOscillator();
  osc.type = type;
  osc.frequency.value = freq;
  const env = c.createGain();
  env.gain.setValueAtTime(0, at);
  env.gain.linearRampToValueAtTime(gain, at + 0.01);
  env.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(env).connect(c.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

const NOTE = { C5: 523.25, D5: 587.33, E5: 659.25, G5: 783.99, A5: 880, C6: 1046.5, E6: 1318.5, G4: 392, E4: 329.63, C4: 261.63, A3: 220 };

const RECIPES: Record<SoundName, (c: AudioContext, t: number) => void> = {
  // Synthesized fallbacks for the sampled sounds below. Drawing: a short, low brush as the card comes off the pile (no airy swoosh), then the flip:
  // two crisp ticks, the main part of the sound. The stock card brushes a little longer,
  // since it's pulled from under the deck.
  drawStock: (c, t) => {
    swish(c, t, { freq: 500, sweepTo: 800, q: 1.2, length: 0.1, gain: 0.12, attack: 0.03 });
    swish(c, t + 0.09, { freq: 3000, q: 3, length: 0.025, gain: 0.3 });
    swish(c, t + 0.12, { freq: 2000, q: 2.5, length: 0.035, gain: 0.22 });
  },
  drawOpen: (c, t) => {
    swish(c, t, { freq: 600, sweepTo: 900, q: 1.2, length: 0.07, gain: 0.1, attack: 0.02 });
    swish(c, t + 0.06, { freq: 3200, q: 3, length: 0.025, gain: 0.28 });
    swish(c, t + 0.09, { freq: 2200, q: 2.5, length: 0.035, gain: 0.2 });
  },
  discard: (c, t) => {
    swish(c, t, { freq: 1800, q: 1.2, length: 0.07, gain: 0.35 });
    swish(c, t + 0.01, { freq: 400, q: 2, length: 0.05, gain: 0.25 });
  },
  // Auto-arrange when the hand is already arranged: one soft, dull tap, so the press is acknowledged.
  arrangeNone: (c, t) => swish(c, t, { freq: 600, q: 1.5, length: 0.05, gain: 0.15 }),
  // Auto-arrange: cards tapped into neat piles, quieter and shorter than a shuffle.
  arrange: (c, t) => {
    for (let i = 0; i < 4; i++) swish(c, t + i * 0.05, { freq: 1500 + (i % 2) * 500, q: 2, length: 0.03, gain: 0.12 });
  },
  wild: (c, t) => [NOTE.E5, NOTE.G5, NOTE.C6, NOTE.E6].forEach((f, i) => tone(c, t + i * 0.06, f, { length: 0.5, gain: 0.07, type: 'triangle' })),
  declare: (c, t) => [NOTE.C5, NOTE.E5, NOTE.G5].forEach((f, i) => tone(c, t + i * 0.09, f, { length: 0.45, gain: 0.12 })),
  wrong: (c, t) => [NOTE.E4, NOTE.C4].forEach((f, i) => tone(c, t + i * 0.18, f, { length: 0.35, gain: 0.1, type: 'square' })),
  drop: (c, t) => tone(c, t, NOTE.A3, { length: 0.3, gain: 0.14, type: 'triangle' }),
  shuffle: (c, t) => {
    for (let i = 0; i < 9; i++) swish(c, t + i * 0.035, { freq: 2200 + (i % 3) * 400, q: 1, length: 0.05, gain: 0.16 });
  },
  turn: (c, t) => tone(c, t, NOTE.A5, { length: 0.25, gain: 0.06 }),
  dealWon: (c, t) => [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6].forEach((f, i) => tone(c, t + i * 0.1, f, { length: 0.5, gain: 0.12 })),
  dealLost: (c, t) => [NOTE.G4, NOTE.E4].forEach((f, i) => tone(c, t + i * 0.15, f, { length: 0.4, gain: 0.08 })),
  gameWon: (c, t) => {
    [NOTE.C5, NOTE.E5, NOTE.G5, NOTE.C6].forEach((f, i) => tone(c, t + i * 0.12, f, { length: 0.6, gain: 0.12, type: 'triangle' }));
    [NOTE.C5, NOTE.E5, NOTE.G5].forEach((f) => tone(c, t + 0.6, f, { length: 1.1, gain: 0.08 }));
  },
  gameOver: (c, t) => [NOTE.E5, NOTE.D5, NOTE.C5].forEach((f, i) => tone(c, t + i * 0.16, f, { length: 0.5, gain: 0.08 })),
};

/** A sound that waits longer than this for audio to wake up is dropped: the moment has passed. */
const RESUME_GRACE_MS = 400;

export function playSound(name: SoundName): void {
  if (!soundEnabled()) return;
  const c = audio();
  if (!c) return;
  const start = () => {
    const at = c.currentTime + 0.01;
    if (!playSample(c, at, name)) RECIPES[name](c, at);
  };
  if (c.state === 'running') return start();
  // Suspended: after switching tabs or apps, a device change, or a phone call ('interrupted' on iOS).
  // The click that caused this move may already be waking it, so try, and play if it wakes quickly.
  // Before the page's first gesture it stays locked and the sound is dropped.
  const asked = performance.now();
  c.resume()
    .then(() => {
      if (c.state === 'running' && performance.now() - asked < RESUME_GRACE_MS) start();
    })
    .catch(() => {});
}
