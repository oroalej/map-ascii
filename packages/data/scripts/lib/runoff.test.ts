import type { LngLat } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { AtlasFeature, AtlasProperties } from '../03-normalize';
import { runoffOf } from '../10-runoff';
import { localFrame } from './geo';
import { drain } from './runoff-flood';
import { offGround, streetGraph, type Spot } from './runoff-graph';
import { groundOf } from './runoff-ground';
import type { Heights } from './runoff-heights';
import { gather, knees } from './runoff-network';
import { buildingShapes, openWater } from './runoff-water';

/** Everything is in meters around the middle of a small town. */
const frame = localFrame([123, 13]);
const bounds: [number, number, number, number] = [
  ...frame.toLngLat([-1000, -1000]),
  ...frame.toLngLat([1000, 1000]),
];
const feature = (
  id: string,
  properties: Partial<AtlasProperties>,
  geometry: AtlasFeature['geometry'],
): AtlasFeature => ({
  type: 'Feature',
  geometry,
  properties: { id, class: 'road_minor', ...properties },
  tippecanoe: { layer: 'roads', minzoom: 13, maxzoom: 16 },
});
const line = (id: string, spots: Spot[], properties: Partial<AtlasProperties> = {}) =>
  feature(id, properties, { type: 'LineString', coordinates: spots.map(frame.toLngLat) });
const creek = (spots: Spot[]) => line('creek', spots, { class: 'water_stream' });
const box = (id: string, [x, y]: Spot, [w, h]: Spot, properties: Partial<AtlasProperties>) =>
  feature(id, properties, {
    type: 'Polygon',
    coordinates: [
      (
        [
          [x, y],
          [x + w, y],
          [x + w, y + h],
          [x, y + h],
          [x, y],
        ] as Spot[]
      ).map(frame.toLngLat),
    ],
  });
/** Houses all around, for the ground to count as built up. */
const houses = Array.from({ length: 17 * 17 }, (_, i) =>
  box(`house-${i}`, [(i % 17) * 50 - 422, Math.floor(i / 17) * 50 - 422], [10, 10], {
    class: 'building',
  }),
);

const land = (height: (x: number, y: number) => number): Heights => {
  const step = 10 / 111_320;
  const [west, north] = [bounds[0], bounds[3]];
  const across = Math.ceil((bounds[2] - west) / step) + 1;
  const down = Math.ceil((north - bounds[1]) / step) + 1;
  return {
    values: Float64Array.from({ length: across * down }, (_, i) =>
      height(
        ...frame.toMeters([west + (i % across) * step, north - Math.floor(i / across) * step]),
      ),
    ),
    across,
    down,
    west,
    north,
    step: [step, step],
  };
};
const tags = ({ properties }: AtlasFeature) => properties;
const run = (
  features: AtlasFeature[],
  height: (x: number, y: number) => number,
  shown?: (at: LngLat) => boolean,
) => runoffOf([...features, ...houses], tags, land(height), bounds, shown);
const spotsOf = ({ line }: { line: LngLat[] }) => line.map(frame.toMeters);
const near = (at: LngLat, [x, y]: Spot, meters: number) => {
  const [east, north] = frame.toMeters(at);
  expect(Math.hypot(east - x, north - y)).toBeLessThan(meters);
};

describe('a street down a hillside', () => {
  const street = line('street', [
    [0, 0],
    [400, 0],
  ]);
  const water = creek([
    [406, 300],
    [406, -300],
  ]);
  const down = (x: number) => 20 - 0.03 * x;

  it('carries its rain to the creek at its foot, more and more of it', () => {
    const { streams, mouths } = run([street, water], down);
    expect(streams).toHaveLength(1);
    const [stream] = streams;
    const spots = spotsOf(stream!);
    expect(spots[0]![0]).toBeLessThan(60);
    near(stream!.line.at(-1)!, [400, 0], 0.1);
    expect(stream).toMatchObject({ slope: 30, half: 3 });
    expect(stream!.next).toBeUndefined();
    expect(stream!.area[0]).toBeLessThan(0.3);
    // 60 m on both sides, and around its upper end, but for what lies nearer to the creek.
    expect(stream!.area[1]).toBeGreaterThan(4.4);
    expect(stream!.area[1]).toBeLessThan(5.6);
    expect(mouths).toHaveLength(1);
    // The creek runs south, and takes it along.
    expect(mouths[0]).toMatchObject({ into: 'water', from: 0, way: 180, area: stream!.area[1] });
    near(mouths[0]!.at, [406, 0], 0.1);
  });

  it('keeps its rain where fields lie around it, but for its verges', () => {
    const { mouths } = runoffOf([street, water], tags, land(down), bounds);
    expect(mouths[0]!.area).toBeCloseTo(0.8, 0);
  });

  it('pours straight off the bank of a river', () => {
    const river = box('river', [410, -500], [60, 1000], { class: 'water_area' });
    const { mouths } = run([street, river], down);
    expect(mouths[0]).toMatchObject({ into: 'water', way: 90 });
    near(mouths[0]!.at, [410, 0], 0.1);
  });

  it('leaves a pond alone', () => {
    const pond = box('pond', [405, -5], [10, 10], { class: 'water_area' });
    expect(run([street, pond], down).mouths[0]!.into).toBe('land');
  });

  it('ends where the map does, though the land goes on', () => {
    const { streams, mouths } = run([street, water], down, (at) => frame.toMeters(at)[0] < 210);
    expect(streams).toHaveLength(1);
    expect(spotsOf(streams[0]!).at(-1)![0]).toBeCloseTo(200, 0);
    expect(mouths).toEqual([]);
  });

  it('says anew how steep it is, and how wide, where that changes', () => {
    const wide = line(
      'wide',
      [
        [400, 0],
        [600, 0],
      ],
      { width: 10 },
    );
    const foot = creek([
      [606, 300],
      [606, -300],
    ]);
    const steepAtFirst = (x: number) => (x < 200 ? 30 - 0.06 * x : 18 - 0.01 * (x - 200));
    const { streams } = run([street, wide, foot], steepAtFirst);
    expect(streams.map(({ half }) => half)).toEqual([3, 3, 5]);
    expect(streams.map(({ next }) => next)).toEqual([1, 2, undefined]);
    expect(streams[0]!.slope).toBeCloseTo(60, -1);
    expect(streams[1]!.slope).toBeCloseTo(10, -1);
    near(streams[0]!.line.at(-1)!, [200, 0], 26);
    expect(streams[1]!.line[0]).toEqual(streams[0]!.line.at(-1));
    expect(streams[1]!.area[0]).toBe(streams[0]!.area[1]);
  });
});

describe('a street over a river', () => {
  const river = box('river', [-20, -500], [40, 1000], { class: 'water_area' });
  const valley = (x: number) => 5 + 0.03 * Math.abs(x);
  const west = line('west', [
    [-300, 0],
    [-25, 0],
  ]);
  const east = line('east', [
    [25, 0],
    [300, 0],
  ]);
  const bridge = line(
    'bridge',
    [
      [-25, 0],
      [25, 0],
    ],
    { bridge: 'yes' },
  );

  it('gives its rain to the river at both ends of the bridge, and nothing from it', () => {
    const { streams, mouths } = run([river, west, bridge, east], valley);
    for (const { line } of streams)
      for (const at of line) expect(Math.abs(frame.toMeters(at)[0])).toBeGreaterThan(24.9);
    expect(mouths.map(({ into, way }) => [into, way]).sort()).toEqual([
      ['water', 270],
      ['water', 90],
    ]);
  });

  it('is no way down to it from the bridge of another street', () => {
    // It runs along the bank, 45 m from the river, and passes under the approach.
    const approach = line(
      'approach',
      [
        [-300, 0],
        [-25, 0],
      ],
      { layer: '1' } as Partial<AtlasProperties>,
    );
    const along = line('along', [
      [-65, 300],
      [-65, 0],
      [-65, -300],
    ]);
    const { mouths } = run([river, approach, bridge, along], (_, y) => 10 + 0.02 * y);
    expect(mouths.map(({ into }) => into)).toEqual(['land']);
  });

  it('knows what is at ground level', () => {
    for (const above of [{ bridge: 'viaduct' }, { tunnel: 'yes' }, { layer: '-1' }])
      expect(offGround(above)).toBe(true);
    for (const level of [{}, { bridge: 'no' }, { tunnel: 'building_passage' }, { layer: '0' }])
      expect(offGround(level)).toBe(false);
  });
});

describe('low land without mapped water', () => {
  const street = line('street', [
    [-300, 0],
    [300, 0],
  ]);
  const water = creek([
    [306, 300],
    [306, -300],
  ]);
  const hollow = (deep: number) => (x: number) =>
    10 - 0.001 * x - deep * Math.max(0, 1 - Math.abs(x + 100) / 100);

  it('takes the rain in where it is deep', () => {
    const { mouths } = run([street, water], hollow(4));
    expect(mouths.map(({ into }) => into).sort()).toEqual(['land', 'water']);
    near(mouths.find(({ into }) => into === 'land')!.at, [-100, 0], 15);
  });

  it('fills up and runs on where it is shallow', () => {
    const { streams, mouths } = run([street, water], hollow(1.6));
    expect(mouths.map(({ into }) => into)).toEqual(['water']);
    // To the hollow, into it, and out of it against the measured slope.
    expect(streams.map(({ slope }) => slope > 10)).toEqual([false, true, false]);
    expect(streams[2]!.slope).toBe(0);
  });
});

describe('a town of crossing streets on rough land', () => {
  const streets = Array.from({ length: 9 }, (_, i) => (i - 4) * 100).flatMap((at) => {
    const along = Array.from({ length: 9 }, (_, i) => (i - 4) * 100);
    return [
      line(
        `row-${at}`,
        along.map((x): Spot => [x, at]),
      ),
      line(
        `column-${at}`,
        along.map((y): Spot => [at, y]),
      ),
    ];
  });
  const water = creek([
    [-405, 450],
    [-405, -450],
  ]);
  const rough = (x: number, y: number) =>
    8 + 0.004 * x + Math.sin(x / 70) + 0.8 * Math.sin(y / 45 + x / 130);
  const network = run([...streets, water], rough);

  it('runs down the filled land from every corner of it, never up and never around', () => {
    const graph = streetGraph(streets, tags, frame, bounds);
    const heights = graph.spots.map((spot) => rough(...spot));
    const out = new Set(graph.spots.flatMap(([x], i) => (x < -399 ? [i] : [])));
    const { next, by, levels } = drain(graph, heights, out);
    const wrong = graph.spots.flatMap((_, node) => {
      const to = next[node]!;
      if (out.has(node)) return to < 0 ? [] : [node];
      const { a, b } = graph.pieces[by[node]!]!;
      const joined = (a === node && b === to) || (b === node && a === to);
      return joined && levels[to]! < levels[node]! && levels[node]! >= heights[node]! ? [] : [node];
    });
    expect(out.size).toBeGreaterThan(5);
    expect(wrong).toEqual([]);
  });

  it('leaves each corner by one street', () => {
    const starts = network.streams.map(({ line }) => line[0]!.join());
    expect(new Set(starts).size).toBe(starts.length);
    expect(network.streams.length).toBeGreaterThan(30);
  });

  it('comes to as much ground at its mouths as it gathered on the way', () => {
    const { streams, mouths } = network;
    const joined = streams.map(() => 0);
    for (const { next, line, area } of streams) {
      expect(area[1]).toBeGreaterThanOrEqual(area[0]);
      if (next === undefined) continue;
      expect(line.at(-1)).toEqual(streams[next]!.line[0]);
      joined[next]! += area[1];
    }
    streams.forEach(({ area }, i) => expect(area[0]).toBeGreaterThanOrEqual(joined[i]! - 1e-9));
    const total = mouths.reduce((sum, { area }) => sum + area, 0);
    const graph = streetGraph(streets, tags, frame, bounds);
    const ground = groundOf(graph, openWater([water], frame), buildingShapes(houses, frame));
    const all = [...ground.a, ...ground.b].reduce((sum, area) => sum + area, 0);
    expect(all).toBeGreaterThan(60);
    // What reaches no mouth is too little for a stream.
    expect(total).toBeLessThanOrEqual(all + 1e-9);
    expect(total).toBeGreaterThan(0.98 * all);
    for (const { from, area } of mouths) {
      expect(streams[from]!.next).toBeUndefined();
      expect(area).toBeGreaterThanOrEqual(streams[from]!.area[1]);
    }
  });

  it('comes out the same each time', () => {
    expect(run([...streets, water], rough)).toEqual(network);
  });
});

describe('the ridge of a street', () => {
  const graph = streetGraph(
    [
      line('street', [
        [0, 0],
        [20, 0],
      ]),
    ],
    tags,
    frame,
    bounds,
  );
  const ground = { a: Float64Array.of(0.2), b: Float64Array.of(0.3) };
  const into = (...levels: number[]) => {
    const none = Int32Array.of(-1, -1);
    const drainage = { levels: Float64Array.from(levels), next: none, by: none, dips: new Set([]) };
    return [...gather(graph, drainage, ground).into];
  };

  it('parts the rain in the middle where it is flat, and sheds it to one side where it is not', () => {
    expect(into(5, 5)).toEqual([0.2, 0.3]);
    expect(into(5, 5.5)).toEqual([0.5, 0]);
    expect(into(5.5, 5)).toEqual([0, 0.5]);
  });
});

describe('knees of a slope', () => {
  const along = [0, 25, 50, 75, 100, 125, 150];

  it('are where it falls much more steeply, or less', () => {
    expect(knees(along, [10, 10, 10, 10, 8, 6, 4])).toEqual([0, 3, 6]);
    expect(knees(along, [16, 13, 10, 7, 6, 5, 4])).toEqual([0, 3, 6]);
  });

  it('are not on an even slope, where it only wavers, or right by an end', () => {
    expect(knees(along, [16, 14, 12, 10, 8, 6, 4])).toEqual([0, 6]);
    expect(knees(along, [10, 10.1, 10, 10.1, 10, 9.9, 10])).toEqual([0, 6]);
    expect(knees([0, 25, 50], [10, 10, 5])).toEqual([0, 2]);
  });
});
