import { packStream, type Hills, type Relief } from '@atlas/shared';
import { expect, it } from 'vitest';
import { Creeks } from './creeks';
import { ravinesOf, RAVINES } from './ravines';

const PER_LAT = 1 / 111_320;
const bounds: Hills['bounds'] = [123.3, 13.6, 123.4, 13.7];
/** One stream that runs straight west for some 1.6 km, and what it joins. */
const hills: Hills = {
  ...{ bounds, cols: 32, rows: 32, unit: 1, steps: '' },
  streams: [
    { line: packStream([[500, 500], [350, 500]]), half: 15 }, // prettier-ignore
    { line: packStream([[350, 500], [340, 400]]), half: 20 }, // prettier-ignore
  ],
};
const relief = (slope: number): Relief => ({
  ...{ bounds, cols: 50, rows: 50, unit: 1 },
  heights: Array.from({ length: 2500 }, (_, i) => (i % 50) * 217 * slope),
});

it('winds down its bed, and joins the next where that begins', () => {
  const { creeks } = ravinesOf(hills, undefined);
  const [first, second] = creeks.map(({ steps }) => steps);
  const off = first!.map(({ at }) => Math.abs(at[1] - 13.65) / PER_LAT);
  expect(Math.max(...off)).toBeGreaterThan(0.6 * RAVINES.winds);
  expect(Math.max(...off)).toBeLessThan(RAVINES.winds * 1.01);
  expect(off[0]).toBeLessThan(0.01);
  expect(first!.at(-1)!.at[0]).toBeCloseTo(second![0]!.at[0], 6);
  expect(first!.at(-1)!.at[1]).toBeCloseTo(second![0]!.at[1], 6);
  // As wide as the file says, and wider when it pours.
  expect(creeks[0]!.half).toBe(1.5);
  expect(first![5]!.left).toBeGreaterThan(creeks[0]!.half!);
});

it('is rapids all the way, more of them where it is steep', () => {
  const least = (slope: number) =>
    Math.min(...ravinesOf(hills, relief(slope)).creeks[0]!.steps.map(({ share }) => share));
  expect(least(0)).toBe(RAVINES.least);
  expect(least(0.08)).toBeGreaterThan(0.9);
});

it('is among the creeks, laid out once, and stands high while it rains on the mountain only', () => {
  const creeks = new Creeks();
  const land = relief(0.08);
  creeks.lay(land, true, hills);
  const { laid } = creeks;
  expect(laid).toHaveLength(1);
  creeks.lay(land, true, hills);
  expect(creeks.laid).toBe(laid);
  expect(creeks.rapids([-180, -90, 180, 90]).length).toBeGreaterThan(20);
  creeks.step(0, 0.1, 0, undefined, 0);
  expect(creeks.high).toBe(false);
  for (let t = 0; t < 60; t++) creeks.step(t, 1, 0, undefined, 1);
  expect(creeks.high).toBe(true);
  // Without a mountain there are none.
  creeks.lay(undefined, true);
  expect(creeks.laid).toEqual([]);
});

it('is heard at places as far apart as those of other creeks', () => {
  const creeks = new Creeks();
  creeks.lay(relief(0.08), true, { ...hills, streams: hills.streams!.slice(0, 1) });
  const lngs = creeks.rapids([-180, -90, 180, 90]).map(({ at }) => at[0]);
  const apart = (lngs[0]! - lngs[1]!) / (PER_LAT / Math.cos((13.65 * Math.PI) / 180));
  expect(apart).toBeGreaterThan(30);
  expect(apart).toBeLessThan(42);
});
