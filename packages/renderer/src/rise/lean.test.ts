import { expect, it } from 'vitest';
import { aloftOf, raisedOf } from '../tilt';
import { climbed, leanAt, seenFrom, spreadAt, windAt } from './lean';

const tilt = { middle: [500, 400], each: 0.004 } as const;

it('climbs fast at first, ever slower, and never higher than it comes', () => {
  const climb = { top: 40, soon: 8 };
  const ups = [0, 2, 4, 8, 16, 60].map((s) => climbed(climb, s));
  expect(ups[0]).toBe(0);
  const steps = ups.slice(1).map((up, i) => (up - ups[i]!) / ([2, 2, 4, 8, 44][i] ?? 1));
  for (const [i, step] of steps.slice(1).entries()) expect(step).toBeLessThan(steps[i]!);
  expect(ups.at(-1)).toBeGreaterThan(39);
  expect(ups.at(-1)).toBeLessThan(40);
});

it('has more wind the higher it is, and spreads out only where it stops', () => {
  expect(windAt(20)).toBeGreaterThan(2 * windAt(0));
  expect(windAt(80)).toBe(windAt(40));
  const climb = { top: 30, soon: 8 };
  expect(spreadAt(climb, 6)).toBeLessThan(1.02);
  expect(spreadAt(climb, 29)).toBeGreaterThan(1.5);
});

it('stands away from the middle of the screen, wherever that is', () => {
  const one = { x: 0, y: 0, size: 2 };
  const [east, west] = [leanAt(tilt, [30, 0]), leanAt(tilt, [-30, 0])];
  const [low, high] = [seenFrom(east, one, 5), seenFrom(east, one, 25)];
  expect(low.x).toBeGreaterThan(1);
  expect(high.x).toBeGreaterThan(2 * low.x);
  expect(high.size).toBeGreaterThan(low.size);
  expect(seenFrom(west, one, 25).x).toBeCloseTo(-high.x);
  expect(seenFrom(leanAt(tilt, [0, 0]), one, 25)).toMatchObject({ x: 0, y: 0 });
  // Up on a roof it counts from there: on the ground of that place nothing moves.
  expect(seenFrom(leanAt(tilt, [30, 0], 8), one, 0)).toEqual(one);
  // What is beside that place, up on the same roof, is seen from the middle like that place itself.
  const roof = leanAt(tilt, [30, 0], 8);
  expect(30 * roof.out + seenFrom(roof, { ...one, x: 12 }, 0).x).toBeCloseTo(42 * roof.out);
});

it('goes on over the height at which buildings lean no farther', () => {
  expect(aloftOf(30)).toBe(raisedOf(30));
  expect(raisedOf(60)).toBe(raisedOf(30));
  expect(aloftOf(60)).toBeGreaterThan(1.7 * aloftOf(30));
});

it('climbs from any roof at any zoom, and never comes back down or gets smaller', () => {
  // From far off to a phone at its closest, where a low house leans as far as anything may.
  for (const each of [0.001, 0.004, 0.012, 0.03, 0.06])
    for (const high of [0, 4, 8, 20]) {
      const { larger } = leanAt({ middle: [0, 0], each }, [6, 0], high);
      const sizes = [0, 2, 5, 10, 20].map(larger);
      expect(sizes[0]).toBeCloseTo(1);
      for (const [i, size] of sizes.slice(1).entries()) expect(size, `${each} ${high}`).toBeGreaterThan(sizes[i]!); // prettier-ignore
      expect(larger(60)).toBeLessThan(2.5);
      expect(larger(60)).toBeGreaterThan(each > 0.002 ? 1.25 : 1.05);
    }
});
