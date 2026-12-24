import type { RunoffMouth, RunoffStream } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { EXTENT, lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { homeOf, Part, runoffRecords, STRIDE } from './records';

type Point = [number, number];

const tile = homeOf([123.19, 13.62]);
const UNIT = metersPerUnit(tile);
/** `east` and `south` of the middle of the tile, m. */
const at = (east: number, south: number): Point =>
  tileToLngLat(tile, { x: EXTENT / 2 + east / UNIT, y: EXTENT / 2 + south / UNIT });

/** The record the shader reads (`runoffVertex`), its places in meters from the tile's middle. */
const read = (records: Float32Array) =>
  Array.from({ length: records.length / STRIDE }, (_, i) => {
    const [ax, ay, bx, by, half, first, last, down, ix, iy, ox, oy, slope, part, own, joins] = [
      ...records.subarray(i * STRIDE, (i + 1) * STRIDE),
    ] as [number, number, number, number, number, number, number, number, number, number, number, number, number, number, number, number]; // prettier-ignore
    const place = (x: number, y: number): Point => [(x - EXTENT / 2) * UNIT, (y - EXTENT / 2) * UNIT]; // prettier-ignore
    const [from, to] = [place(ax, ay), place(bx, by)];
    return {
      ...{ from, to, half, area: [first, last], down, slope, part, own, joins },
      ...{ entry: [ix, iy] as Point, exit: [ox, oy] as Point, long: apart(from, to) },
    };
  });
type Record = ReturnType<typeof read>[number];
const apart = (a: Point, b: Point) => Math.hypot(b[0] - a[0], b[1] - a[1]);
const near = (a: Point, b: Point) => expect(apart(a, b)).toBeLessThan(0.01);
const dot = (a: Point, b: Point) => a[0] * b[0] + a[1] * b[1];
const way = ({ from, to, long }: Record): Point => [
  (to[0] - from[0]) / long,
  (to[1] - from[1]) / long,
];

const stream = (line: Point[], more: Partial<RunoffStream>): RunoffStream => ({
  line: line.map((p) => at(...p)),
  area: [1, 2],
  slope: 10,
  half: 3,
  ...more,
});
/** A street that three others run into at one place, and one by itself; each is known by its width. */
const [TRUNK, MAIN, SIDE, STUB, LONE] = [6.5, 4, 3, 2, 1.5] as const;
const streams = [
  stream([[-100, -60], [-50, 0], [0, 0]], { half: MAIN, next: 3, area: [3, 9], slope: 25 }), // prettier-ignore
  stream([[0, -80], [0, -2], [0, 0]], { half: SIDE, next: 3, area: [1, 2.5] }), // prettier-ignore
  // Its street is shorter than the one it joins is wide.
  stream([[2, 4], [0, 0]], { half: STUB, next: 3, area: [0.3, 0.4] }), // prettier-ignore
  stream([[0, 0], [100, 0], [200, 50], [200, 150]], { half: TRUNK, area: [12, 30], slope: 2 }), // prettier-ignore
  stream([[-300, 0], [-300, 40]], { half: LONE, area: [1, 1.5] }), // prettier-ignore
];
const mouths: RunoffMouth[] = [
  // Over the bank it leaves the street for, and right where its street ends.
  { into: 'water', from: 3, at: at(230, 190), way: 180, area: 30 },
  { into: 'land', from: 4, at: at(-300, 40), way: 270, area: 1.5 },
];
const all = read(runoffRecords({ streams, mouths }, tile));
const poured = all.filter(({ part }) => part !== Part.street);
const of = (half: number, records = all) =>
  records.filter((record) => record.part === Part.street && record.half === half);

describe('the streams as records', () => {
  it('are in a tile with all of a city near it, whose units are a meter or two', () => {
    const { x, y } = lngLatToTile(tile, 123.19, 13.62);
    for (const n of [x, y]) {
      expect(n).toBeGreaterThanOrEqual(0);
      expect(n).toBeLessThan(EXTENT);
    }
    expect(UNIT).toBeGreaterThan(0.5);
    expect(UNIT).toBeLessThan(3);
  });

  it('are one to each straight stretch, end to end', () => {
    expect([TRUNK, MAIN, SIDE].map((half) => of(half).length)).toEqual([3, 2, 1]);
    for (const half of [TRUNK, MAIN]) {
      const pieces = of(half);
      pieces.slice(1).forEach(({ from }, k) => near(from, pieces[k]!.to));
    }
    near(of(TRUNK)[1]!.from, [100, 0]);
    near(of(TRUNK).at(-1)!.to, [200, 150]);
    expect(of(MAIN).map(({ slope }) => slope)).toEqual([25, 25]);
  });

  it('meet in the middle of a bend, and so leave no gap and nothing drawn twice', () => {
    const joints = [
      ...[1, 2].map((k) => [of(TRUNK)[k - 1]!, of(TRUNK)[k]!] as const),
      [of(MAIN)[0]!, of(MAIN)[1]!] as const,
      // The street runs on where the largest of those that join it comes from.
      [of(MAIN)[1]!, of(TRUNK)[0]!] as const,
    ];
    for (const [before, after] of joints) {
      expect(after.entry).toEqual(before.exit);
      expect(Math.hypot(...before.exit)).toBeCloseTo(1);
      const [came, goes] = [way(before), way(after)].map((w) => dot(w, before.exit));
      expect(came).toBeCloseTo(goes!);
      expect(came).toBeGreaterThan(0);
    }
    // Square to the street where there is no bend.
    near(of(TRUNK).at(-1)!.exit, way(of(TRUNK).at(-1)!));
    near(of(SIDE)[0]!.entry, [0, 1]);
  });

  it('agree at a hairpin too, which has no middle', () => {
    const back = stream([[0, 0], [100, 0], [1, 0.5]], {}); // prettier-ignore
    const [out, home] = read(runoffRecords({ streams: [back], mouths: [] }, tile));
    expect(home!.entry).toEqual(out!.exit);
    expect(Math.hypot(...out!.exit)).toBeCloseTo(1);
  });

  it('end at the edge of the street they join, but for the one it goes on from', () => {
    near(of(MAIN).at(-1)!.to, [0, 0]);
    // Its last two meters are gone whole.
    const [side] = of(SIDE);
    expect(side!.to[0]).toBeCloseTo(0, 1);
    const gap = apart(side!.to, [0, 0]);
    expect(gap).toBeLessThanOrEqual(TRUNK);
    expect(gap).toBeGreaterThan(TRUNK - 1);
    expect(of(STUB)).toEqual([]);
  });

  it('say whether they end in a larger one', () => {
    const joining = (half: number) => of(half).map(({ joins }) => joins);
    expect([...joining(TRUNK), ...joining(MAIN), ...joining(LONE)]).toEqual([0, 0, 0, 0, 0, 0]);
    expect(joining(SIDE)).toEqual([1]);
    // Not at every bend on the way there.
    const bent = [...streams];
    bent[1] = stream([[-40, -80], [0, -40], [0, 0]], { half: SIDE, next: 3 }); // prettier-ignore
    const pieces = of(SIDE, read(runoffRecords({ streams: bent, mouths: [] }, tile)));
    expect(pieces.map(({ joins }) => joins)).toEqual([0, 1]);
  });

  it('lie over each other by how much they carry, and what pours out over all', () => {
    const order = all.map(({ part, half }) => (part === Part.street ? half : 'pours'));
    expect(order.slice(0, 7)).toEqual([LONE, SIDE, MAIN, MAIN, TRUNK, TRUNK, TRUNK]);
    expect(new Set(order.slice(7))).toEqual(new Set(['pours']));
  });

  it('grow evenly along a street, from what it starts with to all it drains', () => {
    for (const [half, area] of [
      [TRUNK, [12, 30]],
      [MAIN, [3, 9]],
      [SIDE, [1, 2.5]],
    ] as const) {
      const pieces = of(half);
      expect(pieces[0]!.area[0]).toBeCloseTo(area[0]);
      expect(pieces.at(-1)!.area[1]).toBeCloseTo(area[1]);
      pieces.slice(1).forEach((piece, k) => expect(piece.area[0]).toBe(pieces[k]!.area[1]));
    }
    // By its length: the first of these is a third of it at most.
    expect(of(TRUNK)[0]!.area[1]).toBeCloseTo(12 + (18 * 100) / (200 + Math.hypot(100, 50)), 2);
  });

  it('count the meters on from one to the next, through bends and into the street they join', () => {
    const meets = (piece: Record, next: Record) =>
      expect(next.down - piece.down).toBeCloseTo(piece.long + apart(piece.to, next.from), 1);
    for (const half of [TRUNK, MAIN]) {
      const pieces = of(half);
      pieces.slice(1).forEach((piece, k) => meets(pieces[k]!, piece));
    }
    // So that nothing of it starts anew there, whichever way it came.
    meets(of(MAIN).at(-1)!, of(TRUNK)[0]!);
    meets(of(SIDE)[0]!, of(TRUNK)[0]!);
  });

  it('leave the street for the bank, and pour out from there the way they should', () => {
    const [ground, water, land] = poured;
    expect(poured.map(({ part }) => part)).toEqual([Part.ground, Part.water, Part.land]);
    // On from the end of the street, straight over the bank.
    near(ground!.from, [200, 150]);
    near(way(ground!), way({ ...ground!, to: [230, 190], long: 50 }));
    expect(ground!.long).toBeGreaterThan(50);
    // South and west: north is up.
    near(way(water!), [0, 1]);
    near(way(land!), [-1, 0]);
    near(land!.from, [-300, 40]);
    for (const { area } of [ground!, water!]) expect(area).toEqual([30, 30]);
    expect(land!.area).toEqual([1.5, 1.5]);
    expect(water!.long).toBeGreaterThan(land!.long);
    for (const { entry, exit } of poured) expect(entry).toEqual(exit);
  });

  it('end at a creek, which has no width, and go a little way along it', () => {
    const creek: RunoffMouth = { ...mouths[0]!, into: 'creek', way: 90 };
    const records = read(runoffRecords({ streams, mouths: [creek] }, tile));
    const [ground, along] = records.filter(({ part }) => part !== Part.street);
    expect([ground!.part, along!.part]).toEqual([Part.ground, Part.creek]);
    near(ground!.to, [230, 190]);
    near(along!.from, [230, 190]);
    near(way(along!), [1, 0]);
    expect(along!.long).toBeLessThan(10);
  });

  it('count from the bank, which is the same place for the street, the ground and the water', () => {
    const [ground, water, land] = poured;
    const bank = (piece: Record, at: Point) => piece.down + dot(way(piece), [at[0] - piece.from[0], at[1] - piece.from[1]]); // prettier-ignore
    expect(bank(ground!, [230, 190])).toBeCloseTo(0, 1);
    expect(bank(water!, [230, 190])).toBeCloseTo(0, 1);
    expect(bank(land!, [-300, 40])).toBeCloseTo(0, 1);
    expect(bank(of(LONE)[0]!, [-300, 40])).toBeCloseTo(0, 1);
    expect(bank(of(TRUNK)[2]!, [200, 150])).toBeCloseTo(-50, 1);
  });

  it('are numbers even where two points are one, and none without streams', () => {
    const twice = stream([[0, 0], [0, 0], [50, 0], [50, 0]], {}); // prettier-ignore
    const still = stream([[9, 9], [9, 9]], { half: 1 }); // prettier-ignore
    const records = runoffRecords({ streams: [twice, still], mouths: [] }, tile);
    expect(records.length % STRIDE).toBe(0);
    expect(records.every(Number.isFinite)).toBe(true);
    expect(runoffRecords({ streams: [], mouths: [] }, tile)).toHaveLength(0);
  });
});
