import { expect, it } from 'vitest';
import { classId, Flags, type RenderClass } from '../classes';
import { cellHash } from '../glyphs/select';
import { RoadRank, RoadShape } from './road-records';
import { RoadBuilder } from './roads';
import { HEDGE, MARK_STRIDE, TileMark, tileMarks, WALK } from './tile-marks';
import { wallRecords } from './wall-records';

const pointsOf = (...points: [x: number, y: number, cls: RenderClass, variant: number][]) => ({
  positions: Int16Array.from(points.flatMap(([x, y]) => [x, y])),
  meta: Uint8Array.from(points.flatMap(([, , cls, variant]) => [classId(cls), 0, 0, variant])),
  indices: new Uint32Array(),
});
const NONE = pointsOf();
const list = (marks: Float32Array | undefined) =>
  Array.from({ length: (marks?.length ?? 0) / MARK_STRIDE }, (_, i) => [
    ...marks!.slice(i * MARK_STRIDE, (i + 1) * MARK_STRIDE),
  ]);

it('keeps the furniture that has a drawing: no tree, and no pole, whose flag is a fixture', () => {
  const kept = (cls: RenderClass) =>
    Array.from({ length: 10 }, (_, variant) => variant).filter((variant) => {
      const marks = tileMarks({ points: pointsOf([10, 20, cls, variant]), fills: NONE });
      if (marks) expect(list(marks)).toEqual([[TileMark.furniture, 10, 20, 10, 20]]);
      return marks;
    });
  // `markVertex` in shaders/drawings/streets.ts has a stamp for these.
  expect(kept('furniture')).toEqual([1, 2, 4, 5, 6]);
  expect(kept('tree')).toEqual([]);
  expect(tileMarks({ points: pointsOf([1, 2, 'furniture', 0]), fills: NONE })).toBeUndefined();
});

it('lays a crosswalk and a stop line across the street, and an arrow along it', () => {
  const roads = new RoadBuilder();
  const street = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ];
  roads.line({ points: street, bends: [], width: 8, rank: RoadRank.mid, oneway: true, tag: 0 });
  const shapes = [RoadShape.crosswalk, RoadShape.stop, RoadShape.arrow];
  shapes.forEach((shape, i) =>
    roads.mark({ shape, at: { x: 120 + i * 30, y: 100 }, bearing: 90, width: 8 }),
  );
  // Half a meter a unit: a street 8 m wide is 16 units across.
  const all = list(tileMarks({ roads: roads.finish(0.5, 1000), points: NONE, fills: NONE }));
  const marks = all.filter(([kind]) => kind !== TileMark.verge);
  expect(marks.map(([shape]) => shape)).toEqual(shapes);
  const [crosswalk, stop, arrow] = marks.map((mark) => mark.slice(1));
  for (const [i, [ax, ay, bx, by]] of [crosswalk!, stop!].entries()) {
    expect(ax).toBeCloseTo(120 + i * 30, 3);
    expect(bx).toBeCloseTo(120 + i * 30, 3);
    expect([Math.min(ay!, by!), Math.max(ay!, by!)].map(Math.round)).toEqual([92, 108]);
  }
  const [ax, ay, bx, by] = arrow!;
  expect(ay).toBeCloseTo(100, 3);
  expect(by).toBeCloseTo(100, 3);
  expect((ax! + bx!) / 2).toBeCloseTo(180, 3);
  expect(Math.abs(ax! - bx!)).toBeGreaterThan(2);
});

/** The marks of a kind, without it. */
const of = (kind: number, marks: Float32Array | undefined) =>
  list(marks).flatMap(([what, ...line]) => (what === kind ? [line] : []));
const street = (rank: RoadRank) => {
  const roads = new RoadBuilder();
  const points = [
    { x: 100, y: 100 },
    { x: 200, y: 100 },
  ];
  roads.line({ points, bends: [], width: 8, rank, oneway: false, tag: 0 });
  return roads.finish(0.5, 1000);
};

it('looks for a sidewalk past either kerb of a street, but not of a service road', () => {
  const verges = (rank: RoadRank) =>
    of(TileMark.verge, tileMarks({ roads: street(rank), points: NONE, fills: NONE }));
  // 4 m to the kerb and half a sidewalk more, two units a meter.
  const off = (4 + WALK / 2) * 2;
  const sides = verges(RoadRank.minor).map(([, y]) => y!);
  expect(Math.min(...sides)).toBeCloseTo(100 - off, 3);
  expect(Math.max(...sides)).toBeCloseTo(100 + off, 3);
  expect(verges(RoadRank.service)).toEqual([]);
});

it('has the middle of every piece of a bridge, and of every drive', () => {
  const record = (y: number) => [10, y, 40, y, 5, 3, 0, 0, 0, 0];
  const roads = {
    ...street(RoadRank.minor),
    bridges: Float32Array.from([...record(100), ...record(120)]),
    drives: Float32Array.from(record(140)),
  };
  const marks = tileMarks({ roads, points: NONE, fills: NONE });
  expect(of(TileMark.bridge, marks)).toEqual([
    [10, 100, 40, 100],
    [10, 120, 40, 120],
  ]);
  expect(of(TileMark.drive, marks)).toEqual([[10, 140, 40, 140]]);
});

it('follows a mapped sidewalk along its middle, and no other path', () => {
  // A pad at a crossing, which a street has cut to five corners, and two stretches after it.
  const pad = [0, 0, 6, 0, 6, 3, 3, 6, 0, 6];
  const strips = [10, 20, 10, 24, 50, 24, 50, 20, 60, 20, 60, 24, 90, 24, 90, 20];
  const ground = (flags: number) => ({
    positions: Int16Array.from([...pad, ...strips]),
    meta: Uint8Array.from(Array.from({ length: 13 }, () => [classId('path'), 0, flags, 0]).flat()),
    indices: Uint32Array.from([
      ...[4, 0, 1, 1, 2, 3, 3, 4, 1],
      ...[5, 9].flatMap((at) => [at, at + 1, at + 2, at, at + 2, at + 3]),
    ]),
  });
  const walks = (flags: number) =>
    of(TileMark.sidewalk, tileMarks({ points: NONE, fills: ground(flags) }));
  expect(walks(Flags.corridor | Flags.sidewalk)).toEqual([
    [10, 22, 50, 22],
    [60, 22, 90, 22],
  ]);
  expect(walks(Flags.corridor)).toEqual([]);
  // The pad has a place on each of its triangles, all within it.
  const pads = of(
    TileMark.pad,
    tileMarks({ points: NONE, fills: ground(Flags.corridor | Flags.sidewalk) }),
  );
  expect(pads).toHaveLength(3);
  for (const [ax, ay, bx, by] of pads) {
    expect([bx, by]).toEqual([ax, ay]);
    expect(ax! > 0 && ax! < 6 && ay! > 0 && ay! < 6).toBe(true);
  }
});

it("keeps a shop's walls, where its awnings hang, and no other's", () => {
  const house = [
    { x: 300, y: 300 },
    { x: 340, y: 300 },
    { x: 340, y: 330 },
    { x: 300, y: 330 },
  ];
  const awnings = (shop: boolean) =>
    of(
      TileMark.awning,
      tileMarks({
        roads: street(RoadRank.minor),
        points: NONE,
        fills: NONE,
        walls: Int16Array.from(wallRecords([house], 5, 4096, shop)),
      }),
    );
  expect(awnings(false)).toEqual([]);
  expect(awnings(true)).toHaveLength(4);
  // Its building is on the right of each: below the one along its top.
  expect(awnings(true)).toContainEqual([300, 300, 340, 300]);
});

it('expects a row of plants before some of the walls that are long enough', () => {
  const rows = (dx: number, dy: number) =>
    of(
      TileMark.hedge,
      tileMarks({
        roads: street(RoadRank.minor),
        points: NONE,
        fills: NONE,
        walls: Int16Array.from([500, 500, 500 + dx, 500 + dy, 5, 0]),
      }),
    );
  const grows = (dx: number, dy: number) => (cellHash(dx, dy) & 255) <= HEDGE.share;
  const lengths = Array.from({ length: 60 }, (_, i) => i + 1);
  // Half a meter a unit.
  const long = lengths.filter((n) => n / 2 >= HEDGE.least);
  expect(lengths.filter((n) => rows(n, 0).length)).toEqual(long.filter((n) => grows(n, 0)));
  expect(long.some((n) => grows(n, 0)) && !long.every((n) => grows(n, 0))).toBe(true);
  const [[ax, ay, , by]] = rows(
    long.find((n) => grows(n, 0))!,
    0,
  ) as [number[]];
  expect(ax).toBe(500);
  // A meter before it.
  expect([ay, by]).toEqual([498, 498]);
});
