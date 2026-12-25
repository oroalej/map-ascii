import { describe, expect, it } from 'vitest';
import { BAY } from '../../raster/lot-bays';
import { LifeBuilder, LifeLine } from '../geometry';
import { bodiesOverlap, bodyInside, pointInside, type Body, type Point } from '../occupancy';
import { TileLife } from '../simulate';
import { VEHICLES } from '../vehicles';
import { metersPerUnit } from '../../raster/tile-space';
import { planLots } from './plan';
import type { Bay, Lot } from './types';

const tile = { z: 16, x: 55192, y: 30266 };
const perMeter = 1 / metersPerUnit(tile);
/** Everything here is in m from the tile's corner. */
const p = (x: number, y: number): Point => ({ x: x * perMeter, y: y * perMeter });
const box = (x: number, y: number, w: number, h: number) => [
  ...[p(x, y), p(x + w, y), p(x + w, y + h), p(x, y + h), p(x, y)],
];
const minor = (b: LifeBuilder, points: Point[], width = 6) =>
  b.line(points, LifeLine.roadMinor, width);
/** A lane through the middle of a lot 60 m long. */
const oneLane = () => {
  const b = new LifeBuilder();
  minor(b, [p(80, 115), p(180, 115)]);
  b.area('parking', [box(100, 100, 60, 30)]);
  return b;
};
const plan = (b: LifeBuilder, at = tile, change?: (life: TileLife) => void): readonly Lot[] => {
  const life = new TileLife(at, b.finish(), 7);
  change?.(life);
  return planLots(life).lots;
};
const body = ({ x, y, hx, hy }: Bay): Body => ({
  ...{ x: x / perMeter, y: y / perMeter, hx, hy },
  ...{ length: VEHICLES.car.length, width: VEHICLES.car.width },
});
const metric = (rings: readonly (readonly Point[])[]) =>
  rings.map((ring) => ring.map(({ x, y }) => ({ x: x / perMeter, y: y / perMeter })));
/** Every bay has ground of its own on the lot. */
const sound = (lots: readonly Lot[]) => {
  const all = lots.flatMap(({ bays, still = [] }) => [...bays, ...still]).map(body);
  all.forEach((a, i) => {
    for (const b of all.slice(i + 1)) expect(bodiesOverlap(a, b, 0.3)).toBe(false);
  });
  for (const { bays, outline } of lots)
    for (const bay of bays) expect(bodyInside(body(bay), metric(outline))).toBe(true);
};

describe('planLots', () => {
  it('lays a row of bays along each side of a lane, noses away from it', () => {
    const lots = plan(oneLane());
    expect(lots).toHaveLength(1);
    const [{ bays, aisles, kind, door, still }] = lots as [Lot];
    sound(lots);
    expect(kind).toBe('lot');
    expect(door).toBeUndefined();
    expect(still).toBeUndefined();
    for (const side of [1, -1] as const) {
      const row = bays.filter((bay) => bay.side === side);
      expect(row.length).toBeGreaterThanOrEqual(Math.floor(60 / BAY.width) - 1);
      row.sort((a, b) => a.along - b.along);
      row.forEach((bay, i) => {
        // y runs south: right of a lane that goes east.
        expect([bay.hx, bay.hy]).toEqual([expect.closeTo(0), side]);
        expect(bay.off).toBeCloseTo(3 + BAY.depth / 2, 0);
        expect(bay.x).toBeCloseTo(80 * perMeter + bay.along, 0);
        expect(bay.y).toBeCloseTo((115 + side * bay.off) * perMeter, 3);
        if (i) expect((bay.along - row[i - 1]!.along) / perMeter).toBeCloseTo(BAY.width, 4);
        // The paint counts whole bays from where the street starts.
        const count = bay.along / perMeter / BAY.width;
        expect(count).toBeCloseTo(Math.round(count), 4);
      });
    }
    expect(aisles).toHaveLength(1);
    expect(aisles[0]).toMatchObject({ line: 0 });
    expect(aisles[0]!.beside).toBeUndefined();
    expect(aisles[0]!.from / perMeter).toBeCloseTo(20, 1);
    expect(aisles[0]!.to / perMeter).toBeCloseTo(80, 1);
  });

  it('is the same again, with bays taken evenly through their shares', () => {
    const [lot] = plan(oneLane());
    expect(plan(oneLane())[0]).toEqual(lot);
    const shares = lot!.bays.map(({ share }) => share).sort((a, b) => a - b);
    shares.forEach((share, i) => expect(share).toBeCloseTo((i + 0.5) / shares.length));
  });

  it('keeps the street that crosses a lane free, and room to turn into it', () => {
    const b = new LifeBuilder();
    minor(b, [p(80, 115), p(130, 115), p(180, 115)]);
    minor(b, [p(130, 115), p(130, 60)]);
    b.area('parking', [box(100, 90, 60, 40)]);
    b.splitRoadJunctions(perMeter, 0);
    const lots = plan(b);
    sound(lots);
    const bays = lots[0]!.bays.map(body);
    // Beside the side street, and across from it.
    const gap = (side: 1 | -1) =>
      Math.min(...bays.filter(({ hy }) => hy * side > 0.9).map(({ x }) => Math.abs(x - 130)));
    expect(gap(1)).toBeGreaterThan(5);
    expect(gap(-1)).toBeGreaterThan(3 + 2.4 + 0.9);
    for (const { y, x } of bays) if (y < 105) expect(Math.abs(x - 130)).toBeGreaterThan(3);
    // Three streets meet there, but the paint goes on along the lane as one.
    expect(lots[0]!.aisles.map(({ line }) => line)).toEqual([0, 1, 2]);
    for (const { x, hy } of bays) {
      const count = (x - 80) / BAY.width;
      if (Math.abs(hy) > 0.9) expect(count).toBeCloseTo(Math.round(count), 2);
    }
  });

  it('lets a row start behind the edge of a street beside the lot, but not far from it', () => {
    const beside = (gap: number) => {
      const b = new LifeBuilder();
      minor(b, [p(80, 100 - 3 - gap), p(180, 100 - 3 - gap)]);
      b.area('parking', [box(100, 100, 60, 7)]);
      return plan(b);
    };
    const [lot] = beside(3);
    sound([lot!]);
    expect(lot!.bays.length).toBeGreaterThan(18);
    expect(lot!.bays.every(({ side }) => side === 1)).toBe(true);
    expect(lot!.bays[0]!.off).toBeCloseTo(3 + 3 + BAY.depth / 2, 0);
    expect(lot!.aisles).toEqual([expect.objectContaining({ line: 0, beside: true })]);
    expect(beside(6)).toEqual([]);
  });

  it('never parks from a main street, nor on a lot with hardly a bay', () => {
    const main = new LifeBuilder();
    main.line([p(80, 115), p(180, 115)], LifeLine.roadMid, 8);
    main.area('parking', [box(100, 100, 60, 30)]);
    expect(plan(main)).toEqual([]);
    const small = new LifeBuilder();
    minor(small, [p(80, 115), p(180, 115)]);
    small.area('parking', [box(100, 119, 8, 7)]);
    expect(plan(small)).toEqual([]);
    const coarse = { z: 15, x: 27596, y: 15133 };
    expect(plan(oneLane(), coarse)).toEqual([]);
  });

  it('keeps clear of what stands and walks on the lot, and of its holes', () => {
    const b = new LifeBuilder();
    minor(b, [p(80, 115), p(180, 115)]);
    b.area('parking', [box(100, 100, 60, 30), box(150, 118, 6, 8)]);
    b.area('blocked', [box(104, 104, 6, 6)]);
    b.area('parking-exclusion', [box(120, 104, 6, 6)]);
    b.line([p(140, 90), p(140, 111)], LifeLine.path, 1);
    b.obstacle([p(110, 121), p(120, 121)], false);
    const lots = plan(b);
    sound(lots);
    for (const { x, y } of lots[0]!.bays.map(body)) {
      if (y < 115) for (const at of [107, 123, 140]) expect(Math.abs(x - at)).toBeGreaterThan(0.9);
      else expect(x < 109 || x > 121).toBe(true);
    }
    expect(lots[0]!.bays.length).toBeGreaterThan(20);
  });

  it('keeps off what is planted there', () => {
    const b = oneLane();
    b.bed([box(120, 119, 12, 3)]);
    const south = plan(b)[0]!
      .bays.filter(({ side }) => side === 1)
      .map(body);
    expect(south.length).toBeGreaterThan(10);
    for (const { x } of south) expect(x < 119.2 || x > 132.8).toBe(true);
  });

  it('has bays by service streets only, where the ground says which those are', () => {
    const build = (service?: number) => {
      const b = new LifeBuilder();
      if (service !== undefined) b.serviceStreet(service);
      b.line([p(80, 110), p(180, 110)], LifeLine.roadMinor, 6, 1);
      b.line([p(80, 130), p(180, 130)], LifeLine.roadMinor, 6, 2);
      b.area('parking', [box(100, 100, 60, 40)]);
      return plan(b);
    };
    const linesOf = (lots: readonly Lot[]) => [
      ...new Set(lots.flatMap(({ bays, aisles }) => [...bays, ...aisles].map(({ line }) => line))),
    ];
    expect(linesOf(build()).sort()).toEqual([0, 1]);
    expect(linesOf(build(2))).toEqual([1]);
    expect(build(3)).toEqual([]);
  });

  it('gives ground that two lanes could use to one of them', () => {
    const b = new LifeBuilder();
    minor(b, [p(80, 110), p(180, 110)]);
    minor(b, [p(80, 124), p(180, 124)]);
    b.area('parking', [box(100, 100, 60, 34)]);
    const lots = plan(b);
    sound(lots);
    expect(new Set(lots[0]!.bays.map(({ line }) => line)).size).toBe(2);
    expect(lots[0]!.bays.length).toBeGreaterThan(60);
  });

  it('leaves cars that are parked in the street where they are, not those of the lot', () => {
    const car = { hx: 0, hy: 1, vehicle: 'car', paint: 0 } as const;
    const lots = plan(oneLane(), tile, ({ parked }) => {
      parked.length = 0;
      parked.push({ ...p(120, 120.5), ...car, slot: 'home' });
      parked.push({ ...p(140, 120.5), ...car, slot: 'lot' });
    });
    const south = lots[0]!.bays.filter(({ side }) => side === 1).map(body);
    expect(south.some(({ x }) => Math.abs(x - 120) < 1.8)).toBe(false);
    expect(south.some(({ x }) => Math.abs(x - 140) < 1.4)).toBe(true);
  });

  it('has a door on the nearest wall, where the first to come park', () => {
    const b = oneLane();
    b.area('blocked', [box(100, 85, 60, 12)]);
    b.area('blocked', [box(163, 112, 3, 3)]);
    const [lot] = plan(b);
    const door = { x: lot!.door!.x / perMeter, y: lot!.door!.y / perMeter };
    expect(door.y).toBeCloseTo(97.6, 1);
    expect(door.x).toBeGreaterThan(100);
    expect(door.x).toBeLessThan(160);
    const ways = lot!.bays.map((bay) => {
      const { x, y } = body(bay);
      return { share: bay.share, way: Math.hypot(x - door.x, y - door.y) };
    });
    const mean = (list: typeof ways) => list.reduce((sum, { way }) => sum + way, 0) / list.length;
    const early = ways.filter(({ share }) => share < 0.4),
      late = ways.filter(({ share }) => share > 0.6);
    expect(mean(early)).toBeLessThan(mean(late) - 5);
  });

  it('has no door in the next tile, where nobody knows who drives', () => {
    const at = (houses: readonly Point[][]) => {
      const b = new LifeBuilder();
      minor(b, [p(80, 25), p(180, 25)]);
      b.area('parking', [box(100, 10, 60, 30)]);
      for (const house of houses) b.area('blocked', [house]);
      return plan(b)[0]!.door;
    };
    const beyond = box(110, -14, 20, 12);
    expect(at([beyond])).toBeUndefined();
    const door = at([beyond, box(162, 20, 10, 10)]);
    expect(door!.x / perMeter).toBeCloseTo(161.4, 1);
  });

  it('knows a mall by its area, and goes in by the large building there', () => {
    const b = oneLane();
    b.area('blocked', [box(120, 93, 8, 8)]);
    b.area('blocked', [box(100, 134, 60, 40)]);
    const geo = b.finish();
    geo.areas!.find(({ kind }) => kind === 'parking')!.mall = true;
    const [lot] = planLots(new TileLife(tile, geo, 7)).lots;
    expect(lot!.kind).toBe('mall');
    expect(lot!.door!.y / perMeter).toBeCloseTo(133.4, 1);
  });

  it('shares a lot out between the two tiles it lies in, without a gap', () => {
    // The seam runs aslant over the lot: down its middle lane, from one side to the other.
    const size = 4096 / perMeter;
    const build = (dy: number) => {
      const b = new LifeBuilder();
      const at = (x: number, y: number) => p(x, y + dy);
      minor(b, [at(150, size - 12), at(210, size + 12)]);
      const lot = [at(152, size - 26), at(212, size - 2), at(200, size + 22), at(140, size - 2)];
      b.area('parking', [[...lot, lot[0]!]]);
      return b;
    };
    const north = plan(build(0)),
      south = plan(build(-size), { ...tile, y: tile.y + 1 });
    const cars = [
      ...north.flatMap(({ bays, still = [] }) => [...bays, ...still]).map(body),
      ...south
        .flatMap(({ bays, still = [] }) => [...bays, ...still])
        .map(body)
        .map((car) => ({ ...car, y: car.y + size })),
    ];
    cars.forEach((a, i) => {
      for (const b of cars.slice(i + 1)) expect(bodiesOverlap(a, b, 0.1)).toBe(false);
    });
    expect(cars.length).toBeGreaterThan(2 * (60 / BAY.width) - 8);
    for (const [lots, inside] of [
      [north, (y: number) => y < size],
      [south, (y: number) => y >= 0],
    ] as const)
      for (const { bays, still = [], aisles } of lots) {
        for (const { y } of [...bays, ...still].map(body)) expect(inside(y)).toBe(true);
        // Cars only drive in from this tile's own street.
        expect(still.length).toBeGreaterThan(0);
        expect(aisles).toHaveLength(1);
      }
  });

  it('keeps the middle and the name of a lot on its ground', () => {
    const [lot] = plan(oneLane());
    expect(pointInside(lot!.middle, lot!.outline)).toBe(true);
    expect(lot!.key).toMatch(/^123\.\d{6},13\.\d{6}$/);
  });
});
