import { describe, expect, it } from 'vitest';
import { classId, Flags } from '../classes';
import { DUST } from '../life/dust';
import { dustNear, TRACK_M } from './dirt';
import {
  buildTileGeometry,
  createIdRegistry,
  EXTENT,
  hashString,
  metersPerUnit,
  type TileFeatureLike,
  type TileLayerLike,
} from './geometry';
import { ROAD_CODE, ROAD_STRIDE, RoadLine, RoadRank, RoadShape } from './road-records';
import { dustyKind, mappedKind, treeDust, treeDustGlsl, TREE_STRIDE } from './tree-records';

type At = [number, number];
const TILE = { z: 16, x: 55_194, y: 30_268 };
const UNIT = metersPerUnit(TILE);
const layer = (features: TileFeatureLike[]): TileLayerLike => ({
  extent: EXTENT,
  length: features.length,
  feature: (i) => features[i]!,
});
const line = (id: string, points: At[], props: TileFeatureLike['properties'] = {}) =>
  ({
    type: 2,
    properties: { id, class: 'road_minor', kind: 'highway=residential', width: 6, ...props },
    loadGeometry: () => [points.map(([x, y]) => ({ x, y }))],
  }) satisfies TileFeatureLike;
const tree = (id: string, [x, y]: At, variant?: string) =>
  ({
    type: 1,
    properties: { id, class: 'tree', height: 8, crown: 6, ...(variant && { variant }) },
    loadGeometry: () => [[{ x, y }]],
  }) satisfies TileFeatureLike;
const build = (features: TileFeatureLike[], unpaved?: string[], tile = TILE) =>
  buildTileGeometry(
    { roads: layer(features) },
    createIdRegistry(),
    tile,
    16,
    false,
    false,
    false,
    false,
    false,
    false,
    0,
    false,
    unpaved && new Set(unpaved),
  );
const records = (geo: ReturnType<typeof build>) => {
  const all = geo.roads?.records ?? new Float32Array();
  return Array.from({ length: all.length / ROAD_STRIDE }, (_, i) => {
    const record = [...all.subarray(i * ROAD_STRIDE, (i + 1) * ROAD_STRIDE)];
    const code = record[6]!;
    return {
      record,
      shape: code & 7,
      rank: (code >> ROAD_CODE.rank) & 3,
      line: (code >> ROAD_CODE.line) & 3,
      half: record[4]!,
    };
  });
};
const STREET: At[] = [
  [0, 1000],
  [4096, 1000],
];
const LANE: At[] = [
  [2000, 1000],
  [2000, 3000],
];
const units = (meters: number) => meters / UNIT;

describe('dirt roads', () => {
  it('say so in their records, and in the corners they share with a paved street', () => {
    const streets = [line('osm:way/1', STREET), line('osm:way/2', LANE)];
    const plain = records(build(streets));
    const dirt = records(build(streets, ['osm:way/2']));
    expect(plain.every((r) => r.line === RoadLine.none)).toBe(true);
    expect(dirt.map((r) => r.shape)).toEqual(plain.map((r) => r.shape));
    expect(dirt.map((r) => [...r.record.slice(0, 6), ...r.record.slice(7)])).toEqual(
      plain.map((r) => [...r.record.slice(0, 6), ...r.record.slice(7)]),
    );
    const own = (r: (typeof dirt)[number]) =>
      r.shape === RoadShape.corner || r.record[0] === r.record[2];
    expect(dirt.filter(own).length).toBeGreaterThan(2);
    for (const r of dirt) expect(r.line).toBe(own(r) ? RoadLine.dirt : RoadLine.none);
  });

  it('have no paint, however large they are', () => {
    const wide = { class: 'road_major', kind: 'highway=trunk', width: 12 };
    const [paved] = records(build([line('osm:way/1', STREET, wide)]));
    const [dirt] = records(build([line('osm:way/1', STREET, wide)], ['osm:way/1']));
    expect([paved!.line, paved!.record[9]]).toEqual([
      RoadLine.solid,
      expect.closeTo(4096 * UNIT, 0),
    ]);
    expect([dirt!.line, ...dirt!.record.slice(8)]).toEqual([RoadLine.dirt, 0, 0]);
    expect((dirt!.record[6]! >> ROAD_CODE.edged) & 1).toBe(0);
  });

  it('leave every other street, and a city without any, as they are', () => {
    const features = [
      line('osm:way/1', STREET),
      line('osm:way/2', LANE),
      line('osm:way/3', [[2000, 3000], [3000, 3500]], { class: 'path', kind: 'highway=track', width: 0 }), // prettier-ignore
      tree('osm:node/1', [2100, 2000]),
    ];
    expect(build(features, ['osm:way/9'])).toEqual(build(features));
  });

  it('draw a farm track as a narrow road under the streets it comes to', () => {
    const farm = line(
      'osm:way/3',
      [
        [2000, 1000],
        [2000, 3000],
      ],
      { class: 'path', kind: 'highway=track', width: 0 },
    );
    const street = line('osm:way/1', STREET);
    const without = records(build([street, farm]));
    const geo = build([street, farm], ['osm:way/3']);
    const [track, ...rest] = records(geo);
    expect(track).toMatchObject({
      shape: RoadShape.carriageway,
      rank: RoadRank.service,
      line: RoadLine.dirt,
      half: TRACK_M / 2,
    });
    expect(rest).toEqual(without);
    // The cells know it as the path that it is, as wide.
    const { positions, meta } = geo.fills;
    const xs: number[] = [];
    for (let v = 0; v < positions.length / 2; v++)
      if (meta[v * 4] === classId('path') && meta[v * 4 + 2]! & Flags.corridor)
        xs.push(positions[v * 2]!);
    expect(Math.min(...xs)).toBeCloseTo(2000 - units(TRACK_M / 2), -0.5);
    expect(Math.max(...xs)).toBeCloseTo(2000 + units(TRACK_M / 2), -0.5);
  });

  it('have no asphalt that ages, unlike the paved street beside them', () => {
    const keysOf = (unpaved?: string[]) => {
      const geo = build([line('osm:way/1', STREET), line('osm:way/2', LANE)], unpaved);
      return records(geo)
        .map((record, i) => ({ ...record, key: geo.roads!.keys![i]! }))
        .filter(({ shape }) => shape === RoadShape.carriageway);
    };
    expect(keysOf().every(({ key }) => key > 0)).toBe(true);
    const beside = keysOf(['osm:way/2']);
    expect(beside.some(({ key }) => key > 0)).toBe(true);
    for (const { key, line } of beside) expect(key > 0).toBe(line !== RoadLine.dirt);
  });

  it('are told to Life by the ids of their lines', () => {
    const streets = [line('osm:way/1', STREET), line('osm:way/2', LANE)];
    expect(build(streets, ['osm:way/2']).life.dirtLineIds).toEqual([hashString('osm:way/2')]);
    expect(build(streets).life).not.toHaveProperty('dirtLineIds');
  });
});

describe('dust on the trees', () => {
  it('fits beside their kind, for the shaders to read as before', () => {
    for (const kind of [0, 1, 2, 3])
      for (const dust of [0, 0.25, 1]) {
        const stored = Math.fround(dustyKind(kind, dust));
        expect(Math.trunc(stored + 0.5)).toBe(kind);
        expect(mappedKind(stored)).toBe(kind);
        expect(treeDust(stored)).toBeCloseTo(dust, 5);
      }
    expect(treeDustGlsl).toContain('float treeDust(float stored)');
  });

  it('is thickest beside a dirt road and ends where that is far', () => {
    const [near, far] = DUST.reach;
    const at = (meters: number): At => [2000 + units(3 + meters), 2000];
    const trees = [
      tree('osm:node/1', at(near - 1), 'palm'),
      tree('osm:node/2', at((near + far) / 2)),
      tree('osm:node/3', at(far + 1)),
    ];
    const stored = (unpaved?: string[]) => {
      const all = build([line('osm:way/2', LANE), ...trees], unpaved).trees!;
      return Array.from({ length: 3 }, (_, i) => [
        all[i * TREE_STRIDE]!,
        all[i * TREE_STRIDE + 5]!,
      ]).sort((a, b) => a[0]! - b[0]!);
    };
    expect(stored().map(([, kind]) => kind)).toEqual([1, 0, 0]);
    const dusty = stored(['osm:way/2']);
    expect(dusty.map(([, kind]) => mappedKind(kind!))).toEqual([1, 0, 0]);
    expect(treeDust(dusty[0]![1]!)).toBeCloseTo(1, 5);
    expect(treeDust(dusty[1]![1]!)).toBeCloseTo(0.5, 1);
    expect(treeDust(dusty[2]![1]!)).toBe(0);
  });

  it('is the same in both tiles that have a tree, and counts a road past the edge', () => {
    // A road that runs along 3 m past the tile's edge, and one across it, cut 80 units past either.
    const across = (cut: At): At[] => [[cut[0], 500], [cut[1], 700]]; // prettier-ignore
    const beside = 4096 + units(6);
    const west = [
      { points: [[beside, -80], [beside, 4176]], half: 3 },
      { points: across([-80, 4176]), half: 3 },
    ]; // prettier-ignore
    const east = [
      { points: [[beside - 4096, -80], [beside - 4096, 4176]], half: 3 },
      { points: [[-80, 500 + (200 * 4096) / 4256], [4176, 900]], half: 3 },
    ]; // prettier-ignore
    const roads = (all: typeof west) =>
      all.map(({ points, half }) => ({ half, points: points.map(([x, y]) => ({ x: x!, y: y! })) }));
    let dusty = 0;
    for (let x = 4016; x <= 4176; x += 16)
      for (const y of [300, 640, 696, 760, 2000]) {
        const one = dustNear(roads(west), { x, y }, UNIT);
        const other = dustNear(roads(east), { x: x - 4096, y }, UNIT);
        expect(one).toBeCloseTo(other, 1);
        dusty += one;
      }
    expect(dusty).toBeGreaterThan(20);
    expect(dustNear(roads(west), { x: 4090, y: 2000 }, UNIT)).toBe(1);
    expect(dustNear(roads(west), { x: 2000, y: 2000 }, UNIT)).toBe(0);
    expect(dustNear([], { x: 2000, y: 2000 }, UNIT)).toBe(0);
  });
});
