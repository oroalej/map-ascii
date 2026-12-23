import { describe, expect, it } from 'vitest';
import { LOOP_NAMES, SHOT_NAMES, SOUND_RATE, synthesize, type SoundName } from './synth';

const NAMES: readonly SoundName[] = [...LOOP_NAMES, ...SHOT_NAMES];
const sounds = new Map(NAMES.map((name) => [name, synthesize(name)]));
const sound = (name: SoundName) => sounds.get(name)!;

const peak = (x: Float32Array) => x.reduce((max, v) => Math.max(max, Math.abs(v)), 0);
const mean = (x: Float32Array) => x.reduce((sum, v) => sum + v, 0) / x.length;
const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);

/** The frequency that carries the average energy, from the size of sample-to-sample steps. */
function pitchOfEnergy(x: Float32Array): number {
  const steps = x.map((v, i) => (i === 0 ? 0 : v - x[i - 1]!));
  return (Math.asin(Math.min(1, rms(steps) / (2 * rms(x)))) * SOUND_RATE) / Math.PI;
}

/** The level of one frequency over a stretch of a sound (a single DFT bin). */
function level(x: Float32Array, f: number, from: number, seconds: number): number {
  const start = Math.round(from * SOUND_RATE);
  const n = Math.round(seconds * SOUND_RATE);
  let re = 0;
  let im = 0;
  for (let i = 0; i < n; i++) {
    const v = x[start + i]! * (1 - Math.cos((2 * Math.PI * i) / n));
    re += v * Math.cos((2 * Math.PI * f * i) / SOUND_RATE);
    im += v * Math.sin((2 * Math.PI * f * i) / SOUND_RATE);
  }
  return Math.hypot(re, im) / n;
}

describe.each(NAMES)('%s', (name) => {
  it('is finite, centered and below full scale', () => {
    const x = sound(name);
    expect(x.every(Number.isFinite)).toBe(true);
    expect(peak(x)).toBeLessThanOrEqual(0.9);
    expect(Math.abs(mean(x))).toBeLessThan(0.002);
  });
});

describe.each(LOOP_NAMES)('loop %s', (name) => {
  it('lasts 3 to 6 seconds at the common loudness', () => {
    const x = sound(name);
    expect(x.length / SOUND_RATE).toBeGreaterThanOrEqual(3);
    expect(x.length / SOUND_RATE).toBeLessThanOrEqual(6);
    expect(rms(x)).toBeGreaterThan(0.1);
    expect(rms(x)).toBeLessThan(0.13);
  });

  it('wraps without a click', () => {
    const x = sound(name);
    const steps = x.map((v, i) => Math.abs(v - x.at(i - 1)!));
    const wrap = steps[0]!;
    expect(wrap).toBeLessThanOrEqual(steps.slice(1).sort()[Math.floor(x.length * 0.99)]!);
  });
});

describe.each(SHOT_NAMES)('shot %s', (name) => {
  it('rises from silence and dies away', () => {
    const x = sound(name);
    expect(x.length / SOUND_RATE).toBeGreaterThanOrEqual(0.15);
    expect(x.length / SOUND_RATE).toBeLessThanOrEqual(name === 'bell' ? 6 : 2.5);
    expect(peak(x)).toBeCloseTo(0.8, 5);
    expect(Math.abs(x[0]!)).toBeLessThan(0.02);
    expect(peak(x.slice(-64))).toBeLessThan(0.005);
  });
});

describe('synthesize', () => {
  it('builds the same samples every time', () => {
    for (const name of ['tricycle', 'bark'] as const) expect(synthesize(name)).toEqual(sound(name));
  });

  it('gives each sound its own register', () => {
    const register = (name: SoundName) => pitchOfEnergy(sound(name));
    expect(register('crickets')).toBeGreaterThan(4 * register('crowd'));
    expect(register('crickets')).toBeGreaterThan(2.5 * register('diesel'));
    expect(register('rain')).toBeGreaterThan(3 * register('train'));
    expect(register('chirp')).toBeGreaterThan(4 * register('coo'));
  });

  it('tunes the bell with a minor third over the prime', () => {
    const ring = (ratio: number) => level(sound('bell'), 233 * ratio, 0.5, 0.8);
    for (const partial of [0.5, 1, 1.19, 2]) expect(ring(partial)).toBeGreaterThan(5 * ring(1.35));
  });
});
