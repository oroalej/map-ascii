import type { LngLat } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { AtlasFeature } from '../03-normalize';
import type { BuildingCells } from './first-seen';
import { cellAt, emptyGrid, toUtm } from './first-seen-rasters';
import { inHousesArchive, onTheMap, seenHouses } from './seen-houses';

const [west, south] = [520_000, 1_505_000];
/** A picture of roofs, each a box in meters from its corner, turned by `turn`, as sure as `sure`. */
function picture(
  roofs: { x: number; y: number; w: number; h: number; turn?: number; sure?: number }[],
) {
  const grid = emptyGrid(2023, 32_651, [west, south, west + 200, south + 200]);
  grid.values.fill(0);
  for (const { x, y, w, h, turn = 0, sure = 0.9 } of roofs)
    for (let i = 0; i < 200; i++)
      for (let j = 0; j < 200; j++) {
        const [dx, dy] = [i + 0.5 - x, j + 0.5 - y];
        const u = Math.abs(dx * Math.cos(turn) + dy * Math.sin(turn)) - w / 2;
        const v = Math.abs(dy * Math.cos(turn) - dx * Math.sin(turn)) - h / 2;
        // It fades out over the last meter or so, as in the real ones.
        const presence = sure * Math.min(1, Math.max(0, 0.5 - Math.max(u, v) / 2));
        const cell = cellAt(grid, west + i, south + j);
        grid.values[cell] = Math.max(grid.values[cell]!, Math.round(presence * 200));
      }
  return grid;
}
const cells = (x: number, y: number, w: number, h: number): BuildingCells => ({
  id: 'osm:way/1',
  cells: Array.from({ length: w * h }, (_, i): LngLat => [
    west + x + (i % w),
    south + y + Math.floor(i / w),
  ]),
});
/** A house's middle and sides, in meters from the picture's corner. */
const measured = ({ ring }: { ring: [number, number][] }) => {
  const points = ring.map((p) => toUtm(p, 51));
  const side = (a: number) => Math.hypot(points[a + 1]![0] - points[a]![0], points[a + 1]![1] - points[a]![1]); // prettier-ignore
  return {
    x: (points[0]![0] + points[2]![0]) / 2 - west,
    y: (points[0]![1] + points[2]![1]) / 2 - south,
    sides: [side(0), side(1)].sort((a, b) => a - b),
    turn: Math.atan2(points[1]![1] - points[0]![1], points[1]![0] - points[0]![0]),
  };
};

describe('seenHouses', () => {
  it('finds a house where it stands, at its size', () => {
    const houses = seenHouses(picture([{ x: 60, y: 80, w: 12, h: 8 }]), []);
    expect(houses).toHaveLength(1);
    const { x, y, sides } = measured(houses[0]!);
    expect(x).toBeCloseTo(60, 0);
    expect(y).toBeCloseTo(80, 0);
    expect(sides[0]).toBeGreaterThan(7);
    expect(sides[0]).toBeLessThan(9);
    expect(sides[1]).toBeGreaterThan(11);
    expect(sides[1]).toBeLessThan(13);
  });

  it('parts a row at the dips between its roofs, all standing as the row does', () => {
    const turn = 0.6;
    const row = [0, 1, 2, 3].map((i) => ({
      x: 60 + i * 10 * Math.cos(turn),
      y: 60 + i * 10 * Math.sin(turn),
      w: 9.4,
      h: 9.4,
      turn,
    }));
    const houses = seenHouses(picture(row), []);
    expect(houses).toHaveLength(4);
    for (const house of houses) {
      const off = (measured(house).turn - turn) / (Math.PI / 2);
      expect(Math.abs(off - Math.round(off)) * 90).toBeLessThan(6);
    }
  });

  it('leaves out what is mapped, though the picture has it some meters off', () => {
    // Enough of them to tell how far the picture is off: 4 m east, 3 m south.
    const mapped = [20, 60, 100, 140].flatMap((x) => [20, 60, 100].map((y) => cells(x, y, 10, 10)));
    const shown = [20, 60, 100, 140].flatMap((x) =>
      [20, 60, 100, 160].map((y) => ({ x: x + 5 + 4, y: y + 5 - 3, w: 10, h: 10 })),
    );
    const houses = seenHouses(picture(shown), mapped).map(measured);
    expect(houses).toHaveLength(4);
    for (const { y } of houses) expect(Math.abs(y - 165)).toBeLessThan(1.5);
    const xs = houses.map(({ x }) => x).sort((a, b) => a - b);
    xs.forEach((x, i) => expect(Math.abs(x - 25 - 40 * i)).toBeLessThan(1.5));
  });

  it('draws an L as two houses, and nothing for a blur or a shed', () => {
    const wings = [
      { x: 60, y: 60, w: 30, h: 8 },
      { x: 49, y: 75, w: 8, h: 30 },
    ];
    expect(seenHouses(picture(wings), [])).toHaveLength(2);
    expect(seenHouses(picture([{ x: 60, y: 60, w: 12, h: 12, sure: 0.5 }]), [])).toEqual([]);
    expect(seenHouses(picture([{ x: 60, y: 60, w: 2, h: 3 }]), [])).toEqual([]);
  });

  it('keeps to the places asked for, and names a house after its own', () => {
    const roofs = [
      { x: 40, y: 40, w: 10, h: 10 },
      { x: 150, y: 40, w: 10, h: 10 },
    ];
    const all = seenHouses(picture(roofs), []);
    const middle = all[0]!.ring[0]![0] / 2 + all[1]!.ring[0]![0] / 2;
    const one = seenHouses(picture(roofs), [], ([lng]) => lng < middle);
    expect(one).toHaveLength(1);
    expect(all.map(({ id }) => id)).toContain(one[0]!.id);
    expect(one[0]!.id).toMatch(/^[0-9a-f]{12}$/);
  });
});

it('sets apart what has no place in the published map file', () => {
  const feature = (id: string, cls: string, kind: string) =>
    ({ properties: { id, class: cls, kind } }) as AtlasFeature;
  const tomb = ['building_part', 'building=mausoleum'] as const;
  expect(inHousesArchive(feature('seen:0123456789ab', 'building', 'building=yes'))).toBe(true);
  expect(inHousesArchive(feature('open:0123456789ab', ...tomb))).toBe(true);
  expect(inHousesArchive(feature('open:0123456789ab', 'building', 'building=yes'))).toBe(false);
  expect(inHousesArchive(feature('osm:way/5', 'building', 'building=mausoleum'))).toBe(false);
});

it('lets only what a map has say how far a picture is off', () => {
  const buildings = ['osm:way/1', 'open:0123456789ab', 'seen:0123456789ab'].map((id) => ({ id, cells: [] })); // prettier-ignore
  expect(onTheMap(buildings).map(({ id }) => id)).toEqual(['osm:way/1', 'open:0123456789ab']);
});
