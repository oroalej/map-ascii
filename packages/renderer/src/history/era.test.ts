import type { CityHistory } from '@atlas/shared';
import { expect, it } from 'vitest';
import type { TileFeatureLike, TileLayerLike } from '../raster/geometry';
import { EXTENT, tileToLngLat } from '../raster/tile-space';
import { clipLine, clipRing, createEraTiles } from './era';

const tile = { z: 16, x: 55_191, y: 30_270 };
const layer = (...properties: TileFeatureLike['properties'][]): TileLayerLike => ({
  extent: EXTENT,
  length: properties.length,
  feature: (i) => ({ type: 3, properties: properties[i]!, loadGeometry: () => [] }),
});
const propertiesIn = (layers: Readonly<Record<string, TileLayerLike>>) =>
  Object.values(layers).flatMap((l) =>
    Array.from({ length: l.length }, (_, i) => l.feature(i).properties),
  );
const at = (x: number, y: number) => tileToLngLat(tile, { x, y });
const box = (x: number, y: number, size: number) => [
  at(x, y),
  at(x + size, y),
  at(x + size, y + size),
  at(x, y + size),
  at(x, y),
];
const history: CityHistory = {
  stops: [],
  mapFrom: 2016,
  keep: ['water_area', 'water_river'],
  features: [
    {
      id: 'history/bend',
      class: 'water_river',
      name: 'River',
      start_year: 1500,
      end_year: 1834,
      approximate: true,
      replaces: ['way/2'],
      geometry: { type: 'LineString', coordinates: [at(0, 500), at(4000, 500)] },
    },
    {
      id: 'history/church',
      class: 'building_religious',
      name: 'Church',
      start_year: 1750,
      height: 12,
      geometry: { type: 'Polygon', coordinates: [box(1000, 1000, 200)] },
    },
  ],
  settlements: [
    {
      id: 'history/town',
      name: 'Town',
      start_year: 1573,
      end_year: 2016,
      houses: 20,
      ring: box(500, 700, 2000),
    },
  ],
  firstSeen: { '2018': ['way/8', 'way/9'] },
};
const present = {
  water: layer(
    { id: 'way/1', class: 'water_river' },
    { id: 'way/2', class: 'water_river' },
    { id: 'way/3', class: 'water_area', kind: 'leisure=swimming_pool' },
  ),
  buildings: layer(
    { id: 'way/7', class: 'building' },
    { id: 'way/8', class: 'building' },
    { id: 'site/part', class: 'building_part', detail_parent: 'way/9' },
  ),
};
const eras = createEraTiles(history);
const ids = (year: number) => propertiesIn(eras.layers(present, tile, year, 16)).map((p) => p.id);

it('leaves out of the present-day map what was first seen later, with its parts', () => {
  expect(ids(2016)).toEqual(['way/1', 'way/2', 'way/3', 'way/7']);
  expect(ids(2018)).toHaveLength(6);
});

it('shows an older year from its own records, and of today only the water it keeps', () => {
  const old = ids(1600);
  expect(old).toContain('way/1');
  expect(old).toContain('history/bend');
  for (const gone of ['way/2', 'way/3', 'way/7', 'history/church']) expect(old).not.toContain(gone);
  // The river's present bed is back once nothing stands in for it.
  expect(ids(1840)).toEqual(expect.arrayContaining(['way/2', 'history/church']));
});

it('marks what is a guess, and names buildings and towns', () => {
  const shown = propertiesIn(eras.layers({}, tile, 1800, 16));
  const houses = shown.filter((p) => String(p.id).startsWith('history/town/'));
  expect(houses).toHaveLength(20);
  expect(houses.every((p) => p.past === 'guess' && p.class === 'building')).toBe(true);
  expect(shown.find((p) => p.id === 'history/church')).toMatchObject({
    past: 'known',
    past_label: true,
    name: 'Church',
  });
  expect(shown).toContainEqual({ id: 'history/town#name', class: 'place_label', name: 'Town' });
});

it('grows the same groves in every tile they reach into, and none in a town', () => {
  const country = createEraTiles({ ...history, countryside: true });
  const groves = (x: number) =>
    propertiesIn(country.layers({}, { ...tile, x }, 1600, 16))
      .filter((p) => p.class === 'trees')
      .map((p) => p.id);
  const [west, east] = [groves(tile.x + 40), groves(tile.x + 41)];
  expect(west.length).toBeGreaterThan(3);
  expect(west.some((id) => east.includes(id))).toBe(true);
  const town = createEraTiles({
    ...history,
    countryside: true,
    settlements: [{ ...history.settlements[0]!, ring: box(-3000, -3000, 11_000) }],
  });
  const inTown = propertiesIn(town.layers({}, tile, 1600, 16));
  expect(inTown.filter((p) => p.class === 'trees' || p.class === 'grass')).toEqual([]);
});

it('cuts shapes to the tile and a margin', () => {
  const ring = clipRing([
    { x: -9000, y: 100 },
    { x: 9000, y: 100 },
    { x: 9000, y: 200 },
    { x: -9000, y: 200 },
    { x: -9000, y: 100 },
  ]);
  expect(Math.min(...ring.map((p) => p.x))).toBe(-96);
  expect(Math.max(...ring.map((p) => p.x))).toBe(EXTENT + 96);
  expect(ring[0]).toEqual(ring.at(-1));
  expect(clipRing(ring.map((p) => ({ x: p.x + 9000, y: p.y })))).toEqual([]);
  // Out of the tile and back in: two pieces.
  const line = [
    [100, 100],
    [100, 9000],
    [900, 9000],
    [900, 100],
  ].map(([x, y]) => ({ x: x!, y: y! }));
  expect(clipLine(line)).toEqual([line.slice(0, 2), line.slice(2)]);
});
