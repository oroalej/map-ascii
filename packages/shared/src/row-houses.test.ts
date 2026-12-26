import { expect, it } from 'vitest';
import { packRing, rowHouses, unpackRing } from './row-houses';
import type { LngLat } from './schemas';

const M = 1 / 111_320;
const across = M / Math.cos((13.6 * Math.PI) / 180);
/** Places so many meters east and north of one, turned. */
const at = (turn: number, ...points: [number, number][]) =>
  points.map(([x, y]): LngLat => [
    123.2 + (x * Math.cos(turn) - y * Math.sin(turn)) * across,
    13.6 + (x * Math.sin(turn) + y * Math.cos(turn)) * M,
  ]);
const area = (ring: readonly LngLat[]) =>
  Math.abs(ring.slice(1).reduce((sum, [x, y], i) => sum + (ring[i]![0] * y - x * ring[i]![1]), 0)) / 2 / M / across; // prettier-ignore

it('parts a row into houses side by side, and back to back where it is deep enough', () => {
  for (const turn of [0, 0.7, 2]) {
    const single = rowHouses(at(turn, [0, 0], [70, 0], [70, 9], [0, 9]), 7);
    expect(single).toHaveLength(10);
    for (const house of single) {
      expect(house[0]).toEqual(house.at(-1));
      expect(area(house)).toBeCloseTo(63, 0);
    }
    expect(rowHouses(at(turn, [0, 0], [200, 0], [200, 19], [0, 19]), 7)).toHaveLength(58);
  }
});

it('covers a slanted or bent row but for slivers at its ends', () => {
  const slanted = at(0.3, [0, 0], [100, 0], [92, 18], [12, 18]);
  const bent = at(0.3, [0, 0], [100, 0], [100, 60], [82, 60], [82, 18], [0, 18]);
  for (const [ring, whole] of [
    [slanted, 1620],
    [bent, 2556],
  ] as const) {
    const houses = rowHouses(ring, 7);
    const sum = houses.reduce((all, house) => all + area(house), 0);
    expect(sum).toBeLessThan(whole + 5);
    expect(sum).toBeGreaterThan(0.95 * whole);
    for (const house of houses) expect(area(house)).toBeLessThan(110);
  }
});

it('comes to the same houses from what a tile carries of the outline', () => {
  const ring = at(1.1, [0, 0], [130, 0], [128, 17], [3, 18]);
  const carried = unpackRing(packRing(ring));
  carried.forEach((place, i) => place.forEach((v, k) => expect(v).toBeCloseTo(ring[i]![k]!, 5)));
  expect(unpackRing(packRing(carried))).toEqual(carried);
  expect(rowHouses(carried, 7)).toHaveLength(rowHouses(ring, 7).length);
});
