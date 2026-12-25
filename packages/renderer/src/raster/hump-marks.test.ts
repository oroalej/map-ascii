import { describe, expect, it } from 'vitest';
import { HUMP_STRIDE } from '../life/hump-sites';
import { buildTileGeometry, createIdRegistry, type TileFeatureLike } from './geometry';
import { ROAD_STRIDE, RoadShape } from './road-records';
import { MARK_STRIDE, TileMark, tileMarks } from './tile-marks';

type Ring = [number, number][];
const feature = (
  type: TileFeatureLike['type'],
  properties: TileFeatureLike['properties'],
  ring: Ring,
): TileFeatureLike => ({
  type,
  properties: { id: 'way/1', ...properties },
  loadGeometry: () => [ring.map(([x, y]) => ({ x, y }))],
});
const box = (x: number, y: number, size: number): Ring => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y],
];
/** A street from west to east, by a school in the middle of the tile. */
const town = (
  { street = {}, kind = 'amenity=school' }: { street?: object; kind?: string } = {},
  z = 16,
  humps = true,
  unpaved?: ReadonlySet<string>,
) => {
  const features = [
    feature(3, { id: 'way/2', class: 'building_school', kind, height: 8 }, box(1950, 2100, 200)),
    feature(2, { class: 'road_mid', kind: 'highway=tertiary', width: 7, ...street }, [
      [300, 2048],
      [3800, 2048],
    ]),
  ];
  const layer = { extent: 4096, length: features.length, feature: (i: number) => features[i]! };
  const off = [false, false, false, false, false, false, 0] as const;
  return buildTileGeometry(
    { map: layer },
    createIdRegistry(),
    { z, x: 55192, y: 30266 },
    16,
    ...off,
    humps,
    unpaved,
  );
};
const drawn = (geometry: ReturnType<typeof town>) => {
  const records = geometry.roads!.records;
  return Array.from({ length: records.length / ROAD_STRIDE }, (_, i) =>
    records.subarray(i * ROAD_STRIDE, (i + 1) * ROAD_STRIDE),
  ).filter((record) => (record[6]! & 7) === RoadShape.hump);
};

describe('the speed humps of a tile', () => {
  it('are drawn where the traffic slows down for them, and listed in the legend', () => {
    const geometry = town();
    const { humps } = geometry.life;
    expect(humps).toHaveLength(HUMP_STRIDE);
    const [x, y, , , width] = humps!;
    const [record, ...more] = drawn(geometry);
    expect(more).toHaveLength(0);
    expect((record![0]! + record![2]!) / 2).toBeCloseTo(x!, 1);
    expect((record![1]! + record![3]!) / 2).toBeCloseTo(y!, 1);
    expect(record![4]! * 2).toBeCloseTo(width!);
    const marks = tileMarks(geometry)!;
    const kinds = Array.from(
      { length: marks.length / MARK_STRIDE },
      (_, i) => marks[i * MARK_STRIDE],
    );
    expect(kinds.filter((kind) => kind === TileMark.hump)).toHaveLength(1);
  });

  it.each([
    ['in a pack that does not place them', () => town({}, 16, false)],
    ['in the coarser tiles', () => town({}, 15)],
    ['on a main street', () => town({ street: { kind: 'highway=secondary' } })],
    ['on a dirt road', () => town({}, 16, true, new Set(['way/1']))],
    ['on a street of the past', () => town({ street: { past: true } })],
    ['by another building', () => town({ kind: 'building=yes' })],
  ])('are none %s', (_, build) => {
    const geometry = build();
    expect(geometry.life.humps).toBeUndefined();
    if (geometry.roads) expect(drawn(geometry)).toHaveLength(0);
  });
});
