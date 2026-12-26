import { roofFrame, type RoofPoint } from '@atlas/shared';
import type { TracedRoofs } from '@atlas/shared/schemas';
import { expect, test } from 'vitest';
import type { AtlasFeature } from '../03-normalize';
import { inHousesArchive } from './seen-houses';
import { gablesOf, hallSpans, mergeTracedRoofs, ridgePlan } from './traced-roofs';

const frame = roofFrame([123.19, 13.61]);
const closed = (...points: RoofPoint[]) => [...points, points[0]!];
const box = (x: number, y: number, w: number, h: number) =>
  closed([x, y], [x, y + h], [x + w, y + h], [x + w, y]);
const onMap = (ring: RoofPoint[]) => ring.map(frame.toLngLat);
const area = (ring: RoofPoint[]) =>
  Math.abs(
    ring.slice(1).reduce((sum, [x, y], i) => sum + ring[i]![0] * y - x * ring[i]![1], 0) / 2,
  );

const building = (id: string, ring: RoofPoint[], more = {}): AtlasFeature => ({
  type: 'Feature',
  geometry: { type: 'Polygon', coordinates: [onMap(ring)] },
  properties: { id, class: 'building', kind: 'building=yes', height: 6, ...more },
  tippecanoe: { layer: 'buildings', minzoom: 14, maxzoom: 16 },
});
const traced = (buildings: TracedRoofs['buildings']): TracedRoofs => ({
  id: 'roofs/test',
  title: 'Test',
  buildings,
  status: 'draft',
  sources: [{ title: 'Test' }],
});

test('a hall is cut into equal gables along its first side', () => {
  const spans = hallSpans(box(0, 0, 60, 40), 3);
  expect(spans).toHaveLength(3);
  for (const span of spans) expect(area(span)).toBeCloseTo(800, 6);
  // A corner cut off is missing from the last gable alone.
  const cut = hallSpans(closed([0, 0], [0, 40], [60, 40], [60, 10], [50, 0]), 3);
  expect(cut.map((span) => Math.round(area(span))).sort()).toEqual([750, 800, 800]);
});

test('a gable has its ridge along its longer side', () => {
  const [roof] = ridgePlan(onMap(box(0, 0, 15, 60))).nodes;
  expect(roof).toMatchObject({ type: 'roof', center: [0, 0], angleDeg: 90 });
  expect(roof).toMatchObject({ halfLengthM: 30, halfWidthM: 7.5 });
});

test('traced roofs take the place of what stands there, and keep what it is called', () => {
  const { features, stats } = mergeTracedRoofs(
    [
      building('osm:way/1', box(0, 0, 50, 50), { name: 'Mall', class: 'building_market' }),
      building('osm:way/2', box(10, 10, 20, 20)),
      // Mostly beside the traced roof, so it is another house.
      building('osm:way/3', box(55, 0, 20, 10)),
      building('osm:way/4', box(20, 20, 10, 10), { class: 'building_part' }),
    ],
    [
      traced([
        { id: 'osm:way/1', color: 'white', halls: [{ ring: onMap(box(0, 0, 60, 40)), spans: 2 }] },
        { id: 'roof/new', color: 'blue', halls: [{ ring: onMap(box(0, 100, 30, 40)), spans: 2 }] },
      ]),
    ],
    [
      { id: 'abc-0', source: 'Google', ring: onMap(box(5, 105, 10, 10)) },
      { id: 'def-0', source: 'Google', ring: onMap(box(500, 500, 10, 10)) },
      // Beside it as it is, and on it where the map has it.
      { id: '123-0', source: 'Off', ring: onMap(box(32, 105, 10, 10)) },
    ],
    [],
    { Off: [-6, 0] },
  );
  expect(stats).toEqual({ traced: 2, replaced: 3 });
  expect(features.map(({ properties: { id } }) => id)).toEqual([
    'osm:way/3',
    'osm:way/4',
    'osm:way/1',
    'roof/new',
  ]);
  const [mall, hall] = features.slice(2) as [AtlasFeature, AtlasFeature];
  expect(mall.properties).toMatchObject({ name: 'Mall', class: 'building_market', whole: true });
  expect(mall.properties.replaces).toBe('open:1230 open:abc0 osm:way/2');
  expect(hall.properties).toMatchObject({ class: 'building', roof_color: 'blue', height: 6 });
  expect([mall, hall].every(inHousesArchive)).toBe(true);
  // A mall is one slab; each gable of a hall has a ridge of its own.
  expect(gablesOf(mall)).toEqual([mall]);
  const gables = gablesOf(hall);
  expect(gables).toHaveLength(2);
  for (const { geometry, properties } of gables) {
    expect(geometry.type).toBe('Polygon');
    expect(properties.roof_plan).toContain('"angleDeg":90');
  }
});

test('a traced building that the map does not have is an error', () => {
  const missing = traced([
    { id: 'osm:way/9', color: 'white', halls: [{ ring: onMap(box(0, 0, 9, 9)) }] },
  ]);
  expect(() => mergeTracedRoofs([], [missing], [], [])).toThrow('osm:way/9 is no building');
});
