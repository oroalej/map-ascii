import type { LngLat } from '@atlas/shared';
import type { Geometry } from 'geojson';
import { describe, expect, it } from 'vitest';
import type { AtlasFeature, AtlasProperties } from '../03-normalize';
import { localFrame } from './geo';
import { openBuildingFeatures } from './open-buildings';
import type { OpenBuilding } from './open-buildings-fetch';
import type { Territory } from './territory';

const origin: LngLat = [100, 10];
const { toLngLat, toMeters } = localFrame(origin, 10.005);
const territory: Territory = {
  regionBounds: [100, 10, 100.01, 10.01],
  territory: null,
  void: null,
};
const config = { min_confidence: 0.7, credit: 'c', source: 's' };

/** A closed box in meters from the origin. */
const box = (x: number, y: number, w: number, h: number) =>
  [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ].map((p) => toLngLat(p as LngLat));
let next = 0;
const found = (ring: LngLat[], extra: Partial<OpenBuilding> = {}): OpenBuilding => ({
  id: `${String(++next).padStart(8, '0')}-0000-4000-8000-000000000000`,
  source: 'Google Open Buildings',
  confidence: 0.9,
  ring,
  ...extra,
});
const mapped = (geometry: Geometry, properties: Partial<AtlasProperties>): AtlasFeature => ({
  type: 'Feature',
  geometry,
  properties: { id: 'osm:way/1', class: 'building', ...properties },
  tippecanoe: { layer: 'buildings', minzoom: 12, maxzoom: 16 },
});
const area = (ring: LngLat[]): Geometry => ({ type: 'Polygon', coordinates: [ring] });
const run = (features: AtlasFeature[], buildings: OpenBuilding[], c: object = {}) =>
  openBuildingFeatures(features, buildings, { ...config, ...c }, territory, []);
const extent = (f: AtlasFeature) => {
  const points = (f.geometry as unknown as { coordinates: LngLat[][] }).coordinates[0]!.map(
    toMeters,
  );
  const [xs, ys] = [points.map((p) => p[0]), points.map((p) => p[1])];
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)].map(Math.round);
};

describe('openBuildingFeatures', () => {
  it('adds a building OSM lacks as an ordinary building', () => {
    const { features, stats } = run([], [found(box(100, 100, 10, 8))]);
    expect(features[0]!.properties.id).toMatch(/^open:[0-9a-f]{12}$/);
    expect(features[0]!.properties).toMatchObject({
      class: 'building',
      kind: 'building=yes',
      height: 6,
    });
    expect(extent(features[0]!)).toEqual([100, 100, 110, 108]);
    expect(stats).toMatchObject({ added: 1, trimmed: 0 });
  });

  it('drops what is unsure, tiny, or outside the city', () => {
    const { stats } = run(
      [],
      [
        found(box(100, 100, 10, 8), { confidence: 0.69 }),
        found(box(100, 100, 3, 3)),
        found(box(-500, 100, 10, 8)),
      ],
    );
    expect(stats).toMatchObject({ added: 0, dropped: { confidence: 1, small: 1, outside: 1 } });
  });

  it('lets mapped buildings win, but not campus grounds', () => {
    const standing = area(box(100, 100, 10, 8));
    const twin = [found(box(102, 101, 10, 8))];
    expect(run([mapped(standing, { height: 6 })], twin).stats.dropped.wall).toBe(1);
    expect(run([mapped(standing, { class: 'building_school' })], twin).stats.added).toBe(1);
  });

  it('keeps two detections of one building from stacking', () => {
    const { stats } = run([], [found(box(100, 100, 10, 8)), found(box(101, 100, 10, 8))]);
    expect(stats).toMatchObject({ added: 1, dropped: { wall: 1 } });
  });

  it('trims a building to the edge of the road it grazes, and drops one standing on it', () => {
    const line = [toLngLat([0, 100]), toLngLat([300, 100])];
    const road = mapped(
      { type: 'LineString', coordinates: line },
      { class: 'road_minor', width: 6 },
    );
    const { features, stats } = run(
      [road],
      [found(box(100, 101, 10, 10)), found(box(150, 95, 10, 10))],
    );
    expect(stats).toMatchObject({ added: 1, trimmed: 1, dropped: { way: 1 } });
    expect(extent(features[0]!)).toEqual([100, 103, 110, 111]);
  });

  it('keeps one leg of a U whose base stands on the road', () => {
    const line = [toLngLat([0, 100]), toLngLat([300, 100])];
    const road = mapped(
      { type: 'LineString', coordinates: line },
      { class: 'road_minor', width: 6 },
    );
    const u = [
      [100, 102],
      [130, 102],
      [130, 140],
      [110, 140],
      [110, 103],
      [103, 103],
      [103, 140],
      [100, 140],
      [100, 102],
    ].map((p) => toLngLat(p as LngLat));
    const { features, stats } = run([road], [found(u)]);
    expect(stats).toMatchObject({ added: 1, trimmed: 1 });
    expect(extent(features[0]!)).toEqual([110, 103, 130, 140]);
  });

  it('drops an outline that crosses itself, and tidies one with stray points', () => {
    const bow = [
      [100, 100],
      [120, 100],
      [100, 130],
      [125, 130],
      [100, 100],
    ].map((p) => toLngLat(p as LngLat));
    expect(run([], [found(bow)]).stats.dropped.malformed).toBe(1);
    const ring = box(100, 100, 10, 8);
    const stray = [ring[0]!, toLngLat([105, 100.01]), ...ring.slice(1)];
    const [feature] = run([], [found(stray)]).features;
    expect(
      (feature!.geometry as unknown as { coordinates: LngLat[][] }).coordinates[0],
    ).toHaveLength(5);
  });

  it('keeps mapped open ground, traced lawns and tree trunks clear', () => {
    const ground = area(box(90, 90, 40, 40));
    const drops = (geometry: Geometry, properties: Partial<AtlasProperties>) =>
      run([mapped(geometry, properties)], [found(box(100, 100, 10, 8))]).stats.dropped;
    expect(drops(ground, { class: 'pitch' }).ground).toBe(1);
    expect(drops(ground, { class: 'grass', kind: 'landuse=cemetery' }).ground).toBe(1);
    expect(drops(ground, { class: 'grass', id: 'cover:plaza/area-1' }).ground).toBe(1);
    expect(drops(ground, { class: 'grass' }).ground).toBe(0);
    expect(drops(ground, { class: 'farmland', id: 'cover:east/area-1' }).ground).toBe(0);
    const trunk: Geometry = { type: 'Point', coordinates: toLngLat([105, 104]) };
    expect(drops(trunk, { class: 'tree' }).tree).toBe(1);
  });

  it('leaves a season site entirely clear', () => {
    const site = [box(109, 100, 40, 40)];
    const { stats } = openBuildingFeatures(
      [],
      [found(box(100, 100, 10, 8)), found(box(80, 100, 10, 8))],
      config,
      territory,
      [],
      site,
    );
    expect(stats).toMatchObject({ added: 1, dropped: { reserved: 1 } });
  });

  it('ignores a wide obstacle whose bounds reach a footprint but whose shape does not', () => {
    const bend = [
      [0, 0],
      [300, 0],
      [300, 300],
      [290, 300],
      [290, 10],
      [0, 10],
      [0, 0],
    ].map((p) => toLngLat(p as LngLat));
    const river = mapped(area(bend), { class: 'water_area' });
    expect(run([river], [found(box(100, 100, 10, 8))]).stats).toMatchObject({
      added: 1,
      trimmed: 0,
    });
    expect(run([river], [found(box(100, 2, 10, 8))]).stats.dropped.ground).toBe(1);
  });

  it('shifts a source by its configured offset', () => {
    const { features } = run([], [found(box(100, 100, 10, 8), { source: 'M' })], {
      offsets_m: { M: [2, -1] },
    });
    expect(extent(features[0]!)).toEqual([102, 99, 112, 107]);
  });

  it('adds what stands in a mapped cemetery as its tombs, if asked to', () => {
    const cemetery = mapped(area(box(0, 0, 200, 200)), {
      id: 'osm:way/7',
      class: 'grass',
      kind: 'landuse=cemetery',
      name: 'Old cemetery',
    });
    const graves = mapped(area(box(98, 98, 6, 6)), {
      id: 'cemetery:old/row-1',
      class: 'building_part',
      kind: 'burial=slab',
      height: 0.3,
    });
    const roofs = [found(box(100, 100, 5, 5)), found(box(20, 20, 20, 20))];
    expect(run([cemetery, graves], roofs).features).toEqual([]);
    const { features, stats } = openBuildingFeatures(
      [cemetery, graves],
      roofs,
      config,
      territory,
      [],
      [],
      { tombs: true },
    );
    // The larger roof is no tomb.
    expect(stats).toMatchObject({ added: 1, tombs: 1, dropped: { ground: 1 } });
    expect(features[0]!.properties).toMatchObject({
      class: 'building_part',
      kind: 'building=mausoleum',
      height: 3,
      detail_parent: 'osm:way/7',
    });
    expect(JSON.parse(features[0]!.properties.detail_selection!)).toMatchObject({
      id: 'osm:way/7',
      name: 'Old cemetery',
    });
    expect(features[0]!.tippecanoe.minzoom).toBeGreaterThan(13);
  });
});
