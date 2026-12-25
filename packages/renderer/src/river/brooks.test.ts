import type { Relief } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { LifeTile } from '../life/simulate';
import { BROOKS, brookPoints, rapidsAt } from './brooks';
import type { Creek } from './creeks';

const PER_LAT = 1 / 111_320,
  PER_LNG = PER_LAT / Math.cos((13.62 * Math.PI) / 180);
/** Land that falls so steeply to the east, m to a m, 6 km across. */
const falling = (slope: number): Relief => {
  const [cols, wide] = [60, 6000];
  const bounds = [123.2, 13.6, 123.2 + wide * PER_LNG, 13.6 + wide * PER_LAT] as Relief['bounds'];
  const heights = Array.from({ length: cols * cols }, (_, i) => (cols - (i % cols)) * (wide / cols) * slope); // prettier-ignore
  return { bounds, cols, rows: cols, unit: 1, heights };
};
const step = (east: number, south: number) => ({
  ...{ at: [123.2 + 3000 * PER_LNG, 13.6 + 3000 * PER_LAT] as const, east, south },
  ...{ along: 0, left: 4, right: 5, share: 0.5 },
});

it('has rapids where a creek falls, and none on the flat', () => {
  expect(rapidsAt(falling(0), step(1, 0))).toBe(0);
  expect(rapidsAt(falling(0.004), step(1, 0))).toBe(0);
  expect(rapidsAt(falling(0.03), step(1, 0))).toBeCloseTo(0.5, 0);
  expect(rapidsAt(falling(0.08), step(1, 0))).toBe(1);
  // One that the map draws across a steep slope runs down a gully all the same.
  const across = rapidsAt(falling(0.08), step(0, 1));
  expect(across).toBeGreaterThan(0);
  expect(across).toBeLessThan(1);
});

it('is a strip with two points to a step, wider where it is white', () => {
  const tile = { tile: { z: 16, x: 55188, y: 30275 } } as LifeTile;
  const steps = [step(1, 0), { ...step(1, 0), along: 6, share: 0 }];
  const creek = { seed: 5, start: 100, steps } as unknown as Creek;
  const { list, strips } = brookPoints({ tile, creeks: [creek, creek], relief: undefined });
  expect(strips).toEqual([
    [0, 4],
    [4, 4],
  ]);
  expect(list).toHaveLength(80);
  const [, , along, side, left] = list;
  expect([along, side]).toEqual([100, -1]);
  expect(list[13]).toBe(1);
  expect(left! - list[24]!).toBeCloseTo(BROOKS.foams / 2);
});
