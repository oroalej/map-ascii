import type { StreetRoute } from '@atlas/shared';
import { expect, it } from 'vitest';
import { laneOf } from './formation-lane';
import { reviewingStand } from './reviewing-stand';

const METER = 1 / 111_194.9;
type Segment = StreetRoute['segments'][number];
/** A straight street of parts `[length, segment]`. */
function streetOf(parts: readonly (readonly [number, Partial<Segment>])[], kind = 'parade') {
  let s = 0;
  const ends = [0, ...parts.map(([length]) => (s += length))];
  return {
    ...{ id: 'street', kind, length_m: s },
    route: ends.map((end) => [end * METER, 0]),
    segments: parts.map(([, segment]) => ({ id: 'way', width_m: 10, clear_m: 10, ...segment })),
  } as unknown as StreetRoute;
}
const NARROW = { width_m: 5, clear_m: 5 };

it('marches as broad as most of the street allows, and closes up only where it is narrow', () => {
  const { columns, across } = laneOf(streetOf([[600, {}], [60, NARROW], [600, {}]]), 2, 6); // prettier-ignore
  expect(columns).toBe(6);
  const spread = (s: number) => across(s, 2) - across(s, -2);
  expect(spread(300)).toBeGreaterThan(1.7 * spread(630));
  expect(spread(630)).toBeGreaterThan(0);
  expect(spread(1000)).toBeCloseTo(spread(300));
  // Nobody jumps aside: at most a hand's breadth for each meter ahead.
  for (let s = 550; s < 720; s++) expect(Math.abs(across(s + 1, 2) - across(s, 2))).toBeLessThan(0.15); // prettier-ignore
});

it('goes fewer abreast where much of the way is narrow', () => {
  expect(laneOf(streetOf([[300, {}], [300, NARROW]]), 2, 6).columns).toBeLessThan(5); // prettier-ignore
  expect(laneOf(streetOf([[300, { width_m: 14, clear_m: 14 }]]), 2, 6).columns).toBe(6);
});

it('keeps to the free side of what stands in the street', () => {
  const tight = { clear_m: 3, verge_m: { left: 4, right: 0 } };
  const { across } = laneOf(streetOf([[400, {}], [40, tight], [400, {}]]), 2, 6); // prettier-ignore
  expect(across(100, 0)).toBeCloseTo(0);
  expect(across(420, 0)).toBeGreaterThan(1);
});

it('has a stand near the end, on a side with room for it, or none', () => {
  const roomy = { verge_m: { left: 1, right: 6 } };
  const route = streetOf([[500, {}], [100, roomy], [40, {}]]); // prettier-ignore
  const stand = reviewingStand(route)!;
  expect(stand.side).toBe('right');
  expect(stand.from).toBeGreaterThanOrEqual(500);
  expect(stand.to).toBeLessThanOrEqual(600);
  expect(reviewingStand(streetOf([[600, {}]]))).toBeUndefined();
});
