import { quarterAt, type BBox, type LngLat } from '@atlas/shared';
import { expect, it } from 'vitest';
import { localFrame } from './geo';
import { quartersOf, type QuarterHouse } from './quarters';

const bounds: BBox = [123.18, 13.61, 123.2, 13.63];
const middle: LngLat = [123.19, 13.62];
const { toLngLat } = localFrame(middle, 13.62);
/** A house of so many m, turned, round a place that is m from the middle. */
const house = (
  x: number,
  y: number,
  w: number,
  d: number,
  turn = 0,
  shop = false,
): QuarterHouse => {
  const [c, s] = [Math.cos(turn), Math.sin(turn)];
  const corners = [[-w, -d], [w, -d], [w, d], [-w, d], [-w, -d]] as const; // prettier-ignore
  return {
    ring: corners.map(([a, b]) => toLngLat([x + (a * c - b * s) / 2, y + (a * s + b * c) / 2])),
    shop,
  };
};
const rows = (count: number, step: number, of: (x: number, y: number, i: number) => QuarterHouse) =>
  Array.from({ length: count * count }, (_, i) =>
    of(((i % count) - (count - 1) / 2) * step, (Math.floor(i / count) - (count - 1) / 2) * step, i),
  );
/** The same scatter every time. */
const some = (i: number) => Math.abs(Math.sin(i * 12.9898) * 43758.5453) % 1;
const at = (houses: QuarterHouse[], ...more: unknown[]) =>
  quarterAt(quartersOf(houses, (more[0] as LngLat[][]) ?? [], bounds, more[1] as never), ...middle);

it('takes houses of a size in rows for an estate, and gives it roofs of its own', () => {
  const found = at(rows(9, 14, (x, y) => house(x, y, 9, 8, 0.3)));
  expect(found.quarter).toBe('estate');
  // The same ones each time.
  expect(at(rows(9, 14, (x, y) => house(x, y, 9, 8, 0.3)))).toEqual(found);
});

it('takes small ones that crowd along the river for the waterside, but not farther off', () => {
  const crowd = rows(9, 11, (x, y, i) => house(x, y, 5 + 4 * some(i), 6, 3 * some(i + 99)));
  const river = (off: number) => [[toLngLat([-300, off]), toLngLat([300, off])]];
  expect(at(crowd, river(60)).quarter).toBe('waterside');
  expect(at(crowd, river(600)).quarter).toBe('town');
});

it('takes large ones wall to wall, with shops, for the center', () => {
  const blocks = (shops: boolean) =>
    rows(10, 20, (x, y, i) => house(x, y, 12 + 8 * some(i), 15, some(i + 7), shops && i % 3 === 0));
  expect(at(blocks(true)).quarter).toBe('center');
  expect(at(blocks(false)).quarter).not.toBe('center');
});

it('goes by a name on the map where an estate has grown out of its rows', () => {
  const grown = rows(9, 14, (x, y, i) => house(x, y, 7 + 9 * some(i), 9, 0.9 * some(i + 3)));
  expect(at(grown).quarter).toBe('town');
  expect(at(grown, [], [{ at: middle, reach: 200 }]).quarter).toBe('estate');
});

it('leaves a few houses in the fields to the country', () => {
  expect(at([house(0, 0, 8, 8), house(30, 0, 8, 8)]).quarter).toBe('country');
});
