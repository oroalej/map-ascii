import { expect, it } from 'vitest';
import { creekBands } from './creek-trees';
import { EXTENT, insidePolygon, metersPerUnit, type TilePoint } from './tile-space';

const TILE = { z: 16, x: 55200, y: 30180 };
/** As many units of a tile as so many meters are. */
const m = (meters: number, tile = TILE) => meters / metersPerUnit(tile);
const creek = (y: number, from = -200, to = EXTENT + 200): TilePoint[] => [{ x: from, y }, { x: to, y }]; // prettier-ignore
const box = (x: number, y: number, wide: number, high: number): TilePoint[] => [
  { x, y },
  { x: x + wide, y },
  { x: x + wide, y: y + high },
  { x, y: y + high },
  { x, y },
];
const bands = (lines: TilePoint[][], share = 1, taken: TilePoint[][][] = [], tile = TILE) =>
  creekBands(lines, taken, share, tile);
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

it('leaves out the rest of its share, and has none at a pitch', () => {
  const some = (share: number) => bands([creek(2000)], share).length;
  expect(some(0)).toBe(0);
  expect(some(0.5)).toBeLessThan(0.9 * some(1));
  expect(bands([creek(2000)], 1, [[box(-300, 1000, EXTENT + 600, 2000)]])).toEqual([]);
});

/** How far to the west of a creek along x its band reaches, m. */
const west = (pieces: TilePoint[][], tile: typeof TILE, x: number, y: number) => {
  let far = 0;
  for (let off = 0.25; off < 30; off += 0.25)
    if (pieces.some((piece) => insidePolygon([[...piece, piece[0]!]], { x: x - m(off, tile), y }))) far = off; // prettier-ignore
  return far;
};

it('goes on in the next tile where this one ends, below it too, and in the coarser one', () => {
  const down = (x: number): TilePoint[] => [{ x, y: -200 }, { x, y: EXTENT + 200 }]; // prettier-ignore
  // Rows of tiles are not quite as many meters high, and their steps along the creek begin elsewhere.
  for (let row = 0; row < 12; row++) {
    const tile = { ...TILE, y: TILE.y + 2 * row };
    const below = { ...tile, y: tile.y + 1 };
    const parent = { z: 15, x: tile.x / 2, y: tile.y / 2 };
    const own = west(bands([down(2000)], 1, [], tile), tile, 2000, EXTENT);
    const next = west(bands([down(2000)], 1, [], below), below, 2000, 0);
    const coarse = west(bands([down(1000)], 1, [], parent), parent, 1000, EXTENT / 2);
    expect(Math.abs(own - next)).toBeLessThan(3);
    expect(Math.abs(own - coarse)).toBeLessThan(3);
  }
});

it('takes a creek that turns, and one with the same point twice', () => {
  const bend = [{ x: 500, y: 500 }, { x: 500, y: 500 }, { x: 1500, y: 500 }, { x: 1500, y: 1500 }]; // prettier-ignore
  for (const { x, y } of bands([bend, [{ x: 1, y: 1 }]]).flat()) {
    expect(Number.isFinite(x + y)).toBe(true);
    expect(Math.min(Math.abs(y - 500), Math.abs(x - 1500))).toBeLessThan(m(20));
  }
  expect(bands([])).toEqual([]);
});
