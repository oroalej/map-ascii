import { describe, expect, it } from 'vitest';
import type { Meters } from '../life/sky';
import { billowsGlsl, coverAt, heapAt, HEAP, PUFFS, SHAPE, turnsAt, type Billows } from './billows';

const billows = (over: Partial<Billows> = {}): Billows => ({
  share: 0.8,
  base: 800,
  drift: [0, 0],
  turns: turnsAt(0),
  ...over,
});
const rising = (values: readonly number[]) => [...values].sort((a, b) => a - b);
/** Places 40 m apart over a slope of so many m to a side. */
const places = (side = 2400): Meters[] =>
  Array.from({ length: (side / 40) ** 2 }, (_, i) => [
    1000 + (i % (side / 40)) * 40,
    1000 + Math.floor(i / (side / 40)) * 40,
  ]);
/** How much of the slope lies under a cloud if all of it is `high`, m. */
const covered = (high: number, now: Billows) => {
  const all = places();
  return (
    all.filter((at) => heapAt(at, coverAt(at, high, now), now) >= HEAP.from).length / all.length
  );
};

describe('coverAt', () => {
  it('has none under the clouds, and more the higher up', () => {
    const at: Meters = [500, 900];
    const heights = [0, 600, 800, 1000, 1300].map((high) => coverAt(at, high, billows()));
    expect(heights[0]).toBe(0);
    expect(heights[1]).toBe(0);
    expect(heights).toEqual(rising(heights));
    expect(heights.at(-1)).toBeGreaterThan(0.3);
  });
  it('has none without a share, and never more than all', () => {
    expect(coverAt([0, 0], 2000, billows({ share: 0 }))).toBe(0);
    for (const at of places(400))
      expect(coverAt(at, 2000, billows({ share: 1 }))).toBeLessThanOrEqual(1);
  });
});

describe('heapAt', () => {
  it('covers a slope the more, the larger the share of it', () => {
    const shares = [0.1, 0.3, 0.6, 0.9].map((share) => covered(1600, billows({ share })));
    expect(shares).toEqual(rising(shares));
    expect(shares[0]).toBeLessThan(0.35);
    // Never shut: some of the forest is seen between them.
    expect(shares.at(-1)).toBeGreaterThan(0.6);
    expect(shares.at(-1)).toBeLessThan(0.99);
    expect(covered(300, billows({ share: 1 }))).toBe(0);
  });
  it('creeps along with the wind, whole', () => {
    // As far as all sizes of puff and the noise go round alike only by going nowhere: a little of it.
    const [a, b] = [billows(), billows({ drift: [10, -5] })];
    const same = places(800).filter(
      ([x, y]) =>
        heapAt([x, y], 0.8, a) >= HEAP.from === heapAt([x + 10, y - 5], 0.8, b) >= HEAP.from,
    );
    expect(same.length).toBeGreaterThan(0.95 * places(800).length);
  });
  it('boils: other puffs stand there a while later, but not at once', () => {
    const shape = (seconds: number) =>
      places().map((at) => heapAt(at, 0.6, billows({ turns: turnsAt(seconds) })) >= HEAP.from);
    const apart = (a: boolean[], b: boolean[]) =>
      a.filter((is, i) => is !== b[i]).length / a.length;
    const now = shape(0);
    expect(apart(now, shape(1))).toBeLessThan(0.03);
    expect(apart(now, shape(400))).toBeGreaterThan(0.1);
  });
});

it('turns each size in its own time', () => {
  expect(turnsAt(0)).toEqual(PUFFS.map(() => 0));
  expect(turnsAt(PUFFS[0].turn * 3.5)[0]).toBeCloseTo(0.5);
  expect(PUFFS.length).toBeGreaterThan(SHAPE);
});

it('tells the shader the same numbers', () => {
  for (const { size, turn } of PUFFS) {
    expect(billowsGlsl).toContain(`${size}.0`);
    // The turns come as a uniform.
    expect(turn).toBeGreaterThan(0);
  }
  for (const part of [HEAP.stray, HEAP.last, HEAP.loose, HEAP.patches, ...HEAP.wide])
    expect(billowsGlsl).toContain(String(part));
});
