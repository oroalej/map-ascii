import { expect, it } from 'vitest';
import { creekBands } from './creek-trees';
import { EXTENT, insidePolygon, type TilePoint } from './tile-space';

/** Meters in a unit, as in the finest tiles; and as many units as so many meters are. */
const UNIT = 0.14;
const m = (meters: number) => meters / UNIT;
const TILE = { z: 16, x: 55200, y: 30180 };
const creek = (y: number, from = -200, to = EXTENT + 200): TilePoint[] => [{ x: from, y }, { x: to, y }]; // prettier-ignore
const box = (x: number, y: number, wide: number, high: number): TilePoint[] => [
  { x, y },
  { x: x + wide, y },
  { x: x + wide, y: y + high },
  { x, y: y + high },
  { x, y },
];
type Ground = Partial<Parameters<typeof creekBands>[1]>;
const bands = (lines: TilePoint[][], share = 1, ground: Ground = {}, tile = TILE) =>
  creekBands(lines, { taken: [], fields: [], ...ground }, share, tile, UNIT);
/** How far a band reaches from a creek along y, m, on the bank that lies that way. */
const reach = (pieces: TilePoint[][], x: number, y: number, way: 1 | -1) => {
  let far = 0;
  for (let off = 0.25; off < 30; off += 0.25)
    if (pieces.some((piece) => insidePolygon([[...piece, piece[0]!]], { x, y: y + way * m(off) }))) far = off; // prettier-ignore
  return far;
};
const along = Array.from({ length: 60 }, (_, i) => ((i + 0.5) / 60) * EXTENT);

it('keeps to both banks, wide enough to be seen from afar, and wider in one place than another', () => {
  const pieces = bands([creek(2000)]);
  for (const way of [1, -1] as const) {
    const wide = along.map((x) => reach(pieces, x, 2000, way)).filter((far) => far > 0);
    expect(wide.length / along.length).toBeGreaterThan(0.85);
    expect(Math.min(...wide)).toBeGreaterThan(2);
    expect(Math.max(...wide)).toBeLessThan(20);
    expect(Math.max(...wide) - Math.min(...wide)).toBeGreaterThan(6);
  }
});

it('leaves out the rest of its share, none at a pitch, and stays narrow beside a field', () => {
  const some = (share: number) => bands([creek(2000)], share).length;
  expect(some(0)).toBe(0);
  expect(some(0.5)).toBeLessThan(0.9 * some(1));
  const all = [[box(-300, 1000, EXTENT + 600, 2000)]];
  expect(bands([creek(2000)], 1, { taken: all })).toEqual([]);
  const beside = bands([creek(2000)], 1, { fields: all });
  for (const x of along) expect(reach(beside, x, 2000, 1)).toBeLessThanOrEqual(5.5);
});

it('goes on in the next tile where this one ends', () => {
  const next = { ...TILE, x: TILE.x + 1 };
  // The same creek, as either tile has it: the steps begin elsewhere, the place decides.
  const [west, east] = [bands([creek(2000)]), bands([creek(2000)], 1, {}, next)];
  for (const way of [1, -1] as const)
    expect(reach(west, EXTENT, 2000, way)).toBeCloseTo(reach(east, 0, 2000, way), -0.5);
});

it('takes a creek that turns, and one with the same point twice', () => {
  const bend = [{ x: 500, y: 500 }, { x: 500, y: 500 }, { x: 1500, y: 500 }, { x: 1500, y: 1500 }]; // prettier-ignore
  for (const { x, y } of bands([bend, [{ x: 1, y: 1 }]]).flat()) {
    expect(Number.isFinite(x + y)).toBe(true);
    expect(Math.min(Math.abs(y - 500), Math.abs(x - 1500))).toBeLessThan(m(20));
  }
  expect(bands([])).toEqual([]);
});
