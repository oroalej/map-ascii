import { expect, it } from 'vitest';
import type { LngLat } from '../wildlife/scene';
import type { Creek, LaidCreeks } from './creeks';
import { Fans, FANS, mouthOf, pathOf } from './fans';
import type { Way } from './ways';

const PER_LAT = 1 / 111_320,
  PER_LNG = PER_LAT / Math.cos((13.62 * Math.PI) / 180);
const place = (x: number, y: number): LngLat => [123.19 + x * PER_LNG, 13.62 - y * PER_LAT];
/** Part of a river that runs east, 40 m wide. */
const river = (from: number, seed: number): Way => ({
  ...{ seed, start: from },
  steps: Array.from({ length: 21 }, (_, i) => ({
    ...{ at: place(from + i * 9, 0), east: 1, south: 0, along: i * 9 },
    ...{ left: 20, right: 20, share: 0 },
  })),
});
const WAYS = [river(0, 1), river(180, 2)];
/** A creek that comes down to there from the south, or from the north. */
const creek = (x: number, y: number): Creek => {
  const [from, south] = [Math.sign(y) * 82, -Math.sign(y)];
  const steps = Array.from({ length: 11 }, (_, i) => from + ((y - from) * i) / 10).map((y, i) => ({ at: place(x, y), east: 0, south, along: i * 6, left: 4, right: 4, share: 0 })); // prettier-ignore
  return { seed: 9, start: 0, steps, box: [0, 0, 0, 0], risen: 0, fresh: false };
};
const laidOf = (...creeks: Creek[]) => [{ creeks } as unknown as LaidCreeks];

it('finds the bank of the river that a creek runs into, and none for one that ends in a field', () => {
  // South of a river that runs east is its right.
  expect(mouthOf(WAYS, creek(92, 22))).toMatchObject({ way: WAYS[0], at: 10, side: 1 });
  expect(mouthOf(WAYS, creek(92, -22))).toMatchObject({ side: -1 });
  expect(mouthOf(WAYS, creek(92, 20 + FANS.mouth + 5))).toBeUndefined();
  // Nor does it matter that the map draws it on past the middle.
  const over = {
    steps: [30, 24, 18, 6, -6].map((y) => ({ ...creek(92, 22).steps[0]!, at: place(92, y) })),
  };
  expect(mouthOf(WAYS, over)).toMatchObject({ way: WAYS[0], at: 10, side: 1 });
});

it('goes on down the river into the next tile, and up it the other way', () => {
  const down = pathOf(WAYS, WAYS[0]!, 10, true, 200);
  expect(down[0]!.gone).toBe(0);
  expect(down.at(-1)!.gone).toBeGreaterThanOrEqual(200);
  for (let i = 1; i < down.length; i++) expect(down[i]!.gone - down[i - 1]!.gone).toBeCloseTo(9, 0);
  const up = pathOf(WAYS, WAYS[1]!, 5, false, 200);
  expect(up.at(-1)!.step.at[0]).toBeLessThan(up[0]!.step.at[0]);
  expect(up.at(-1)!.gone).toBeGreaterThanOrEqual(200);
  // Where the river ends, so does the way.
  expect(pathOf(WAYS, WAYS[1]!, 15, true, 200).at(-1)!.gone).toBeCloseTo(45, 0);
});

it('opens down the river as the creek rises, turns with the tide and clears after it has dropped', () => {
  const [fans, one] = [new Fans(), creek(20, 22)];
  const laid = laidOf(one);
  const run = (seconds: number, speed: number) => {
    for (let t = 0; t < seconds; t += 0.5) fans.step(0.5, { high: one.risen > 0, laid }, { ways: WAYS, done: true }, () => speed); // prettier-ignore
    return fans.all[0];
  };
  expect(run(5, 0.8)).toBeUndefined();
  one.risen = 0.2;
  const early = { ...run(5, 0.8)! };
  expect(early.down).toBe(true);
  expect(early.front).toBeLessThan(10);
  one.risen = 1;
  const full = { ...run(200, 0.8)! };
  expect(full.strong).toBe(1);
  expect(full.front).toBeGreaterThan(FANS.long[0]);
  expect(full.front).toBeLessThan(FANS.long[1]);
  const turned = run(1, -0.4)!;
  expect(turned.down).toBe(false);
  expect(turned.front).toBeLessThan(5);
  one.risen = 0;
  expect(run(FANS.clears / 2, 0.8)!.strong).toBeCloseTo(0.5, 1);
  expect(run(FANS.clears, 0.8)).toBeUndefined();
});

it('has one there already where the map comes to a creek that has long been in flood', () => {
  const [fans, one] = [new Fans(), creek(20, -22)];
  one.risen = 1;
  fans.step(0.1, { high: true, laid: laidOf(one) }, { ways: WAYS, done: true }, () => 0.8);
  expect(fans.all[0]).toMatchObject({ side: -1, strong: 1 });
  expect(fans.all[0]!.front).toBeGreaterThan(FANS.long[0]);
});
