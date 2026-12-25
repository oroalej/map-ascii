import { localMetricProjection } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { packFootprints } from '../life/geometry';
import type { LngLatBounds } from '../life/procession';
import type { Meters } from '../life/sky';
import type { FeatureInfo } from '../raster/geometry';
import { lngLatToTile, tileToLngLat } from '../raster/tile-space';
import { HOMES, housesIn } from './houses';

const TILE = (() => {
  const { x, y } = lngLatToTile({ z: 16, x: 0, y: 0 }, 123, 13);
  return { z: 16, x: Math.floor(x / 4096), y: Math.floor(y / 4096) };
})();
/** The middle of the tile, and a place m east and south of it. */
const MIDDLE = tileToLngLat(TILE, { x: 2048, y: 2048 });
const { from } = localMetricProjection(MIDDLE);
const put = ([east, south]: Meters) => lngLatToTile(TILE, ...from([east, -south]));
const box = (wide: number, deep: number, [x, y]: Meters = [0, 0]): Meters[] => [
  [x - wide / 2, y - deep / 2],
  [x + wide / 2, y - deep / 2],
  [x + wide / 2, y + deep / 2],
  [x - wide / 2, y + deep / 2],
];
type Built = { id?: string; rings: Meters[][]; at?: Meters; known?: Partial<FeatureInfo> | null };
const ALL: LngLatBounds = [MIDDLE[0] - 0.01, MIDDLE[1] - 0.01, MIDDLE[0] + 0.01, MIDDLE[1] + 0.01];
/** The houses there would be, each built over the last. */
function found(built: readonly Built[], bounds = ALL) {
  const items = built.map(({ id = 'osm:way/1', rings, at = [0, 0] }) => ({ id, anchor: put(at), rings: rings.map((ring) => ring.map(put)) })); // prettier-ignore
  const info = new Map(built.map(({ id = 'osm:way/1', known }) => [id, known === null ? null : { id, class: 'building', height: 4, ...known }])); // prettier-ignore
  return housesIn([{ tile: TILE, life: { roofs: packFootprints(items) } }], bounds, (id) => info.get(id)); // prettier-ignore
}
const one = (known: Built['known'], ring = box(8, 7)) => found([{ rings: [ring], known }]).length;

describe('a house that could burn', () => {
  it('is known by its middle and its outline round that', () => {
    const [house] = found([{ rings: [box(12, 8, [20, 10])], at: [20, 10] }]);
    expect(house!.id).toBe('osm:way/1');
    expect(house!.area).toBeCloseTo(96, 0);
    expect(house!.high).toBe(4);
    const [east, north] = localMetricProjection(MIDDLE).to(house!.at);
    expect(east).toBeCloseTo(20, 1);
    expect(-north).toBeCloseTo(10, 1);
    expect(house!.ring).toHaveLength(4);
    for (const [x, y] of house!.ring) expect([Math.abs(x), Math.abs(y)]).toEqual([expect.closeTo(6, 1), expect.closeTo(4, 1)]); // prettier-ignore
  });

  it('may go round either way, and come back to where it began', () => {
    const ring = box(9, 9);
    for (const way of [ring, [...ring].reverse(), [...ring, ring[0]!]]) {
      const [house] = found([{ rings: [way] }]);
      expect(house!.ring).toHaveLength(4);
      expect(house!.area).toBeCloseTo(81, 0);
      expect(Math.hypot(...house!.ring[0]!)).toBeCloseTo(6.36, 1);
    }
  });

  it('is as large and as high as one', () => {
    expect(one({})).toBe(1);
    expect(one({}, box(5, 5))).toBe(0);
    expect(one({}, box(17, 17))).toBe(0);
    // A row of stalls.
    expect(one({}, box(24, 5))).toBe(0);
    expect(one({}, box(12, 5))).toBe(1);
    expect(one({ height: HOMES.high[1] + 1 })).toBe(0);
    expect(one({ height: 1 })).toBe(0);
  });

  it('is nobody’s by name, and nothing but a house', () => {
    expect(one({ name: 'Somebody' })).toBe(0);
    expect(one({ landmarkId: 'landmark/one' })).toBe(0);
    expect(one({ notable: true })).toBe(0);
    expect(one({ parentId: 'osm:way/2' })).toBe(0);
    expect(one({ class: 'building_religious' })).toBe(0);
    expect(one(null)).toBe(0);
    expect(one({ kind: 'building=house' })).toBe(1);
    for (const kind of ['amenity=clinic', 'amenity=fire_station', 'shop=convenience', 'building=school']) expect(one({ kind }), kind).toBe(0); // prettier-ignore
  });

  it('has no yard inside, and is there whole', () => {
    expect(found([{ rings: [box(14, 14), box(5, 5).reverse()] }])).toEqual([]);
    // It goes on in the next tile.
    const edge = localMetricProjection(MIDDLE).to(tileToLngLat(TILE, { x: 4096, y: 2048 }))[0];
    expect(found([{ rings: [box(8, 8, [edge - 2, 0])], at: [edge - 2, 0] }])).toEqual([]);
    expect(found([{ rings: [box(8, 8, [edge - 5, 0])], at: [edge - 5, 0] }])).toHaveLength(1);
  });

  it('is in view, and there once', () => {
    const two = [
      { id: 'a', rings: [box(8, 8, [-60, 0])], at: [-60, 0] as const },
      { id: 'a', rings: [box(8, 8, [-60, 0])], at: [-60, 0] as const },
      { id: 'b', rings: [box(8, 8, [60, 0])], at: [60, 0] as const },
    ];
    expect(found(two).map(({ id }) => id)).toEqual(['a', 'b']);
    expect(found(two, [MIDDLE[0], ALL[1], ALL[2], ALL[3]]).map(({ id }) => id)).toEqual(['b']);
    expect(housesIn([{ tile: TILE, life: {} }], ALL, () => null)).toEqual([]);
  });
});
