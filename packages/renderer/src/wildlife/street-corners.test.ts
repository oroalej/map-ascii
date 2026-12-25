import { expect, it } from 'vitest';
import { LifeLine } from '../life/geometry';
import type { LifeTile } from '../life/simulate';
import { metersTo, tileOn } from './frog-testing';
import type { Meters } from './drift-curbs';
import { cornersKnown, cornersOf, type Corner } from './street-corners';

type Points = readonly (readonly [number, number])[];
function streets(widths: readonly number[], ...lines: Points[]): LifeTile {
  const tile = tileOn({ lines: lines.map((points) => ({ kind: LifeLine.roadMinor, points })) });
  tile.life.widths = Float32Array.from(widths);
  return tile;
}
const spots = (corners: readonly Corner[]) =>
  corners
    .map(({ at }) => metersTo(at).map((m) => Math.round(m) + 0))
    .sort((a, b) => a[0]! - b[0]! || a[1]! - b[1]!);

it('finds where the curbs of two streets meet, once', () => {
  // One that comes in from the south, twice as wide as the one it meets.
  const tile = streets([6, 12], [[-50, 0], [0, 0], [50, 0]], [[0, 0], [0, 60]]); // prettier-ignore
  expect(cornersKnown(tile)).toBe(false);
  const corners = cornersOf(tile);
  // The north side has none.
  expect(spots(corners)).toEqual([[-6, 3], [6, 3]]); // prettier-ignore
  expect(cornersKnown(tile)).toBe(true);
  expect(cornersOf(tile)).toBe(corners);
  for (const { at, middle, curbs, streets } of corners) {
    const [east] = metersTo(at);
    expect(metersTo(middle)[0]).toBeCloseTo(0, 0);
    expect(streets).toHaveLength(3);
    // One curb runs along the street, with the houses to the south of it, the other down the side street.
    const along = curbs.find(({ way }) => Math.abs(way[0]) > 0.9)!,
      down = curbs.find(({ way }) => Math.abs(way[1]) > 0.9)!;
    expect(along.way[0]).toBeCloseTo(Math.sign(east), 2);
    expect(along.out[1]).toBeCloseTo(1, 2);
    expect(down.way[1]).toBeCloseTo(1, 2);
    expect(down.out[0]).toBeCloseTo(Math.sign(east), 2);
  }
});

it('takes a sharp bend for a corner, and a street that only goes on for none', () => {
  expect(spots(cornersOf(streets([6], [[-40, 0], [0, 0], [0, 40]])))).toEqual([[-3, 3]]); // prettier-ignore
  expect(cornersOf(streets([6, 9], [[-40, 0], [0, 0]], [[0, 0], [40, 6]]))).toEqual([]); // prettier-ignore
  // Where they cross without meeting, one goes over the other.
  expect(cornersOf(streets([6, 6], [[-40, 0], [40, 0]], [[0, -40], [0, 40]]))).toEqual([]); // prettier-ignore
});

it('follows a street over from one line to the next, as long as it runs on', () => {
  const tile = streets(
    [6, 5, 6],
    [[0, 0], [10, 0]], // prettier-ignore
    [[22, 2], [10, 0]], // prettier-ignore
    [[0, 0], [0, 40]], // prettier-ignore
  );
  const [corner] = cornersOf(tile);
  const { points, half } = corner!.streets.find(({ way }) => way[0] > 0.9)!.from();
  const rounded = points.map(([x, y]: Meters) => [Math.round(x) + 0, Math.round(y) + 0]);
  expect(rounded).toEqual([[0, 0], [10, 0], [22, 2]]); // prettier-ignore
  expect(half).toBeCloseTo(2.5, 5);
});
