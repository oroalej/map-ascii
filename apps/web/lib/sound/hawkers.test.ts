// @vitest-environment node
import { expect, it } from 'vitest';
import { SOUND_RATE, synthesize, type SoundName } from './synth';
import { takesOf } from './takes';

const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
const part = (x: Float32Array, from: number, to: number) =>
  x.slice(Math.round(from * SOUND_RATE), Math.round(to * SOUND_RATE));

/** The note that is sung at `time`, Hz: the shortest delay after which the sound is like itself. */
function note(x: Float32Array, time: number): number {
  const w = part(x, time, time + 0.05);
  const like = Array.from({ length: Math.floor(SOUND_RATE / 110) }, (_, lag) => {
    let sum = 0;
    for (let i = lag; i < w.length; i++) sum += w[i]! * w[i - lag]!;
    return sum / (w.length - lag);
  });
  const from = Math.floor(SOUND_RATE / 420);
  const most = Math.max(...like.slice(from));
  const lag = like.findIndex(
    (v, i) => i >= from && v > 0.85 * most && v >= like[i - 1]! && v >= (like[i + 1] ?? 0),
  );
  return SOUND_RATE / lag;
}
const takes = (name: SoundName) =>
  Array.from({ length: takesOf(name) }, (_, take) => synthesize(name, take));
/** How bright it is: the frequency that carries the average energy, Hz. */
const register = (x: Float32Array) =>
  (Math.asin(Math.min(1, rms(x.map((v, i) => v - (x[i - 1] ?? 0))) / (2 * rms(x)))) * SOUND_RATE) /
  Math.PI;

it('sings a call: a short syllable, then a long one that rises and falls', () => {
  const calls = takes('shout:ta-ho');
  expect(calls).toHaveLength(3);
  for (const x of calls) {
    const [short, early, top, late] = [0.12, 0.34, 0.72, 1.4].map((time) => note(x, time));
    expect(early).toBeGreaterThan(short! * 1.02);
    expect(top).toBeGreaterThan(early! * 1.1);
    expect(late).toBeLessThan(top! * 0.88);
    // An "h" parts the two, and the long one goes on for over a second.
    const loud = rms(part(x, 0.1, 0.2));
    expect(rms(part(x, 0.26, 0.3))).toBeLessThan(0.8 * loud);
    expect(rms(part(x, 1.2, 1.3))).toBeGreaterThan(0.5 * loud);
    // The mouth is wide open for the "a", and round for the "o".
    expect(register(part(x, 0.12, 0.2))).toBeGreaterThan(1.15 * register(part(x, 0.6, 0.9)));
    expect(register(x)).toBeLessThan(900);
  }
  const voices = calls.map((x) => note(x, 0.72)).sort((a, b) => a - b);
  voices.slice(1).forEach((top, i) => expect(top).toBeGreaterThan(1.1 * voices[i]!));
});

it('calls out whatever a pack spells', () => {
  const [ho, lut, open, round, four] = ['ta-ho', 'ba-lut', 'a', 'u', 'pa-ni-de-sal'].map((words) =>
    synthesize(`shout:${words}`),
  ) as [Float32Array, Float32Array, Float32Array, Float32Array, Float32Array];
  expect(lut).not.toEqual(ho);
  expect(open.length).toBeLessThan(ho.length);
  // It is the vowel that is heard.
  expect(register(open)).toBeGreaterThan(1.3 * register(round));
  for (const x of [lut, open, round, four]) {
    expect(x.every(Number.isFinite)).toBe(true);
    expect(x.length / SOUND_RATE).toBeLessThan(2.5);
  }
});

it('serves softly, with a hum of joy', () => {
  for (const x of takes('scoop')) expect(register(x)).toBeLessThan(900);
  for (const x of takes('mm')) {
    expect(note(x, 0.24)).toBeGreaterThan(1.1 * note(x, 0.45));
    expect(register(x)).toBeLessThan(500);
  }
});
