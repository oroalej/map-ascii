import type { BBox, LngLat, SubdivisionArea } from '@atlas/shared';
import type { Geometry, Point, Polygon } from 'geojson';
import { describe, expect, it } from 'vitest';
import type { AtlasFeature, AtlasProperties } from '../03-normalize';
import { canopyFeatures } from './canopy';
import { cellMeters, cellsOver, toCells, type CanopyGrid } from './canopy-fetch';
import { localFrame } from './geo';
import type { Territory } from './territory';

const origin: LngLat = [100, 10];
const bounds: BBox = [100, 10, 100.004, 10.004];
const { toLngLat, toMeters } = localFrame(origin, 10.002);
const cell = cellMeters(10.002);
const territory: Territory = { regionBounds: bounds, territory: null, void: null };
const config = { min_height_m: 4, credit: 'c', source: 's' };

type Heights = (x: number, y: number) => number;
/** A height map from a height at every place, in meters from the origin. */
function gridOf(heightAt: Heights, bbox = bounds): CanopyGrid {
  const extent = cellsOver(bbox);
  const [left, top] = toCells(origin);
  const values = Uint8Array.from({ length: extent.width * extent.height }, (_, i) => {
    const x = extent.left + (i % extent.width) + 0.5 - left;
    const y = top - extent.top - Math.floor(i / extent.width) - 0.5;
    return Math.round(heightAt(x * cell, y * cell));
  });
  return { ...extent, values };
}
/** Crowns like domes: where, how high, how wide, m. */
const crowns =
  (...trees: [x: number, y: number, height: number, crown: number][]): Heights =>
  (x, y) =>
    Math.max(
      0,
      ...trees.map(([tx, ty, height, crown]) => {
        const off = Math.hypot(x - tx, y - ty) / (crown / 2);
        return off < 1 ? height * (1 - off ** 2 / 2) : 0;
      }),
    );

const box = (x: number, y: number, w: number, h: number) =>
  [
    [x, y],
    [x + w, y],
    [x + w, y + h],
    [x, y + h],
    [x, y],
  ].map((p) => toLngLat(p as LngLat));
const mapped = (geometry: Geometry, properties: Partial<AtlasProperties>): AtlasFeature => ({
  type: 'Feature',
  geometry,
  properties: { id: 'osm:way/1', class: 'building', ...properties },
  tippecanoe: { layer: 'landuse', minzoom: 12, maxzoom: 16 },
});
const area = (ring: LngLat[]): Geometry => ({ type: 'Polygon', coordinates: [ring] });
const line = (...points: LngLat[]): Geometry => ({
  type: 'LineString',
  coordinates: points.map(toLngLat),
});
const point = (x: number, y: number): Geometry => ({
  type: 'Point',
  coordinates: toLngLat([x, y]),
});

const run = (heights: Heights, features: AtlasFeature[] = [], reserved: LngLat[][] = []) => {
  const found = canopyFeatures(features, gridOf(heights), config, territory, [], reserved);
  const of = (cls: string) => found.features.filter((f) => f.properties.class === cls);
  return {
    ...found,
    woods: of('trees').map((f) => (f.geometry as Polygon).coordinates.map((r) => r.map(at))),
    trees: of('tree').map(({ geometry, properties }) => {
      const [x, y] = at((geometry as Point).coordinates);
      return { x, y, ...properties };
    }),
  };
};
const at = ([lng, lat]: number[]) => toMeters([lng!, lat!]);
const areaOf = (ring: LngLat[]) =>
  Math.abs(
    ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i]![0] * y - x * ring[i]![1], 0) / 2,
  );

describe('single trees', () => {
  const lone = crowns([200, 200, 12, 10]);

  it('puts one at the top of a crown, with its height and width', () => {
    const { features, trees, stats } = run(lone);
    expect(features).toHaveLength(1);
    expect(features[0]).toEqual({
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [expect.any(Number), expect.any(Number)] },
      properties: {
        id: expect.stringMatching(/^canopy:[0-9a-z]{1,7}$/) as string,
        class: 'tree',
        height: 12,
        crown: expect.any(Number) as number,
      },
      tippecanoe: { layer: 'poi', minzoom: 16, maxzoom: 16 },
    });
    expect(Math.hypot(trees[0]!.x - 200, trees[0]!.y - 200)).toBeLessThan(1);
    expect(Math.abs(trees[0]!.crown! - 9)).toBeLessThanOrEqual(1);
    expect(stats).toMatchObject({ trees: 1, woods: 0, woodsHa: 0 });
  });

  it('gives a tree the same id when the height map starts elsewhere', () => {
    const wider = gridOf(lone, [99.999, 9.999, 100.005, 10.005]);
    const again = canopyFeatures([], wider, config, territory, []).features;
    expect(again).toEqual(run(lone).features);
  });

  it('tells crowns apart, but not the bumps of one crown', () => {
    expect(run(crowns([200, 200, 12, 10], [211, 200, 9, 8])).trees).toHaveLength(2);
    const { trees, stats } = run(crowns([200, 200, 16, 14], [205.5, 200, 16, 9]));
    expect(trees).toHaveLength(1);
    expect(stats.dropped.crowded).toBe(1);
  });

  it('passes over what is too low, and low patches where nothing stands out', () => {
    expect(run(crowns([200, 200, 3.9, 10])).trees).toEqual([]);
    expect(run(crowns([200, 200, 5.5, 8])).trees).toHaveLength(1);
    const crops: Heights = (x, y) =>
      x > 200 && x < 230 && y > 200 && y < 230 ? 5 + ((x + y) % 7 > 6 ? 1 : 0) : 0;
    const inside = ({ x, y }: { x: number; y: number }) => Math.hypot(x - 215, y - 215) < 8;
    expect(run(crops).trees.filter(inside)).toEqual([]);
  });

  it('plants a row along a ridge that has no tops of its own', () => {
    const { trees } = run((x, y) => (x > 150 && x < 200 && Math.abs(y - 200) < 4 ? 10 : 0));
    expect(trees.length).toBeGreaterThanOrEqual(4);
    expect(trees.length).toBeLessThanOrEqual(8);
  });

  it('names the subdivision', () => {
    const named = (approximate: boolean) => {
      const around: SubdivisionArea = {
        name: 'Somewhere',
        approximate,
        geometry: { type: 'Polygon', coordinates: [box(150, 150, 100, 100)] },
      };
      return canopyFeatures([], gridOf(lone), config, territory, [around]).features[0]!.properties;
    };
    expect(named(false)).toMatchObject({ subdivision: 'Somewhere' });
    expect(named(false)).not.toHaveProperty('subdivision_approx');
    expect(named(true)).toMatchObject({ subdivision_approx: true });
  });
});

describe('what is there already', () => {
  const lone = crowns([200, 200, 12, 10]);
  const over = area(box(190, 190, 20, 20));

  it.each([
    ['building', { class: 'building', height: 6 }],
    ['water', { class: 'water_area' }],
    ['water', { class: 'water_sea' }],
    ['laid', { class: 'pitch' }],
    ['laid', { class: 'paving' }],
  ] as const)('leaves out a tree on %s ground', (reason, properties) => {
    const { trees, stats } = run(lone, [mapped(over, properties)]);
    expect(trees).toEqual([]);
    expect(stats.dropped[reason]).toBe(1);
  });

  it('leaves out trees in a mapped wood, under a mapped crown and outside the city', () => {
    expect(run(lone, [mapped(over, { class: 'trees' })]).features).toEqual([]);
    const { trees, stats } = run(lone, [mapped(point(203, 200), { class: 'tree' })]);
    expect(trees).toEqual([]);
    expect(stats.dropped.mapped).toBe(1);
    const row = mapped(line([180, 203], [220, 203]), { class: 'tree' });
    expect(run(lone, [row]).trees).toEqual([]);
    const west = { type: 'MultiPolygon' as const, coordinates: [[box(0, 0, 190, 400)]] };
    const outside = { ...territory, territory: west };
    expect(canopyFeatures([], gridOf(lone), config, outside, []).features).toEqual([]);
  });

  it('steps aside from a street, with the crown over it', () => {
    // Its edge is 3 m from the middle, half a meter past the top.
    const street = mapped(line([100, 197.5], [300, 197.5]), {
      class: 'road_minor',
      width: 6,
    });
    const [tree, ...others] = run(lone, [street]).trees;
    expect(others).toEqual([]);
    expect(tree!.y).toBeGreaterThanOrEqual(201);
    expect(tree!.y).toBeLessThan(204);
    // In the middle of a wide one there is no room for a trunk.
    const wide = mapped(line([100, 200], [300, 200]), { class: 'road_major', width: 14 });
    const { trees, stats } = run(lone, [wide]);
    expect(trees).toEqual([]);
    expect(stats.dropped.way).toBe(1);
  });

  it.each(['path', 'rail'] as const)('keeps trunks off a %s', (cls) => {
    const [tree] = run(lone, [mapped(line([100, 200], [300, 200]), { class: cls })]).trees;
    expect(Math.abs((tree?.y ?? 300) - 200)).toBeGreaterThan(1);
  });

  it('keeps off a river that is only a line on the map', () => {
    const river = mapped(line([200, 100], [200, 300]), { class: 'water_river' });
    const [tree, ...others] = run(lone, [river]).trees;
    expect(others).toEqual([]);
    expect(Math.abs(tree!.x - 200)).toBeGreaterThan(2);
  });

  it('takes only high trees in a field', () => {
    const field = mapped(area(box(150, 150, 100, 100)), { class: 'farmland' });
    expect(run(lone, [field]).trees).toHaveLength(1);
    const { trees, stats } = run(crowns([200, 200, 5.8, 8]), [field]);
    expect(trees).toEqual([]);
    expect(stats.dropped.field).toBe(1);
  });

  it('keeps out of grounds that the city pack laid out', () => {
    const school = mapped(area(box(180, 180, 60, 60)), {
      id: 'osm:way/2',
      class: 'building_school',
    });
    expect(run(lone, [school]).trees).toHaveLength(1);
    const planted = mapped(point(230, 230), { id: 'cover:school/tree-1', class: 'tree' });
    const { trees, stats } = run(lone, [school, planted]);
    expect(trees).toEqual([]);
    expect(stats.dropped.site).toBe(1);
    // Without a mapped ground, it is what the site's features span.
    const spread = [
      [180, 180],
      [230, 180],
      [200, 230],
    ].map(([x, y], i) =>
      mapped(point(x!, y!), { id: `detail:plaza/bench-${i}`, class: 'seating' }),
    );
    expect(run(lone, spread).trees).toEqual([]);
    expect(run(lone, spread.slice(0, 1)).trees).toHaveLength(1);
    // The fields of a pack are farmland, not a site.
    const fields = spread.map(({ geometry }, i) =>
      mapped(geometry, { id: `detail:fields/plot-${i}`, class: 'farmland' }),
    );
    expect(run(lone, fields).trees).toHaveLength(1);
  });

  it('takes a park for laid out only from three curated things on', () => {
    const park = mapped(area(box(180, 180, 60, 60)), { id: 'osm:way/2', class: 'park' });
    const things = [185, 190, 195].map((x) =>
      mapped(point(x, 185), { id: `detail:park/bench-${x}`, class: 'seating' }),
    );
    expect(run(lone, [park, ...things.slice(1)]).trees).toHaveLength(1);
    const { trees, stats } = run(lone, [park, ...things]);
    expect(trees).toEqual([]);
    expect(stats.dropped.site).toBe(1);
  });

  it('keeps crowns off what a season sets up', () => {
    const fair = (gap: number) => [box(200 + gap, 150, 50, 100)];
    expect(run(lone, [], fair(7)).trees).toEqual([]);
    expect(run(lone, [], fair(14)).trees).toHaveLength(1);
  });
});

describe('woods', () => {
  /** Closed canopy, up and down by a few meters. */
  const canopy = (x: number, y: number) => 11 + 3 * Math.sin(x / 2.1) * Math.cos(y / 2.4);
  const wood =
    (x0: number, size: number): Heights =>
    (x, y) =>
      x > x0 && x < x0 + size && y > 100 && y < 100 + size ? canopy(x, y) : 0;
  const clearing =
    (heights: Heights, x0: number, y0: number, radius: number): Heights =>
    (x, y) =>
      Math.hypot(x - x0, y - y0) < radius ? 0 : heights(x, y);

  it('makes one area of closed canopy, with trees only round its edge', () => {
    const { features, woods, trees, stats } = run(wood(100, 80));
    expect(woods).toHaveLength(1);
    const [rings] = woods;
    expect(rings).toHaveLength(1);
    expect(rings![0]!.length).toBeLessThan(30);
    expect(rings![0]!.at(-1)).toEqual(rings![0]![0]);
    // Its edge is a few meters in, and the trees round it make up for that.
    expect(areaOf(rings![0]!)).toBeGreaterThan(5000);
    expect(areaOf(rings![0]!)).toBeLessThan(6400);
    expect(features[0]!.properties).toEqual({
      id: expect.stringMatching(/^canopy:wood\/[0-9a-z]+$/) as string,
      class: 'trees',
    });
    expect(features[0]!.tippecanoe.layer).toBe('landuse');
    const off = trees.map(({ x, y }) => Math.max(Math.abs(x - 140), Math.abs(y - 140)));
    expect(trees.length).toBeGreaterThan(10);
    expect(Math.min(...off)).toBeGreaterThan(32);
    expect(stats).toMatchObject({ woods: 1, woodsHa: 1 });
  });

  it('leaves small woods to single trees', () => {
    const { woods, trees } = run(wood(100, 35));
    expect(woods).toEqual([]);
    expect(trees.length).toBeGreaterThan(5);
  });

  it('cuts out large clearings only', () => {
    const holes = (radius: number) =>
      run(clearing(wood(100, 180), 190, 190, radius)).woods[0]!.slice(1);
    expect(holes(9)).toEqual([]);
    const [hole, ...others] = holes(35);
    expect(others).toEqual([]);
    expect(Math.abs(areaOf(hole!) - Math.PI * 35 ** 2)).toBeLessThan(900);
  });

  it('takes no block of one height for canopy: a cloud hid the ground', () => {
    const cloud: Heights = (x, y) => (x > 100 && x < 220 && y > 100 && y < 220 ? 14 : 0);
    expect(run(cloud).features).toEqual([]);
  });

  it('is left out where a wood is mapped', () => {
    const known = mapped(area(box(90, 90, 100, 100)), { class: 'trees' });
    expect(run(wood(100, 80), [known]).features).toEqual([]);
  });

  it.each(['farmland', 'grass'] as const)('is left out where somebody has traced %s', (cls) => {
    const field = mapped(area(box(90, 90, 100, 100)), { class: cls });
    const traced = { ...field, properties: { ...field.properties, traced: true } };
    const args = [gridOf(wood(100, 80)), config, territory, [], []] as const;
    const { features } = canopyFeatures([], ...args, [traced]);
    expect(features.filter(({ properties }) => properties.class === 'trees')).toEqual([]);
  });
});
