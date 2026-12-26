import { expect, it } from 'vitest';
import { readRoofColors, ROOF_COLORS, roofFrame, roofNumber, type RoofPlan } from '@atlas/shared';
import {
  buildTileGeometry,
  cutBySome,
  createIdRegistry,
  featureIndex,
  ID_BITS,
  lngLatToTile,
  paintedId,
  tileToLngLat,
  transferables,
  type TileFeatureLike,
} from './geometry';
import {
  classId,
  Flags,
  PAINT_MASK,
  OLD_ROOF_PAINTS,
  PastBit,
  ROOF_PAINT_COUNT,
  RoofMake,
  variantCode,
} from '../classes';
import { Paint } from './roof-paints';
import { plannedSurface, packRoofSurface, roofSurface, RoofShape, type RoofSurface } from './roofs';

const tile = { z: 16, x: 55193, y: 30264 };
const origin = tileToLngLat(tile, { x: 4080, y: 2000 });
const unit = roofFrame(origin).metersPerTileUnit(tile.z);
const plan: RoofPlan = {
  version: 1,
  origin,
  nodes: [
    { type: 'split', at: [0, 0], angleDeg: 90, negative: 1, positive: 2 },
    {
      type: 'roof',
      center: [60 * unit, 40 * unit],
      angleDeg: 0,
      halfLengthM: 60 * unit,
      halfWidthM: 40 * unit,
    },
    {
      type: 'roof',
      center: [-40 * unit, 100 * unit],
      angleDeg: 90,
      halfLengthM: 100 * unit,
      halfWidthM: 40 * unit,
    },
  ],
};
const ring = [
  [4000, 2000],
  [4200, 2000],
  [4200, 2080],
  [4080, 2080],
  [4080, 2200],
  [4000, 2200],
  [4000, 2000],
];
const building = (
  roof_plan?: string,
  extra: TileFeatureLike['properties'] = {},
): TileFeatureLike => ({
  type: 3,
  properties: {
    id: 'osm:way/1',
    class: 'building',
    height: 6,
    ...extra,
    ...(roof_plan ? { roof_plan } : {}),
  },
  loadGeometry: () => [ring.map(([x, y]) => ({ x: x!, y: y! }))],
});
const build = (features: TileFeatureLike[], z = tile.z) =>
  buildTileGeometry(
    { buildings: { extent: 4096, length: features.length, feature: (i) => features[i]! } },
    createIdRegistry(),
    { ...tile, z },
    16,
  );

it('keeps both wing axes, exact triangulated coverage and unchanged Life/selection identity', () => {
  const normal = build([building()]),
    split = build([building(JSON.stringify(plan))]);
  expect(split.life).toEqual(normal.life);
  expect(split.points).toEqual(normal.points);
  expect(new Set(Array.from(split.fills.ids, featureIndex))).toEqual(new Set([1]));
  const angles = new Set(Array.from(split.fills.meta).filter((_, i) => i % 4 === 3));
  expect(angles).toEqual(new Set([0, 128]));
  const { positions, indices } = split.fills;
  let area = 0;
  for (let i = 0; i < indices.length; i += 3) {
    const a = indices[i]! * 2,
      b = indices[i + 1]! * 2,
      c = indices[i + 2]! * 2;
    area +=
      Math.abs(
        (positions[b]! - positions[a]!) * (positions[c + 1]! - positions[a + 1]!) -
          (positions[b + 1]! - positions[a + 1]!) * (positions[c]! - positions[a]!),
      ) / 2;
  }
  expect(area).toBe(25600);
});
it('keeps mixed fill surfaces aligned and excludes parts, timber, flat roofs and grounds', () => {
  const features = [
    building(undefined, { id: 'flat', variant: 'flat' }),
    building(),
    building(undefined, { id: 'part', class: 'building_part' }),
    building(undefined, { id: 'wood', class: 'building_woodwork', variant: 'wood' }),
    building(undefined, { id: 'grounds', class: 'building_school', height: 0 }),
  ];
  const geo = build(features),
    fills = geo.fills;
  expect(fills.surfaceSize).toBe(4);
  expect(fills.surface).toBeInstanceOf(Int16Array);
  expect(fills.surface!.byteLength).toBe(fills.ids.length * 8);
  expect(fills.surface).toHaveLength(fills.ids.length * 4);
  for (let i = 0; i < fills.ids.length; i++) {
    const ridged = (fills.meta[i * 4 + 2]! & Flags.ridged) !== 0;
    expect(ridged).toBe(featureIndex(fills.ids[i]!) === 2);
    if (!ridged) expect(Array.from(fills.surface!.slice(i * 4, i * 4 + 4))).toEqual([0, 0, 0, 0]);
  }
  expect(build([features[0]!]).fills.surface).toBeUndefined();
  expect(build([building()], 14).fills.surface).toBeUndefined();
  expect(fills.meta).toContain(classId('building_woodwork'));
});
it('transfers each roof/crown buffer once and falls back on invalid or old plans', () => {
  const normal = build([building()]);
  for (const value of [
    '{',
    JSON.stringify({ ...plan, version: 2 }),
    JSON.stringify({ ...plan, nodes: [] }),
  ])
    expect(build([building(value)])).toEqual(normal);
  const geo = build([building(JSON.stringify(plan))]);
  const buffers = transferables(geo);
  expect(new Set(buffers).size).toBe(buffers.length);
  const received = structuredClone(geo, { transfer: buffers });
  expect(received.fills.surface!.length).toBe(received.fills.ids.length * 4);
  expect(received.fills.surface).toBeInstanceOf(Int16Array);
  expect(received.fills.surfaceScale).toBe(1 / 64);
  expect(buffers.every((buffer) => buffer.byteLength === 0)).toBe(true);
});

it('packs physical roof faces to within a step of the buffer', () => {
  for (const shape of [RoofShape.gabled, RoofShape.hipped, RoofShape.pyramidal]) {
    const samples: RoofSurface[] = [];
    for (const x of [-4, -2, 0, 2, 4])
      for (const y of [-2, -1, 0, 1, 2])
        samples.push(roofSurface({ x, y }, { x: 0, y: 0 }, 0, 5, 3, shape));
    const packed = packRoofSurface(Float32Array.from(samples.flat()), samples.length);
    expect(packed.surface).toBeInstanceOf(Int16Array);
    samples.forEach((sample, i) => {
      const decoded = Array.from(
        packed.surface.slice(i * 4, i * 4 + 4),
        (v, j) => v * (j === 3 ? 1 / 32767 : packed.surfaceScale!),
      ) as RoofSurface;
      decoded.forEach((v, j) =>
        expect(Math.abs(v - sample[j]!)).toBeLessThan(j === 3 ? 1 / 32767 : 1 / 128 + 0.00001),
      );
    });
  }
});
it('extends range without wrapping, zero-fills trailing non-roofs and retains tiny pyramid scales', () => {
  const source = new Float32Array([1000000, -1000000, 500000, 1]);
  const packed = packRoofSurface(source, 2);
  expect(packed.surfaceScale).toBeGreaterThan(1 / 64);
  expect(packed.surface[0]! * packed.surfaceScale!).toBeCloseTo(1000000);
  expect(packed.surface[1]! * packed.surfaceScale!).toBeCloseTo(-1000000);
  expect(Array.from(packed.surface.slice(4))).toEqual([0, 0, 0, 0]);
  const fallback = packRoofSurface(new Float32Array([1, 1, 0, 0.000001]), 2);
  expect(fallback.surface).toBeInstanceOf(Float32Array);
  expect(fallback.surface[3]).toBeGreaterThan(0);
  expect(Array.from(fallback.surface.slice(4))).toEqual([0, 0, 0, 0]);
  const widePyramid = packRoofSurface(new Float32Array([1, 1, 0, 2]), 1);
  expect(widePyramid.surface).toBeInstanceOf(Float32Array);
  expect(widePyramid.surface[3]).toBe(2);
});
it('preserves roof distances across neighboring and parent tiles in one world frame', () => {
  const leaf = plan.nodes[1]!;
  if (leaf.type !== 'roof') throw new Error('fixture');
  const world = tileToLngLat(tile, { x: 4100, y: 2040 });
  const reference = plannedSurface(
    lngLatToTile(tile, ...world),
    leaf,
    plan,
    lngLatToTile(tile, ...origin),
    tile.z,
    3,
  );
  for (const t of [
    { ...tile, x: tile.x + 1 },
    { z: 15, x: Math.floor(tile.x / 2), y: Math.floor(tile.y / 2) },
  ]) {
    const surface = plannedSurface(
      lngLatToTile(t, ...world),
      leaf,
      plan,
      lngLatToTile(t, ...origin),
      t.z,
      3,
    );
    surface.forEach((v, i) => expect(Math.abs(v - reference[i]!)).toBeLessThan(0.05));
  }
});
it('preserves holes while partitioning triangulated geometry', () => {
  const f = building(JSON.stringify(plan));
  const outer = f.loadGeometry()[0]!;
  f.loadGeometry = () => [
    outer,
    [
      { x: 4010, y: 2010 },
      { x: 4010, y: 2030 },
      { x: 4030, y: 2030 },
      { x: 4030, y: 2010 },
      { x: 4010, y: 2010 },
    ],
  ];
  const { fills } = build([f]);
  const inside = (x: number, y: number, a: number, b: number, c: number) => {
    const p = fills.positions;
    const cross = (i: number, j: number) =>
      (p[j * 2]! - p[i * 2]!) * (y - p[i * 2 + 1]!) -
      (p[j * 2 + 1]! - p[i * 2 + 1]!) * (x - p[i * 2]!);
    const signs = [cross(a, b), cross(b, c), cross(c, a)];
    return signs.every((s) => s >= 0) || signs.every((s) => s <= 0);
  };
  for (let i = 0; i < fills.indices.length; i += 3)
    expect(
      inside(4020, 2020, fills.indices[i]!, fills.indices[i + 1]!, fills.indices[i + 2]!),
    ).toBe(false);
});
it('classifies mapped roof shapes without interpreting timber or landmark parts as roofs', () => {
  for (const [value, expected] of [
    [undefined, 3],
    ['flat', 1],
    ['gabled', 2],
    ['hipped', 3],
    ['pyramidal', 4],
    ['dome', 2],
  ] as const)
    expect(variantCode('building', value)).toBe(expected);
  expect(variantCode('furniture', undefined)).toBe(0);
});
it('paints each house from its own id, the same in every tile, and leaves other classes plain', () => {
  const paintOf = (feature: TileFeatureLike, x = tile.x) => {
    const geo = buildTileGeometry(
      { buildings: { extent: 4096, length: 1, feature: () => feature } },
      createIdRegistry(),
      { ...tile, x },
      16,
    );
    const paints = new Set(Array.from(geo.fills.ids, (id) => (id >>> ID_BITS) & PAINT_MASK));
    expect(paints.size).toBe(1);
    return [...paints][0]!;
  };
  const houses = Array.from({ length: 60 }, (_, i) => building(undefined, { id: `osm:way/${i}` }));
  const paints = houses.map((house) => paintOf(house));
  expect(Math.min(...paints)).toBeGreaterThanOrEqual(1);
  expect(Math.max(...paints)).toBeLessThanOrEqual(ROOF_PAINT_COUNT);
  expect(new Set(paints).size).toBeGreaterThan(6);
  expect(houses.map((house) => paintOf(house, tile.x + 1))).toEqual(paints);
  expect(paintOf(building(undefined, { class: 'building_school' }))).toBe(0);
  expect(featureIndex(paintedId((1 << ID_BITS) - 1, 'a'))).toBe((1 << ID_BITS) - 1);
});
it('gives the houses of another year their roofs, and marks them and what is a guess', () => {
  const paintOf = (properties: TileFeatureLike['properties']) => {
    const feature = building(undefined, properties);
    const layer = { extent: 4096, length: 1, feature: () => feature };
    const geo = buildTileGeometry({ history: layer }, createIdRegistry(), tile, 16);
    return geo.fills.ids[0]! >>> ID_BITS;
  };
  for (const roof of ['thatch', 'old', 'broken'] as const)
    for (let i = 0; i < 12; i++) {
      const paint = paintOf({ id: `history/town/${i}`, past: 'guess', roof });
      expect(OLD_ROOF_PAINTS[roof]).toContain(paint & PAINT_MASK);
      expect(paint & ~PAINT_MASK).toBe(PastBit.past | PastBit.guess);
    }
  // A building of today that stands in for an old one keeps its own paint.
  const today = { id: 'osm:way/7' };
  expect(paintOf({ ...today, past: 'guess' }) & PAINT_MASK).toBe(
    paintedId(0, today.id) >>> ID_BITS,
  );
  expect(paintOf({ id: 'history/church', class: 'building_religious', past: 'known' })).toBe(
    PastBit.past,
  );
});
it('draws a house in the parts its quarter gives it, all of it once, and picks it as one', () => {
  const box = (id: string, extra: TileFeatureLike['properties'] = {}): TileFeatureLike => ({
    ...{ type: 3, properties: { id, class: 'building', height: 4, ...extra } },
    // 12 × 7 m or so, turned.
    loadGeometry: () => [[[2000, 2000], [2080, 2020], [2068, 2068], [1988, 2048], [2000, 2000]].map(([x, y]) => ({ x: x!, y: y! }))], // prettier-ignore
  });
  const quarters = { bounds: [123, 13, 124, 14] as [number, number, number, number], rows: ['w'] };
  const draw = (feature: TileFeatureLike, own = true) => {
    const layer = { extent: 4096, length: 1, feature: () => feature };
    return buildTileGeometry({ buildings: layer }, createIdRegistry(), tile, 16, false, false, false, false, false, false, 0, false, undefined, own ? quarters : undefined); // prettier-ignore
  };
  const covers = ({ fills }: ReturnType<typeof draw>) => {
    let area = 0;
    for (let i = 0; i < fills.indices.length; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => {
        const at = fills.indices[i + k]!;
        return [fills.positions[at * 2]!, fills.positions[at * 2 + 1]!] as const;
      });
      area += Math.abs((b![0] - a![0]) * (c![1] - a![1]) - (c![0] - a![0]) * (b![1] - a![1])) / 2;
    }
    return area;
  };
  const drawn = Array.from({ length: 40 }, (_, i) => draw(box(`osm:way/${i}`)));
  const plain = covers(draw(box('osm:way/0', { roof_shape: 'flat' }), false));
  for (const geo of drawn) {
    expect(Math.abs(covers(geo) / plain - 1)).toBeLessThan(0.03);
    expect(new Set(Array.from(geo.fills.ids, featureIndex)).size).toBe(1);
  }
  // Most have a room built on, of other sheets than the house.
  const mixed = drawn.filter(({ fills }) => new Set(fills.ids).size > 1);
  expect(mixed.length).toBeGreaterThan(8);
});

it('roofs both halves of a house alike whose quarters end at the border of two tiles', () => {
  const across = 360 / 2 ** tile.z;
  const border = ((tile.x + 1) / 2 ** tile.z) * 360 - 180;
  const quarters = { bounds: [border - across, 13, border + across, 14] as [number, number, number, number], rows: ['w1'] }; // prettier-ignore
  const paintOf = (id: string, x: number, from: number, to: number) => {
    const feature: TileFeatureLike = {
      ...{ type: 3, properties: { id, class: 'building', height: 4 } },
      loadGeometry: () => [[[from, 2000], [to, 2000], [to, 2060], [from, 2060], [from, 2000]].map(([px, py]) => ({ x: px!, y: py! }))], // prettier-ignore
    };
    const layer = { extent: 4096, length: 1, feature: () => feature };
    const { fills } = buildTileGeometry({ buildings: layer }, createIdRegistry(), { ...tile, x }, 16, false, false, false, false, false, false, 0, false, undefined, quarters); // prettier-ignore
    return new Set(Array.from(fills.ids, (of) => of >>> ID_BITS));
  };
  const ids = Array.from({ length: 40 }, (_, i) => `osm:way/${i}`);
  // 200 units long, of which each tile has what is up to 80 past its edge.
  for (const id of ids)
    expect(paintOf(id, tile.x, 3996, 4176)).toEqual(paintOf(id, tile.x + 1, -80, 100));
  // Those that lie in one of them go by their own quarter.
  const [west, east] = [ids.map((id) => paintOf(id, tile.x, 1000, 1100)), ids.map((id) => paintOf(id, tile.x + 1, 1000, 1100))]; // prettier-ignore
  expect(west).not.toEqual(east);
});

it('roofs what has been measured in its own color, and the rest as is usual on the block', () => {
  const colors = readRoofColors({
    bounds: [123, 13, 124, 14],
    own: { white: roofNumber('osm:way/1').toString(36), cobalt: roofNumber('osm:way/2').toString(36) }, // prettier-ignore
    mixes: [ROOF_COLORS.map((color) => Number(color === 'red'))],
    rows: ['.'],
  })!;
  const paints = (feature: TileFeatureLike, known = true) => {
    const layer = { extent: 4096, length: 1, feature: () => feature };
    const { fills } = buildTileGeometry({ buildings: layer }, createIdRegistry(), tile, 16, false, false, false, false, false, false, 0, false, undefined, undefined, undefined, undefined, true, undefined, undefined, undefined, known ? colors : undefined); // prettier-ignore
    return [...new Set(Array.from(fills.ids, (id) => (id >>> ID_BITS) & PAINT_MASK))];
  };
  const of = (id: string, extra: TileFeatureLike['properties'] = {}): TileFeatureLike => ({
    ...building(undefined, { id, ...extra }),
    loadGeometry: () => [[[2000, 2000], [2300, 2000], [2300, 2200], [2000, 2200], [2000, 2000]].map(([x, y]) => ({ x: x!, y: y! }))], // prettier-ignore
  });
  expect(paints(of('osm:way/1'))).toEqual([Paint.white]);
  expect(paints(of('osm:way/2'))).toEqual([Paint.cobalt]);
  for (let i = 3; i < 20; i++) expect(paints(of(`osm:way/${i}`))).toEqual([Paint.red]);
  // A landmark keeps its shape and class, but has the color it really has.
  const landmark = { landmark: true, class: 'building_market', height: 15 };
  expect(paints(of('osm:way/2', landmark))).toEqual([Paint.cobalt]);
  expect(paints(of('osm:way/2', landmark), false)).toEqual([0]);
});

it('gives a gas station a paved ground, and a roof that says it is one', () => {
  const station: TileFeatureLike = {
    ...building(undefined, { kind: 'amenity=fuel' }),
    loadGeometry: () => [[[2000, 2000], [2100, 2000], [2100, 2060], [2000, 2060], [2000, 2000]].map(([x, y]) => ({ x: x!, y: y! }))], // prettier-ignore
  };
  const { fills } = build([station]);
  const paved = [...fills.meta].filter((of, i) => i % 4 === 0 && of === classId('paving')).length;
  expect(paved).toBeGreaterThanOrEqual(4);
  expect([...fills.ids].some((id) => (id >>> ID_BITS & RoofMake.canopy) === RoofMake.canopy)).toBe(true); // prettier-ignore
});

it('knows a building that some tile has only a part of, in each tile that has any of it', () => {
  // West to east over the world, in units of the closest tiles, each of which keeps what is up to 80
  // units past its edges, and a tile a zoom out twice that.
  const of = (from: number, to: number) =>
    [16, 15].flatMap((z) => {
      const scale = 2 ** (16 - z);
      return Array.from({ length: 4 }, (_, x) => {
        const [low, high] = [from, to].map((at) => at / scale - x * 4096);
        if (high! <= -80 || low! >= 4176) return [];
        const clip = (at: number) => Math.round(Math.max(-80, Math.min(4176, at)));
        const [a, b] = [clip(low!), clip(high!)];
        const ring = [[a, 1000], [b, 1000], [b, 1050], [a, 1050]].map(([px, py]) => ({ x: px!, y: py! })); // prettier-ignore
        return [cutBySome(ring, { z, x, y: 5 }, 16)];
      }).flat();
    });
  const all = (answers: boolean[], is: boolean) => {
    expect(answers.length).toBeGreaterThan(1);
    expect(new Set(answers)).toEqual(new Set([is]));
  };
  all(of(1000, 1070), false);
  // Over the edge between two of them, or beside it, but whole in both.
  all(of(4060, 4130), false);
  all(of(4100, 4170), false);
  // Past what the first has of the second, and the other way round.
  all(of(4120, 4300), true);
  all(of(3900, 4030), true);
  all(of(3900, 4300), true);
  // Whole in the closest ones, but not a zoom out.
  all(of(8192 + 120, 8192 + 200), true);
});
