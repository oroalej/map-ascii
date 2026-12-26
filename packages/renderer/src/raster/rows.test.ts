import { packRing, tileToLngLat, type LngLat } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { TileFeatureLike } from './geometry';
import { withRows } from './rows';
import { EXTENT, metersPerUnit, type TilePoint } from './tile-space';

const tile = { z: 16, x: 55195, y: 30266 };
const m = 1 / metersPerUnit(tile);
const layer = (...features: TileFeatureLike[]) => ({ extent: EXTENT, length: features.length, feature: (i: number) => features[i]! }); // prettier-ignore
const p = (x: number, y: number): TilePoint => ({ x: Math.round(x * m), y: Math.round(y * m) });
const box = (x: number, y: number, size: number) => [p(x, y), p(x + size, y), p(x + size, y + size), p(x, y + size), p(x, y)]; // prettier-ignore
const feature = (type: 1 | 2 | 3, properties: TileFeatureLike['properties'], line: TilePoint[]): TileFeatureLike => ({ type, properties, loadGeometry: () => [line] }); // prettier-ignore
const all = (of: ReturnType<typeof layer> | undefined) => Array.from({ length: of?.length ?? 0 }, (_, i) => of!.feature(i)); // prettier-ignore
type Now = Record<string, ReturnType<typeof layer>>;

it('puts the houses of a row in place of the one long building, the same ones in both tiles of a border', () => {
  const corners = [p(520, 100), p(660, 100), p(660, 109), p(520, 109)];
  const ring = packRing(corners.map((at): LngLat => tileToLngLat(tile, at)));
  const next = { ...tile, x: tile.x + 1 };
  const row = { id: 'osm:way/7', class: 'building', name: 'Block 7', kind: 'building=terrace', height: 6 }; // prettier-ignore
  const housesIn = (of: typeof tile) => {
    const buildings = layer(feature(3, { ...row, roof_plan: '{}' }, box(520, 100, 9)), feature(3, { id: 'osm:way/8', class: 'building' }, box(10, 10, 9))); // prettier-ignore
    const sites = layer(feature(3, { class: 'row', id: 'osm:way/7', ring, long: 7, roofs: '0'.repeat(19) + '5' }, box(520, 100, 9))); // prettier-ignore
    const now = withRows({ buildings }, sites, of) as Now;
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
  const wide = (house: TileFeatureLike) => house.loadGeometry()[0]!.map(({ x }) => x);
  for (const house of both) {
    const twin = there.find(({ properties }) => properties.id === house.properties.id)!;
    if (Math.max(...wide(house)) < EXTENT + 90 && Math.min(...wide(twin)) > -90)
      expect(Math.min(...wide(house)) - EXTENT).toBeCloseTo(Math.min(...wide(twin)), 3);
  }
});

it('leaves the layers alone where no row is', () => {
  const layers = { buildings: layer() };
  expect(withRows(layers, undefined, tile)).toBe(layers);
  expect(withRows(layers, layer(feature(3, { class: 'site' }, box(0, 0, 9))), tile)).toBe(layers);
});
