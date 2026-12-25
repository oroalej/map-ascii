// @vitest-environment node
import { describe, expect, it } from 'vitest';
import { SHOT_GAIN } from './mix';
import { SOUND_RATE, synthesize, type ShotName } from './synth';
import { takesOf } from './takes';

const takes = (name: ShotName) =>
  Array.from({ length: takesOf(name) }, (_, take) => synthesize(name, take));
const wallow = takes('wallow');
const snort = takes('snort');
const castNet = takes('castNet');
const haul = takes('haul');
const lap = takes('lap');

const rms = (x: Float32Array) => Math.sqrt(x.reduce((sum, v) => sum + v * v, 0) / x.length);
/** The sound between two moments, s. */
const during = (x: Float32Array, from: number, to: number) =>
  x.slice(Math.round(from * SOUND_RATE), Math.round(to * SOUND_RATE));
/** The frequency that carries the average energy, from the size of sample-to-sample steps. */
const register = (x: Float32Array) => {
  const steps = x.map((v, i) => (i === 0 ? 0 : v - x[i - 1]!));
  return (Math.asin(Math.min(1, rms(steps) / (2 * rms(x)))) * SOUND_RATE) / Math.PI;
};
/** The loudest tenth of a second of it. */
const loudest = (x: Float32Array) => {
  const n = SOUND_RATE / 10;
  return Math.max(
    ...Array.from({ length: Math.floor(x.length / n) }, (_, i) => rms(x.slice(i * n, i * n + n))),
  );
};
/** When so much of its energy is over, s. */
const over = (x: Float32Array, share: number) => {
  let left = share * x.reduce((sum, v) => sum + v * v, 0);
  return x.findIndex((v) => (left -= v * v) <= 0) / SOUND_RATE;
};
describe('the river', () => {
  it('never hisses: what is up there is drops', () => {
    for (const x of [...wallow, ...snort]) expect(register(x)).toBeLessThan(850);
    for (const x of [...haul, ...lap]) expect(register(x)).toBeLessThan(1000);
    const oar = Math.min(...takes('splash').map(register));
    for (const x of castNet) expect(register(x)).toBeLessThan(0.8 * oar);
  });

  it('starts and ends without a click', () => {
    for (const x of [...wallow, ...snort, ...castNet, ...haul, ...lap]) {
      // Nothing is there at once, not even the first weights of a net.
      expect(rms(during(x, 0, 0.004))).toBeLessThan(0.03);
      expect(rms(x.slice(-0.02 * SOUND_RATE))).toBeLessThan(0.003);
    }
  });

  it('is heavy where a carabao falls over, and closes after it', () => {
    for (const x of wallow) {
      expect(register(x)).toBeLessThan(0.7 * Math.min(...castNet.map(register)));
      const [falls, closes] = [rms(during(x, 0, 0.3)), rms(during(x, 0.4, 0.8))];
      expect(closes).toBeLessThan(0.7 * falls);
      expect(closes).toBeGreaterThan(0.15 * falls);
      expect(rms(during(x, 0.95, 1.1))).toBeLessThan(0.1 * falls);
    }
  });

  it('is over soon when it snorts, and no moo', () => {
    for (const x of snort) {
      expect(over(x, 0.9)).toBeLessThan(0.45);
      expect(over(x, 0.9)).toBeLessThan(0.5 * over(synthesize('moo'), 0.9));
    }
  });

  it('lands a net all at once, and patters after it', () => {
    for (const x of castNet) {
      expect(over(x, 0.75)).toBeLessThan(0.2);
      const [lands, patters] = [rms(during(x, 0.02, 0.17)), rms(during(x, 0.3, 0.6))];
      expect(patters).toBeLessThan(0.3 * lands);
      expect(patters).toBeGreaterThan(0.03 * lands);
    }
  });

  it('draws the net in hand over hand, with a rest between two pulls', () => {
    for (const x of haul) {
      const quiet = Array.from({ length: 30 }, (_, i) => rms(during(x, i * 0.03, i * 0.03 + 0.03)));
      const hears = quiet.map((level) => level > 0.35 * Math.max(...quiet));
      const pulls = hears.filter((heard, i) => heard && !hears[i - 1]).length;
      expect(pulls).toBeGreaterThanOrEqual(2);
      expect(over(x, 0.5)).toBeGreaterThan(0.15);
    }
  });

  it('comes ashore after a boat: it washes up slowly, and laps there a few times', () => {
    for (const x of lap) {
      expect(rms(during(x, 0, 0.05))).toBeLessThan(0.35 * loudest(x));
      const levels = Array.from({ length: 40 }, (_, i) =>
        rms(during(x, i * 0.04, i * 0.04 + 0.04)),
      );
      const comes = levels.map((level) => level > 0.3 * Math.max(...levels));
      const waves = comes.filter((here, i) => here && !comes[i - 1]).length;
      expect(waves).toBeGreaterThanOrEqual(2);
      expect(waves).toBeLessThanOrEqual(4);
      expect(over(x, 0.9)).toBeLessThan(1.5);
    }
  });

  it('makes no fuss beside the animals and the oars', () => {
    const played = (name: ShotName) => Math.max(...takes(name).map(loudest)) * SHOT_GAIN[name];
    // The low end of it is felt more than heard.
    expect(played('wallow')).toBeLessThan(1.6 * played('moo'));
    expect(played('castNet')).toBeLessThan(1.1 * played('splash'));
    for (const name of ['snort', 'haul', 'lap'] as const) {
      expect(played(name), name).toBeLessThan(0.85 * played('castNet'));
      expect(played(name), name).toBeGreaterThan(0.3 * played('castNet'));
    }
  });
});
