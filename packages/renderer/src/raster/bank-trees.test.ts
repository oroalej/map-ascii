import { expect, it } from 'vitest';
import { bankClumps, CLUMPS, type Block, type Edge } from './bank-trees';
import { EXTENT, type TilePoint } from './tile-space';

/** Meters in a unit, as in the finest tiles; and as many units as so many meters are. */
const UNIT = 0.14;
const m = (meters: number) => meters / UNIT;
const TILE = { z: 16, x: 55200, y: 30180 };
const right = (y: number): TilePoint[] => [{ x: -200, y }, { x: EXTENT + 200, y }]; // prettier-ignore
const box = (x: number, y: number, wide: number, high: number): TilePoint[] => [
  { x, y },
  { x: x + wide, y },
  { x: x + wide, y: y + high },
  { x, y: y + high },
  { x, y },
];
/** A river from one side of the tile to the other, 30 m wide, and whether a place is in it. */
const RIVER = box(-300, 2000, EXTENT + 600, m(30));
const wetAt = (y: number) => y > 2000 && y < 2000 + m(30);

const planted = (
  share: number,
  { edges = [{ line: RIVER, half: 0 }] as Edge[], taken = [] as TilePoint[][][], blocks = [] as Block[], tile = TILE } = {}, // prettier-ignore
) => bankClumps(edges, { wet: [[RIVER]], taken, blocks }, share, tile, UNIT);
/** How much of a bank from edge to edge is under their crowns, 0-1. */
const covers = (clumps: ReturnType<typeof planted>) => {
  const under = Array.from({ length: 400 }, (_, i) => (i / 400) * EXTENT).filter((x) =>
    clumps.some((c) => c.y < 2000 && Math.abs(c.x - x) < c.radius),
  );
  return under.length / 400;
};

it('stands on the banks, close by the water and never in it, with its crown out over it', () => {
  const clumps = planted(1);
  expect(clumps.length).toBeGreaterThan(50);
  for (const { x, y, radius, high } of clumps) {
    expect(Math.min(x, y)).toBeGreaterThanOrEqual(0);
    expect(wetAt(y)).toBe(false);
    const off = Math.min(Math.abs(y - 2000), Math.abs(y - 2000 - m(30)));
    expect(off).toBeLessThan(0.75 * radius);
    expect(radius * UNIT).toBeGreaterThanOrEqual(CLUMPS.least);
    expect(radius * UNIT).toBeLessThanOrEqual(CLUMPS.radius[0] + CLUMPS.radius[1]);
    expect(high).toBeGreaterThan(8);
    expect(high).toBeLessThan(30);
  }
  // On both sides.
  const south = clumps.filter(({ y }) => y > 2000).length;
  expect(south / clumps.length).toBeGreaterThan(0.3);
  expect(south / clumps.length).toBeLessThan(0.7);
});

it('keeps to its share of a bank, in stretches, and is the same each time', () => {
  expect(planted(0)).toEqual([]);
  const tiles = Array.from({ length: 8 }, (_, i) => ({ ...TILE, x: TILE.x + 7 * i }));
  const shares = [0.2, 0.45, 0.8].map(
    (share) =>
      tiles.reduce((sum, tile) => sum + covers(planted(share, { tile })), 0) / tiles.length,
  );
  expect(shares[0]).toBeGreaterThan(0.03);
  expect(shares[0]).toBeLessThan(0.35);
  expect(shares[1]).toBeGreaterThan(0.3);
  expect(shares[1]).toBeLessThan(0.7);
  expect(shares[2]).toBeGreaterThan(0.65);
  expect(planted(0.45)).toEqual(planted(0.45));
  // Other places have others.
  expect(planted(0.45)).not.toEqual(planted(0.45, { tile: tiles[1]! }));
});

it('touches each other within a stretch, but not two in one place', () => {
  const clumps = planted(1)
    .filter(({ y }) => y < 2000)
    .sort((a, b) => a.x - b.x);
  const gaps = clumps.slice(1).map((c, i) => (c.x - clumps[i]!.x) / (c.radius + clumps[i]!.radius));
  expect(Math.min(...gaps)).toBeGreaterThan(0.5);
  expect(gaps.filter((gap) => gap < 1).length / gaps.length).toBeGreaterThan(0.7);
});

it('makes room for houses and streets, or is not there', () => {
  const house = box(1500, 2000 - m(9), m(12), m(7));
  const street = { line: right(2000 + m(30) + m(12)), keeps: CLUMPS.street, half: m(3) };
  const clumps = planted(1, {
    blocks: [{ line: house, keeps: CLUMPS.house, half: 0 }, street],
    taken: [[house]],
  });
  for (const { x, y, radius } of clumps) {
    if (y > 2000) expect(street.line[0]!.y - m(3) - y).toBeGreaterThanOrEqual(0.69 * radius);
    const [dx, dy] = [
      Math.max(1500 - x, 0, x - 1500 - m(12)),
      Math.max(2000 - m(9) - y, 0, y - 2000 + m(2)),
    ];
    expect(Math.hypot(dx, dy)).toBeGreaterThanOrEqual(0.9 * radius);
  }
  expect(clumps.some(({ y }) => y > 2000)).toBe(true);
  // A court right down to the water leaves no room.
  const court = box(-300, 1000, EXTENT + 600, 1000);
  expect(planted(1, { taken: [[court]] }).every(({ y }) => y > 2000)).toBe(true);
});
