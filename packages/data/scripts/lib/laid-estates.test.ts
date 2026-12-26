import type { LngLat } from '@atlas/shared';
import { LaidGrounds } from '@atlas/shared/schemas';
import { describe, expect, it } from 'vitest';
import type { AtlasFeature } from '../03-normalize';
import { localFrame } from './geo';
import { laidFeatures, rowHouses, siteFeatures } from './laid-estates';
import { inHousesArchive, onTheMap } from './seen-houses';
import type { Territory } from './territory';

const { toLngLat, toMeters } = localFrame([100, 10]);
const territory: Territory = {
  regionBounds: [100, 10, 100.01, 10.01],
  territory: null,
  void: null,
};
const at = (x: number, y: number) => toLngLat([x, y]);
const box = (x: number, y: number, w: number, h: number) => [
  at(x, y),
  at(x + w, y),
  at(x + w, y + h),
  at(x, y + h),
  at(x, y),
];
const row = { line: [at(100, 100), at(190, 100)] as [LngLat, LngLat], deep_m: 16, backs: 2 as const, house_m: 9, roof: 'red' as const, height_m: 4 }; // prettier-ignore
const pack = (more: object) =>
  LaidGrounds.parse({
    ...{ id: 'grounds/new', title: 'New', status: 'draft', credit: 'c' },
    sources: [{ title: 't', url: 'https://example.com' }],
    ...more,
  });
const estate = (more: object) =>
  pack({ estate: { from: 2026, sites: [box(80, 80, 200, 200)], ...more } });
const street = (id: string, line: LngLat[]): AtlasFeature => ({
  type: 'Feature',
  geometry: { type: 'LineString', coordinates: line },
  properties: { id, class: 'road_minor', width: 6 },
  tippecanoe: { layer: 'roads', minzoom: 12, maxzoom: 16 },
});
const run = (features: AtlasFeature[], ...packs: LaidGrounds[]) =>
  laidFeatures(features, packs, territory, []);

describe('rowHouses', () => {
  it('parts a row into equal houses, back to back, that a rebuild names the same', () => {
    const houses = rowHouses(row, 'a');
    expect(houses).toHaveLength(20);
    const ys = houses.flatMap(({ ring }) => ring.map((p) => toMeters(p)[1]));
    expect(Math.min(...ys)).toBeCloseTo(92, 1);
    expect(Math.max(...ys)).toBeCloseTo(108, 0);
    expect(rowHouses(row, 'a')).toEqual(houses);
    expect(new Set([...houses, ...rowHouses(row, 'b')].map(({ id }) => id)).size).toBe(40);
  });

  it('builds only a share of the lots that are still filling up', () => {
    const some = rowHouses({ ...row, share: 0.5 }, 'a');
    expect(some.length).toBeGreaterThan(4);
    expect(some.length).toBeLessThan(16);
    const all = rowHouses(row, 'a').map(({ id }) => id);
    for (const { id } of some) expect(all).toContain(id);
  });
});

describe('laidFeatures', () => {
  it('gives each house its color, height and year, and keeps it out of the published map', () => {
    const { features, stats } = run([], estate({ rows: [row] }));
    expect(stats.houses?.added).toBe(20);
    for (const feature of features) {
      expect(feature.properties).toMatchObject({ class: 'building', roof: 'red', height: 4, start_year: 2026 }); // prettier-ignore
      expect(inHousesArchive(feature)).toBe(true);
    }
    const buildings = features.map(({ properties: { id } }) => ({ id, cells: [] }));
    expect(onTheMap(buildings)).toEqual([]);
  });

  it('joins a street to the mapped one it comes near to, and to its own', () => {
    const mapped = street('osm:way/1', [at(100, 200), at(200, 200)]);
    const streets = [
      { line: [at(150, 195), at(150, 120)], width_m: 5 },
      { line: [at(153, 160), at(250, 160)], width_m: 5, made: 'earth' },
    ];
    const { features } = run([mapped], estate({ streets }));
    const ends = features.map(({ geometry }) => (geometry as unknown as { coordinates: LngLat[] }).coordinates.map(toMeters)); // prettier-ignore
    expect(ends[0]![0]![1]).toBeCloseTo(200, 1);
    expect(ends[0]![1]).toEqual([expect.closeTo(150, 1), expect.closeTo(120, 1)]);
    expect(ends[1]![0]).toEqual([expect.closeTo(150, 1), expect.closeTo(160, 1)]);
    expect(features[1]!.properties).toMatchObject({ class: 'road_minor', made: 'earth', start_year: 2026 }); // prettier-ignore
    // Whichever comes first.
    const [first] = run([mapped], estate({ streets: [...streets].reverse() })).features;
    expect(first!.geometry).toEqual(features[1]!.geometry);
  });

  it('leaves a mapped house standing, and builds none on a street', () => {
    const house: AtlasFeature = {
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates: [box(100, 92, 30, 16)] },
      properties: { id: 'osm:way/2', class: 'building', height: 6 },
      tippecanoe: { layer: 'buildings', minzoom: 12, maxzoom: 16 },
    };
    const { stats } = run([house, street('osm:way/1', [at(180, 50), at(180, 150)])], estate({ rows: [row] })); // prettier-ignore
    expect(stats.houses!.dropped.wall).toBeGreaterThanOrEqual(6);
    expect(stats.houses!.added).toBeLessThan(14);
  });

  it('does nothing for a pack without estates', () => {
    expect(run([], pack({ overgrown: { ring: box(0, 0, 50, 50) } })).features).toEqual([]);
  });
});

it('says where the ground was taken, where trucks stand and which streets are still clear', () => {
  const yard = { ring: box(100, 100, 40, 40), trucks: [{ at: at(110, 110), bearing_deg: 90 }] };
  const packs = [
    estate({ yards: [yard] }),
    pack({ overgrown: { ring: box(0, 0, 50, 50), clear: ['osm:way/7'] } }),
  ];
  const found = siteFeatures(packs, [15, 16]);
  expect(found.map(({ properties }) => properties)).toEqual([
    { class: 'site', start_year: 2026 },
    { class: 'truck', bearing: 90, start_year: 2026 },
    { id: 'laid:new', class: 'overgrown', clear: 'osm:way/7' },
  ]);
  expect(found[0]!.tippecanoe).toEqual({ layer: 'sites', minzoom: 15, maxzoom: 16 });
});
