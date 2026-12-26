import { packRing, tileToLngLat, type LngLat } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { TileFeatureLike } from './geometry';
import { SITES, withSites } from './sites';
import { EXTENT, metersPerUnit, type TilePoint } from './tile-space';

const tile = { z: 16, x: 55195, y: 30266 };
const m = 1 / metersPerUnit(tile);
const layer = (...features: TileFeatureLike[]) => ({ extent: EXTENT, length: features.length, feature: (i: number) => features[i]! }); // prettier-ignore
const p = (x: number, y: number): TilePoint => ({ x: Math.round(x * m), y: Math.round(y * m) });
const box = (x: number, y: number, size: number) => [p(x, y), p(x + size, y), p(x + size, y + size), p(x, y + size), p(x, y)]; // prettier-ignore
const feature = (type: 1 | 2 | 3, properties: TileFeatureLike['properties'], line: TilePoint[]): TileFeatureLike => ({ type, properties, loadGeometry: () => [line] }); // prettier-ignore
const all = (of: ReturnType<typeof layer> | undefined) => Array.from({ length: of?.length ?? 0 }, (_, i) => of!.feature(i)); // prettier-ignore
type Now = Record<string, ReturnType<typeof layer>>;

it('leaves a tile without sites as it is', () => {
  const roads = layer();
  const { layers, trucks } = withSites({ roads }, tile);
  expect(layers).toEqual({ roads });
  expect(layers.roads).toBe(roads);
  expect(trucks).toBeUndefined();
});

it('clears the fields and trees that an estate was built on, and nothing else', () => {
  const ground = layer(
    feature(3, { class: 'farmland' }, box(120, 120, 20)),
    feature(3, { class: 'farmland' }, box(400, 120, 20)),
    feature(1, { class: 'tree' }, [p(130, 130)]),
    feature(3, { class: 'building' }, box(120, 120, 9)),
  );
  const { layers } = withSites({ ground, [SITES]: layer(feature(3, { class: 'site' }, box(100, 100, 100))) }, tile); // prettier-ignore
  expect(all((layers as Now).ground)).toEqual([ground.feature(1), ground.feature(3)]);
  expect(layers[SITES]).toBeUndefined();
});

it('goes through the patches of a wood or a meadow one by one, each with its holes', () => {
  const [there, hole, elsewhere] = [box(110, 110, 30), box(118, 118, 8).reverse(), box(400, 110, 300)]; // prettier-ignore
  const grass: TileFeatureLike = { type: 3, properties: { class: 'grass' }, loadGeometry: () => [there, hole, elsewhere] }; // prettier-ignore
  const { layers } = withSites({ greens: layer(grass), [SITES]: layer(feature(3, { class: 'site' }, box(100, 100, 100))) }, tile); // prettier-ignore
  expect(all((layers as Now).greens).map((one) => one.loadGeometry())).toEqual([[elsewhere]]);
});

it('tells where trucks stand, and which way they face', () => {
  const { trucks } = withSites({ [SITES]: layer(feature(1, { class: 'truck', bearing: 90 }, [p(50, 60)])) }, tile); // prettier-ignore
  const { x, y } = p(50, 60);
  expect([...trucks!]).toEqual([x, y, 1, expect.closeTo(0)]);
});

it('has the grass take the streets where no house came, but for the clear ones, for cattle', () => {
  const roads = layer(
    feature(2, { class: 'road_minor', id: 'osm:way/1', width: 6 }, [p(110, 150), p(400, 150)]),
    feature(2, { class: 'road_minor', id: 'osm:way/2', width: 6 }, [p(250, 110), p(250, 400)]),
    feature(2, { class: 'road_minor', id: 'osm:way/3', width: 6 }, [p(10, 50), p(400, 50)]),
    feature(2, { class: 'road_minor', id: 'osm:way/9', width: 6 }, [p(20, 300), p(200, 300)]),
  );
  const sites = layer(feature(3, { id: 'laid:a', class: 'overgrown', clear: 'osm:way/2 osm:way/9' }, box(100, 100, 310))); // prettier-ignore
  const now = withSites({ roads, [SITES]: sites }, tile).layers as Now;
  const [worn, clear, outside, before, after] = all(now.roads);
  expect(worn!.properties).toMatchObject({ closed: true, made: 'earth' });
  expect(worn!.properties.width).toBeLessThan(6);
  const pieces = worn!.loadGeometry();
  expect(pieces.length).toBeGreaterThan(1);
  const left = pieces.reduce((sum, line) => sum + (line.at(-1)!.x - line[0]!.x), 0) / m;
  expect(left).toBeGreaterThan(100);
  expect(left).toBeLessThan(270);
  expect(clear!.properties).toMatchObject({ closed: true, made: 'earth', width: 6 });
  expect(clear!.loadGeometry()).toHaveLength(1);
  expect(outside).toBe(roads.feature(2));
  // One that leads there is an ordinary street as far as the grass, in whichever tile it lies.
  expect(before!.properties).toBe(roads.feature(3).properties);
  expect(after!.properties).toMatchObject({ id: 'osm:way/9', closed: true, width: 6 });
  const [[start, end], [from, to]] = [before!.loadGeometry()[0]!, after!.loadGeometry()[0]!];
  expect([start, to]).toEqual([p(20, 300), p(200, 300)]);
  expect(end).toEqual(from);
  expect(Math.abs(end!.x / m - 100)).toBeLessThan(4);
  expect(all(now[SITES]).map(({ properties }) => properties)).toEqual([
    { id: 'laid:a', class: 'farmland', wild: true },
  ]);
});

it('puts the houses of a row in place of the one long building, the same ones in both tiles of a border', () => {
  const corners = [p(520, 100), p(660, 100), p(660, 109), p(520, 109)];
  const ring = packRing(corners.map((at): LngLat => tileToLngLat(tile, at)));
  const next = { ...tile, x: tile.x + 1 };
  const row = { id: 'osm:way/7', class: 'building', name: 'Block 7', kind: 'building=terrace', height: 6 }; // prettier-ignore
  const housesIn = (of: typeof tile) => {
    const buildings = layer(feature(3, { ...row, roof_plan: '{}' }, box(520, 100, 9)), feature(3, { id: 'osm:way/8', class: 'building' }, box(10, 10, 9))); // prettier-ignore
    const sites = layer(feature(3, { class: 'row', id: 'osm:way/7', ring, long: 7, roofs: '0'.repeat(19) + '5' }, box(520, 100, 9))); // prettier-ignore
    const now = withSites({ buildings, [SITES]: sites }, of).layers as Now;
    expect(all(now.buildings).at(-1)!.properties.id).toBe('osm:way/8');
    return all(now.buildings).slice(0, -1);
  };
  const [here, there] = [housesIn(tile), housesIn(next)];
  const ids = new Set([...here, ...there].map(({ properties }) => properties.id));
  expect([...ids]).toEqual(Array.from({ length: 20 }, (_, i) => `osm:way/7/${i}`));
  expect(here.length).toBeLessThan(20);
  expect(here[0]!.properties).toEqual({ ...row, id: 'osm:way/7/0', roof: 'white', worn: true });
  expect(there.at(-1)!.properties.roof).toBe('red');
  // One that lies whole in the buffers of both has one place on the globe.
  const both = here.filter(({ properties: { id } }) => there.some((other) => other.properties.id === id)); // prettier-ignore
  const wide = ({ loadGeometry }: TileFeatureLike) => loadGeometry()[0]!.map(({ x }) => x);
  for (const house of both) {
    const twin = there.find(({ properties }) => properties.id === house.properties.id)!;
    if (Math.max(...wide(house)) < EXTENT + 90 && Math.min(...wide(twin)) > -90)
      expect(Math.min(...wide(house)) - EXTENT).toBeCloseTo(Math.min(...wide(twin)), 3);
  }
});
