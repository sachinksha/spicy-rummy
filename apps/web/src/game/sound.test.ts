import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

/** A stand-in AudioContext that starts suspended and records what gets played. */
class FakeContext {
  static last: FakeContext;
  state: 'suspended' | 'running' = 'suspended';
  currentTime = 0;
  sampleRate = 8000;
  played = 0;
  resume = vi.fn<() => Promise<void>>(() => Promise.resolve());
  constructor() {
    FakeContext.last = this;
  }
  createBuffer = () => ({ getChannelData: () => new Float32Array(10) });
  createBufferSource = () => ({ connect: (n: unknown) => n, start: () => this.played++, stop: () => {} });
  createBiquadFilter = () => ({ frequency: { value: 0, setValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, Q: { value: 0 }, type: '', connect: (n: unknown) => n });
  createOscillator = () => ({ frequency: { value: 0 }, type: '', connect: (n: unknown) => n, start: () => this.played++, stop: () => {} });
  createGain = () => ({ gain: { value: 0, setValueAtTime: () => {}, linearRampToValueAtTime: () => {}, exponentialRampToValueAtTime: () => {} }, connect: (n: unknown) => n });
  decodeAudioData = () => Promise.reject(new Error('no samples in tests'));
  destination = {};
}

describe('playSound after audio was suspended', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubGlobal('AudioContext', FakeContext);
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));
  });
  afterEach(() => vi.unstubAllGlobals());

  it('wakes the audio and plays the sound when it wakes quickly', async () => {
    const { playSound } = await import('./sound.ts');
    playSound('discard');
    const c = FakeContext.last;
    expect(c.resume).toHaveBeenCalled();
    c.state = 'running';
    await Promise.resolve();
    await Promise.resolve();
    expect(c.played).toBeGreaterThan(0);
  });

  it('drops the sound when audio stays locked', async () => {
    const { playSound } = await import('./sound.ts');
    playSound('discard');
    await Promise.resolve();
    await Promise.resolve();
    expect(FakeContext.last.played).toBe(0);
  });
});
