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

it('sings a call that is drawn out lower, slower and longer than any other, and as softly', () => {
  const [brisk, lonely] = [takes('shout:ta-ho'), takes('shout:ba-luuut')];
  /** For how long it is sung, s: it stays over a third of its loudest. */
  const sung = (x: Float32Array) => {
    const loud = Array.from({ length: Math.floor((20 * x.length) / SOUND_RATE) }, (_, i) =>
      rms(part(x, i / 20, (i + 1) / 20)),
    );
    const least = Math.max(...loud) / 3;
    const at = loud.flatMap((v, i) => (v > least ? [i] : []));
    return (at.at(-1)! - at[0]! + 1) / 20;
  };
  const highest = (x: Float32Array, times: number[]) => Math.max(...times.map((t) => note(x, t)));
  // The lowest voice of the one against the highest of the other.
  const top = Math.max(...lonely.map((x) => highest(x, [0.2, 0.7, 1.2, 1.7, 2.2])));
  for (const x of brisk) expect(highest(x, [0.6, 0.8, 1])).toBeGreaterThan(1.15 * top);
  expect(Math.min(...lonely.map(sung))).toBeGreaterThan(1.35 * Math.max(...brisk.map(sung)));
  for (const x of lonely) {
    // The long syllable rises a little and falls away to the deepest note.
    const [early, high, late] = [0.62, 1.2, 2.35].map((time) => note(x, time));
    expect(high).toBeGreaterThan(1.05 * early!);
    expect(late).toBeLessThan(0.85 * high!);
    // Neither hiss nor rattle.
    expect(register(x)).toBeLessThan(700);
    expect(x.length / SOUND_RATE).toBeLessThan(4.2);
  }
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

it('swings the bell twice or three times for a click, there and back', () => {
  /** How often it begins to ring: the clapper's high notes are gone in no time. */
  const swings = (x: Float32Array) => {
    const loud = Array.from({ length: 60 }, (_, i) => {
      const ring = part(x, i / 40, (i + 1) / 40);
      return rms(ring.map((v, k) => v - 2 * (ring[k - 1] ?? v) + (ring[k - 2] ?? v)));
    });
    return loud.filter((v, i) => v > 0.09 && loud.slice(Math.max(0, i - 5), i).every((w) => w < 0.09)).length; // prettier-ignore
  };
  // By itself it goes on and on, or rings in bouts.
  expect(takes('vendorBell').map(swings)).toEqual([1, 3, 2, 3]);
});

it('serves softly, with a hum of joy', () => {
  for (const name of ['scoop', 'crack'] as const)
    for (const x of takes(name)) expect(register(x), name).toBeLessThan(900);
  // Two taps on the shell, over in a moment.
  for (const x of takes('crack')) {
    const [tap, between, gives] = [0.01, 0.1, 0.16].map((t) => rms(part(x, t, t + 0.04)));
    expect(Math.min(tap!, gives!)).toBeGreaterThan(5 * between!);
    expect(rms(part(x, 0.28, 0.35))).toBeLessThan(0.05 * gives!);
  }
  for (const x of takes('mm')) {
    expect(note(x, 0.24)).toBeGreaterThan(1.1 * note(x, 0.45));
    expect(register(x)).toBeLessThan(500);
  }
});
