// @vitest-environment node
import { expect, it } from 'vitest';
import { seeded } from './dsp';
import { blur, tail } from './space';

it('blurs what is far, less over open fields, and nothing that is right here', () => {
  expect(blur()).toBe(0);
  expect(blur(1)).toBe(0);
  expect(blur(0.5)).toBeGreaterThan(blur(0.8));
  expect(blur(0.5, 1)).toBeLessThan(blur(0.5));
  expect(blur(0, 0)).toBeLessThan(1);
});

it('has a tail as loud as what goes in at any rate, that is gone before the next sound', () => {
  const random = seeded(7);
  for (const rate of [16_000, 48_000]) {
    /** How much comes out of one ear at so many Hz: several tails, and notes around it. */
    const heard = (hz: number) => {
      let power = 0;
      for (let k = 0; k < 24; k++) {
        const out = tail(rate, random);
        const step = (2 * Math.PI * hz * (0.8 + k / 60)) / rate;
        let [re, im] = [0, 0];
        for (let i = 0; i < out.length; i++) {
          re += out[i]! * Math.cos(step * i);
          im += out[i]! * Math.sin(step * i);
        }
        power += (re ** 2 + im ** 2) / 24;
      }
      return Math.sqrt(power);
    };
    expect(heard(250)).toBeGreaterThan(0.6);
    expect(heard(250)).toBeLessThan(1.4);
    expect(heard(5000)).toBeLessThan(0.75 * heard(250));
  }
  const out = tail(8000, random);
  const power = (from: number, to: number) =>
    out.slice(from * 8000, to * 8000).reduce((sum, v) => sum + v ** 2, 0);
  // It comes up at once but not as a click, and is mostly over in a third of a second.
  expect(Math.abs(out[0]!)).toBeLessThan(0.001);
  expect(power(0, 0.35) / power(0, 2)).toBeGreaterThan(0.9);
  expect(power(0.9, 2) / power(0, 2)).toBeLessThan(0.001);
});
