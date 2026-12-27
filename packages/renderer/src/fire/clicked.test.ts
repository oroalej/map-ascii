import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { packFootprints } from '../life/geometry';
import type { Meters } from '../life/sky';
import type { FeatureInfo } from '../raster/geometry';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { CLICKED, clickedHouse, onHouse } from './clicked';

const TILE = (() => {
  const { x, y } = lngLatToTile({ z: 16, x: 0, y: 0 }, 123, 13);
  return { z: 16, x: Math.floor(x / EXTENT), y: Math.floor(y / EXTENT) };
})();
const MIDDLE = tileToLngLat(TILE, { x: EXTENT / 2, y: EXTENT / 2 });
const { from } = localMetricProjection(MIDDLE);
/** A place, m east and south of the middle of the tile. */
const put = ([east, south]: Meters) => from([east, -south]);
const box = (wide: number, deep: number, [x, y]: Meters = [0, 0]): Meters[] => [
  [x - wide / 2, y - deep / 2],
  [x + wide / 2, y - deep / 2],
  [x + wide / 2, y + deep / 2],
  [x - wide / 2, y + deep / 2],
];
type Built = { rings: Meters[][]; known?: Partial<FeatureInfo> | null; high?: number };
/** What a click `at` a place sets on fire, of houses that are called 0, 1 and so on. */
function click(built: readonly Built[], at: Meters, reach = 1) {
  const items = built.map(({ rings, high = 5 }, i) => ({
    ...{ id: `${i}`, anchor: { x: 0, y: 0 }, height: high },
    rings: rings.map((ring) => ring.map((p) => lngLatToTile(TILE, ...put(p)))),
  }));
  return clickedHouse(
    [{ tile: TILE, life: { roofs: packFootprints(items) } }],
    put(at),
    reach,
    (id) => {
      const { known } = built[+id]!;
      return known === null ? null : ({ id, class: 'building', ...known } as FeatureInfo);
    },
  );
}

describe('what a click sets on fire', () => {
  it('is the building there, from where it was clicked', () => {
    const { house, seat } = click([{ rings: [box(12, 8, [20, 10])] }], [23, 8])!;
    expect([house.id, house.high, house.inner]).toEqual(['0', 5, undefined]);
    expect(house.area).toBeCloseTo(96, 0);
    expect(seat[0]).toBeCloseTo(3, 1);
    expect(seat[1]).toBeCloseTo(-2, 1);
    expect(onHouse(house, put([25, 13]))).toBe(true);
    expect(onHouse(house, put([27, 13]))).toBe(false);
    expect(onHouse(house, put([27, 13]), 1.5)).toBe(true);
  });

  it('is the nearest one where the click is beside it, but none farther off, nor one in a yard', () => {
    const row = [{ rings: [box(8, 8, [-10, 0])] }, { rings: [box(8, 8, [10, 0])] }];
    expect(click(row, [4, 0], 3)!.house.id).toBe('1');
    expect(click(row, [-4, 0], 3)!.house.id).toBe('0');
    expect(click(row, [0, 0], 3)).toBeUndefined();
    const court = [{ rings: [box(30, 30), box(20, 20)] }];
    expect(click(court, [0, 0])).toBeUndefined();
    expect(click(court, [12, 0])).toBeDefined();
  });

  it.each<[string, Partial<FeatureInfo>]>([
    ['a church', { class: 'building_religious' }],
    ['a school', { class: 'building_school' }],
    ['a hospital', { class: 'building_hospital' }],
    ['a clinic by its kind', { kind: 'clinic' }],
    ['what is left of the old city', { heritage: true } as Partial<FeatureInfo>],
  ])('is never %s', (_, known) => {
    expect(click([{ rings: [box(10, 10)], known }], [0, 0])).toBeUndefined();
    // Nor the house next to it instead.
    const beside = { rings: [box(10, 10, [11, 0])] };
    expect(click([{ rings: [box(10, 10)], known }, beside], [4, 0], 3)).toBeUndefined();
  });

  it('may be a building that nothing is known of', () => {
    expect(click([{ rings: [box(10, 10)], known: null }], [0, 0])).toBeDefined();
  });

  it('is only a part of a large one, by its nearest wall', () => {
    const hall = [{ rings: [box(100, 60)] }];
    const { house, seat } = click(hall, [10, 15])!;
    const wide = 2 * CLICKED.half;
    expect(house.area).toBeLessThanOrEqual(wide ** 2 + 1);
    expect(house.area).toBeGreaterThan(wide * CLICKED.half);
    // The wall is one of its sides; the others are in the middle of the hall.
    expect(house.inner!.size).toBe(3);
    expect(onHouse(house, put([10, 29.5]))).toBe(true);
    expect(onHouse(house, put([10, 5]))).toBe(false);
    expect(Math.hypot(...seat)).toBeLessThan(CLICKED.half);
    // The same hall can catch fire elsewhere too.
    expect(click(hall, [-40, -20])!.house.id).not.toBe(house.id);
  });

  it('is as whole where a tile ends in it, but has no wall there', () => {
    const edge = (EXTENT / 2) * metersPerUnit(TILE);
    const { house } = click([{ rings: [box(12, 10, [edge - 3, 0])] }], [edge - 5, 0])!;
    expect(house.inner?.size ?? 0).toBeLessThanOrEqual(1);
    expect(house.area).toBeGreaterThan(80);
  });
});
