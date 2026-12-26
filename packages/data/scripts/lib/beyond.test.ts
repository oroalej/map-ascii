import type { Geometry } from 'geojson';
import { expect, it } from 'vitest';
import type { AtlasFeature } from '../03-normalize';
import { beyondFeatures, splitHouses } from './beyond';
import { beyondTerritory, bboxPolygon, createTerritory, inTerritory } from './territory';

/** The camera goes over four squares of 0.1°; the city has the one in the southwest. */
const city = createTerritory([0, 0, 0.2, 0.2], bboxPolygon([0, 0, 0.1, 0.1]), [0, 0, 0.1, 0.1]);

const feature = (id: string, geometry: Geometry, zooms = [14, 16]): AtlasFeature => ({
  type: 'Feature',
  geometry,
  properties: { id, class: 'road_minor' },
  tippecanoe: { layer: 'roads', minzoom: zooms[0]!, maxzoom: zooms[1]! },
});
const line = (...coordinates: [number, number][]): Geometry => ({
  type: 'LineString',
  coordinates,
});

it("keeps what lies past the city's line, and whole what crosses it", () => {
  const crossing = line([0.05, 0.05], [0.15, 0.05]);
  const out = beyondFeatures(
    [
      feature('inside', line([0.01, 0.01], [0.02, 0.02])),
      feature('outside', line([0.15, 0.01], [0.16, 0.02])),
      feature('crossing', crossing),
      feature('house', bboxPolygon([0.09, 0.09, 0.11, 0.11])),
    ],
    city,
  );
  expect(out.map(({ properties }) => [properties.id, properties.whole])).toEqual([
    ['outside', undefined],
    ['crossing', true],
    ['house', true],
  ]);
  expect(out[1]!.geometry).toEqual(crossing);
});

it('starts no farther out than the camera goes, and leaves out what only shows from there', () => {
  const past = line([0.15, 0.01], [0.16, 0.02]);
  const out = beyondFeatures([feature('far', past, [6, 11]), feature('both', past, [6, 16])], city);
  expect(out.map(({ properties, tippecanoe }) => [properties.id, tippecanoe.minzoom])).toEqual([
    ['both', 15],
  ]);
});

it('turns the territory round', () => {
  const past = beyondTerritory(city)!;
  expect(inTerritory(0.15, 0.15, past)).toBe(true);
  expect(inTerritory(0.05, 0.05, past)).toBe(false);
  expect(beyondTerritory({ ...city, territory: null, void: null })).toBeUndefined();
});

it('sets the open buildings past the line apart, and nothing else', () => {
  const out = splitHouses(
    [
      feature('open:in', bboxPolygon([0.09, 0.05, 0.105, 0.06])),
      feature('open:out', bboxPolygon([0.095, 0.05, 0.12, 0.06])),
      feature('seen:out', bboxPolygon([0.13, 0.05, 0.14, 0.06])),
      feature('osm:way/1', bboxPolygon([0.15, 0.05, 0.16, 0.06])),
    ],
    city,
  );
  expect(out.map((side) => side.map(({ properties }) => properties.id))).toEqual([
    ['open:in', 'osm:way/1'],
    ['open:out', 'seen:out'],
  ]);
});
