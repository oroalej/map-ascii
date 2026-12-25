import { expect, it } from 'vitest';
import { sample } from '../life/random';
import type { Meters } from './drift-curbs';
import type { Street } from './street-corners';
import { Whirl, WHIRL, type Heap } from './whirl-flight';

const HALF = 3;
/** A street that goes west and bends, and the leaves along its south curb from the corner on. */
const street: Street = { half: HALF, points: [[0, 0], [-12, 0.5], [-24, 3], [-40, 8]] }; // prettier-ignore
const litter = { lies: 0.8, turned: 0, turning: undefined, hidden: false };
const heaps: Heap[] = Array.from({ length: 9 }, (_, i) => ({
  ...{ at: [-3 - 1.7 * i, HALF], out: [0, 1], litter },
}));
const whirl = (n: number, over: { heaps?: Heap[]; most?: number } = {}) => {
  const seed = Math.imul(n, 0x85ebca6b) >>> 0;
  const dice = (tag: number, leaf = -1) => sample(seed, leaf, tag);
  return new Whirl(dice, [-2, 2], street, 0.7, over.heaps ?? heaps, over.most);
};
const all = Array.from({ length: 40 }, (_, n) => whirl(n + 1));
const FRAME = 1 / 30;
const apart = (a: Meters, b: Meters) => Math.hypot(a[0] - b[0], a[1] - b[1]);

it('gathers its leaves, and is a whirl of 8 to 18 for a while', () => {
  for (const one of all) {
    expect(one.seconds).toBeGreaterThanOrEqual(8);
    expect(one.ends).toBeLessThan(20);
    expect(one.up(0.2)).toBeLessThan(4);
    const high = one.up(one.gathers + 0.5);
    expect(high).toBeGreaterThanOrEqual(8);
    let most = 0;
    for (let t = 0; t < one.ends; t += 0.2) most = Math.max(most, one.up(t));
    expect(most).toBeLessThanOrEqual(WHIRL.leaves[1] + 2);
    expect(one.up(one.ends + 0.01)).toBe(0);
    // They leave one by one.
    const quits = one.leaves.map((leaf) => leaf.quits).sort((a, b) => a - b);
    expect(quits.at(-1)! - quits[0]!).toBeGreaterThan(1.8);
  }
  // Some all but die on the way, and pick up again.
  const faint = all.filter((one) => one.blows(one.faints) < 0.45);
  expect(faint.length).toBeGreaterThan(5);
  expect(faint.length).toBeLessThan(25);
  for (const one of faint) expect(one.blows(one.faints + 2.4)).toBeGreaterThan(0.75);
  expect(whirl(1, { most: 5 }).leaves.length).toBeLessThanOrEqual(5);
  expect(whirl(1, { heaps: [] }).leaves).toEqual([]);
});

it('strays along the street at a walk, and stays on it', () => {
  const far: number[] = [];
  for (const one of all) {
    let last = one.middle(0),
      [fastest, north, south] = [0, 0, 0];
    expect(apart(last, [-2, 2])).toBeLessThan(0.5);
    for (let t = FRAME; t < one.ends; t += FRAME) {
      const at = one.middle(t);
      fastest = Math.max(fastest, apart(at, last) / FRAME);
      north = Math.max(north, -at[1]);
      // The street bends south from its first point on.
      south = Math.max(south, at[1] + Math.min(0, at[0] * 0.2));
      last = at;
    }
    expect(fastest).toBeLessThan(2.4);
    expect(Math.max(north, south)).toBeLessThan(HALF);
    far.push(-last[0] - 2);
  }
  far.sort((a, b) => a - b);
  expect(far[0]).toBeGreaterThan(1.5);
  expect(far[20]).toBeGreaterThan(5);
  expect(far.at(-1)).toBeLessThan(22);
});

it('moves every leaf without a jump, from where it lay to where it lies', () => {
  for (const one of all.slice(0, 12))
    for (const size of [one.drawn(), one.drawn(0.6)])
      for (const leaf of one.leaves) {
        // It lay in the band along the curb.
        expect(leaf.from[1]).toBeLessThan(HALF);
        expect(leaf.from[1]).toBeGreaterThan(HALF - 1.1);
        let at = one.place(leaf, 0, size),
          pace: Meters = [0, 0],
          [fastest, jerk] = [0, 0];
        expect(at).toEqual(leaf.from);
        for (let t = FRAME; t < leaf.quits + leaf.lands + 0.5; t += FRAME) {
          const to = one.place(leaf, t, size);
          const now: Meters = [(to[0] - at[0]) / FRAME, (to[1] - at[1]) / FRAME];
          fastest = Math.max(fastest, Math.hypot(...now));
          jerk = Math.max(jerk, apart(now, pace));
          [at, pace] = [to, now];
        }
        expect(fastest).toBeLessThan(4 + 5 * size);
        // Nor does its speed jump.
        expect(jerk).toBeLessThan(2.2);
        expect(Math.hypot(...pace)).toBe(0);
        expect(apart(at, one.place(leaf, leaf.quits, size))).toBeLessThan(WHIRL.thrown + 0.8);
      }
});

it('goes round faster the nearer its middle, all of them the one way', () => {
  const within: number[] = [],
    trailing: number[] = [];
  for (const one of all) {
    const from = one.gathers + 1.6,
      to = from + 1.2;
    const turns = one.leaves
      .filter((leaf) => leaf.lifts + leaf.joins < from && leaf.quits > to)
      .map((leaf) => {
        let turned = 0,
          was = 0;
        for (let t = from; t <= to; t += FRAME) {
          const [x, y] = one.place(leaf, t),
            [mx, my] = one.middle(t);
          const now = Math.atan2(y - my, x - mx);
          if (t > from) turned += Math.atan2(Math.sin(now - was), Math.cos(now - was));
          was = now;
        }
        return { ring: leaf.ring, turned };
      });
    expect(new Set(turns.map(({ turned }) => Math.sign(turned))).size).toBe(1);
    const ring = turns.filter(({ ring }) => ring > 0.8 && ring < 1.1);
    const usual = ring.reduce((sum, { turned }) => sum + turned / ring.length, 0);
    for (const { ring, turned } of turns)
      if (ring < 0.6) within.push(turned / usual);
      else if (ring > 1.2) trailing.push(turned / usual);
  }
  expect(Math.min(...within)).toBeGreaterThan(1.3);
  expect(Math.max(...trailing)).toBeLessThan(0.9);
});

it('is the same for the same dice, and never like another', () => {
  const told = (one: Whirl) => JSON.stringify([one.seconds, one.leaves, one.middle(4)]);
  expect(told(whirl(7))).toBe(told(whirl(7)));
  expect(new Set(all.map(told)).size).toBe(all.length);
});

it('comes down at once when it is torn', () => {
  // One that would draw in more leaves later on.
  const one = all.find(({ faints, leaves }) => leaves.some(({ lifts }) => lifts > faints))!,
    t = one.gathers + 1;
  const up = one.leaves.filter(({ lifts, quits }) => lifts < t && quits > t);
  const before = up.map((leaf) => one.place(leaf, t));
  one.tear(t, 0.12, ([x]) => [x < one.middle(t)[0] ? -2 : 2, 0]);
  expect(one.ends).toBeLessThan(t + 0.12 + WHIRL.lands[1] + 1e-6);
  expect(one.up(t)).toBeGreaterThanOrEqual(up.length);
  expect(one.up(one.ends + 0.01)).toBe(0);
  for (const [i, leaf] of up.entries()) {
    let at = one.place(leaf, t);
    // It is nowhere else for that.
    expect(apart(at, before[i]!)).toBeLessThan(1e-9);
    let fastest = 0;
    for (let s = t + FRAME; s < one.ends + 0.5; s += FRAME) {
      const to = one.place(leaf, s);
      fastest = Math.max(fastest, apart(at, to) / FRAME);
      at = to;
    }
    expect(fastest).toBeLessThan(12);
    expect(apart(at, one.place(leaf, one.ends + 5))).toBe(0);
  }
});
