import { expect, it } from 'vitest';
import { coverOf, isCovered } from './overlay-cover';
import { CityOverlayCover } from './schemas';

const cover = coverOf(
  15,
  [
    { x: 101, y: 200 },
    { x: 103, y: 201 },
  ],
  13,
);

it('writes a row of tiles a string', () => {
  expect(cover).toEqual({ z: 15, x: 101, y: 200, rows: ['#..', '..#'], from: 13 });
  expect(CityOverlayCover.parse(cover)).toEqual(cover);
  expect(CityOverlayCover.safeParse({ ...cover, rows: ['#', '..'] }).success).toBe(false);
});

it.each([
  [{ z: 15, x: 101, y: 200 }, true],
  [{ z: 15, x: 102, y: 200 }, false],
  // Before the first of them, and after the last.
  [{ z: 15, x: 100, y: 199 }, false],
  [{ z: 15, x: 104, y: 201 }, false],
  // A finer tile lies in one of them.
  [{ z: 17, x: 103 * 4 + 3, y: 201 * 4 }, true],
  [{ z: 17, x: 103 * 4 - 1, y: 201 * 4 }, false],
  // A coarser one holds several, some of them outside of the rows.
  [{ z: 14, x: 50, y: 100 }, true],
  [{ z: 13, x: 25, y: 50 }, true],
  [{ z: 13, x: 24, y: 50 }, false],
  // It begins further in.
  [{ z: 12, x: 12, y: 25 }, false],
])('knows whether %o has anything', (tile, has) => expect(isCovered(cover, tile)).toBe(has));
