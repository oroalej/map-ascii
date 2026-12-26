/** The lights in a road (`studsOf`, grounds.ts): which of the mapped pieces have them, and how far. */
import type { Feature, Position } from 'geojson';
import { expect, it } from 'vitest';
import { studsOf } from './grounds';

const M = 1 / 111_195;
const COS = Math.cos((13.6 * Math.PI) / 180);
/** Meters east and north of the road's beginning. */
const place = (x: number, y: number): Position => [123.3 + (x * M) / COS, 13.6 + y * M];
const way = (id: string, ...spots: [number, number][]): Feature => ({
  type: 'Feature',
  properties: { id },
  geometry: { type: 'LineString', coordinates: spots.map(([x, y]) => place(x, y)) },
});
const MAPPED = [
  way('osm:way/1', [0, 0], [-100, 0]),
  // Drawn the other way round.
  way('osm:way/2', [-100, 200], [-100, 0]),
  way('osm:way/3', [-100, 200], [-300, 200]),
  way('osm:way/4', [900, 0], [990, 0]),
];
const lights = (ids: number[], length_m: number) =>
  studsOf(
    {
      name: 'Hill road',
      osm_ids: ids.map((id) => `osm:way/${id}`),
      line: [place(3, 0), place(-300, 200)] as [number, number][],
      ...{ length_m, every_m: 12, width_m: 6 },
    },
    MAPPED,
  );

it('follows the road from piece to piece, whichever way each is drawn, for as long as told', () => {
  const { ids, line, wide, every } = lights([1, 2, 3], 350);
  expect(ids).toEqual(['osm:way/1', 'osm:way/2', 'osm:way/3']);
  expect({ wide, every }).toEqual({ wide: 6, every: 12 });
  const spots = line.map(([lng, lat]) => [((lng - 123.3) / M) * COS, (lat - 13.6) / M]);
  const due = [[0, 0], [-100, 0], [-100, 200], [-150, 200]]; // prettier-ignore
  expect(spots).toHaveLength(due.length);
  for (const [i, [x, y]] of due.entries())
    expect(Math.hypot(spots[i]![0]! - x!, spots[i]![1]! - y!)).toBeLessThan(1.2);
});

it('says what is wrong with a road that the map doesn’t have so', () => {
  expect(() => lights([1, 9], 150)).toThrow('no road osm:way/9');
  expect(() => lights([1, 4], 150)).toThrow('osm:way/4 does not go on from there');
  expect(() => lights([1, 2], 80)).toThrow('no light lies on osm:way/2');
  expect(() => lights([1, 2], 900)).toThrow(/only (299|300) m of road for 900 m of lights/);
});
