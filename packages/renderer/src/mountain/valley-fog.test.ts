import { VALLEY_STEP, type Relief } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { FLOW, inValleyFog, nearValleys, NO_FLOW, valleyField, valleyFlow } from './valley-fog';

/** One valley from east to west along the middle, 300 m wide, that starts 2 km down from the top. */
const relief: Relief = {
  bounds: [123, 13.6, 123.1, 13.7],
  cols: 2,
  rows: 2,
  unit: 10,
  heights: [1, 20, 1, 20],
  valleys: [
    { line: [0.09 / VALLEY_STEP + 123e4, 13.65e4, -800, 0].map(Math.round), half: [15, 15], from: 2000 },
  ],
}; // prettier-ignore
const BED = [123.05, 13.65] as const;

describe('through a night', () => {
  const [EVENING, NIGHT] = [-20, -40];
  it('starts in the evening, comes down all night and gathers after midnight', () => {
    expect(valleyFlow(19 * 60, EVENING, 1)).toEqual(NO_FLOW);
    const hours = [21, 23, 1, 3].map((hour) => valleyFlow(hour * 60, NIGHT, 0.8));
    for (const [i, { front, amount, pool }] of hours.entries()) {
      if (!i) continue;
      expect(front).toBeGreaterThan(hours[i - 1]!.front);
      expect(amount).toBeGreaterThanOrEqual(hours[i - 1]!.amount);
      expect(pool).toBeGreaterThanOrEqual(hours[i - 1]!.pool);
    }
    expect(hours[1]!.pool).toBe(0);
    expect(hours[3]!.pool).toBeGreaterThan(0.2);
    expect(hours[3]!.amount).toBeCloseTo(0.8);
  });
  it('goes on without a jump at midnight', () => {
    const [before, after] = [valleyFlow(1439.9, NIGHT, 1), valleyFlow(0, NIGHT, 1)];
    expect(after.front - before.front).toBeLessThan(20);
    expect(after.pool).toBeCloseTo(before.pool);
  });
  it('burns off as the sun climbs, and there is none by day', () => {
    const at = (altitude: number) => valleyFlow(6.5 * 60, altitude, 1);
    expect(at(0).burnt).toBe(0);
    expect(at(6).burnt).toBeGreaterThan(0.2);
    expect(at(6).amount).toBeCloseTo(1);
    expect(at(15).amount).toBeLessThan(0.7);
    expect(at(FLOW.gone[1])).toEqual(NO_FLOW);
    expect(valleyFlow(12 * 60, 60, 1)).toEqual(NO_FLOW);
    expect(valleyFlow(17 * 60, 5, 1)).toEqual(NO_FLOW);
  });
  it('does not come on a night without fog', () => {
    expect(valleyFlow(120, NIGHT, 0)).toEqual(NO_FLOW);
  });
});

describe('where it goes', () => {
  const field = valleyField(relief)!;
  const read = ([lng, lat]: readonly [number, number]) => {
    const [col, row] = [
      Math.floor(((lng - 123) / 0.1) * field.cols),
      Math.floor(((13.7 - lat) / 0.1) * field.rows),
    ];
    return [...field.data.subarray(4 * (row * field.cols + col), 4 * (row * field.cols + col) + 4)];
  };
  it('knows its edge, how far down it is and which way it runs', () => {
    const [inside, run, east, south] = read(BED);
    // In the middle of 300 m it is 150 m to the edge, 4 m a step.
    expect(inside! - 128).toBeGreaterThan(28);
    expect(inside! - 128).toBeLessThanOrEqual(38);
    // From lng 123.09 it is 4.3 km down to here, after the 2 km before.
    expect(Math.abs(run! * 100 - 6325)).toBeLessThan(150);
    expect([east, south]).toEqual([1, 128]);
    expect(read([123.05, 13.651])[0]).toBeLessThan(inside!);
    expect(read([123.05, 13.66])).toEqual([0, 0, 0, 0]);
  });
  it('is there once the front has come by, inside its edges only', () => {
    const flow = (front: number) => ({ ...NO_FLOW, amount: 0.7, front });
    expect(inValleyFog(relief, field, flow(5000), BED)).toBe(false);
    expect(inValleyFog(relief, field, flow(7000), BED)).toBe(true);
    expect(inValleyFog(relief, field, flow(7000), [123.05, 13.66])).toBe(false);
    expect(inValleyFog(relief, field, NO_FLOW, BED)).toBe(false);
    for (const beyond of [
      [122.9, 13.65],
      [123.1, 13.6],
      [123.05, 13.8],
    ] as const)
      // prettier-ignore
      expect(inValleyFog(relief, field, flow(1e5), beyond)).toBe(false);
  });
  it('knows which views have none of it', () => {
    const around = (lng: number, lat: number, half: number) =>
      nearValleys(relief, field, [lng - half, lat - half, lng + half, lat + half]);
    expect(around(...BED, 0.001)).toBe(true);
    expect(around(123.05, 13.69, 0.001)).toBe(false);
    expect(around(123.05, 13.69, 0.05)).toBe(true);
    expect(around(122.9, 13.65, 0.01)).toBe(false);
    expect(around(123.05, 13.9, 0.01)).toBe(false);
  });
  it('has no picture for a mountain without valleys', () => {
    expect(valleyField({ ...relief, valleys: [] })).toBeUndefined();
    const { valleys: _, ...none } = relief;
    expect(valleyField(none)).toBeUndefined();
  });
});
