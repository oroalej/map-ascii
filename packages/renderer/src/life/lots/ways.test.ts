import { describe, expect, it } from 'vitest';
import type { Body, Point } from '../occupancy';
import { at, mall, outOf, perMeter } from './on-foot.test-utils';
import type { Bay } from './types';
import { Ground, LotGround, WAYS } from './ways';

const metric = ({ x, y, hx, hy }: Bay): Body => ({
  ...{ x: x / perMeter, y: y / perMeter, hx, hy, length: 4.4, width: 1.8 },
});
/** Every place along a way, a step apart. */
const along = (way: readonly Point[]) =>
  way.slice(1).flatMap((to, i) => {
    const from = way[i]!;
    const steps = Math.ceil(Math.hypot(to.x - from.x, to.y - from.y) / 0.1);
    return Array.from({ length: steps + 1 }, (_, k) => ({
      x: from.x + ((to.x - from.x) * k) / steps,
      y: from.y + ((to.y - from.y) * k) / steps,
    }));
  });
const setUp = (near = false) => {
  const { life, lot } = mall(near);
  const door = { x: lot.door!.x / perMeter, y: lot.door!.y / perMeter };
  return { ground: new LotGround(life, lot), bays: lot.bays.map(metric), door };
};
const clear = (way: readonly Point[], cars: readonly Body[]) =>
  Math.min(...along(way).flatMap((p) => cars.map((car) => outOf(car, p))));

describe('LotGround', () => {
  it('knows where people walk, where cars drive and where walls are', () => {
    const { ground, bays, door } = setUp();
    expect(ground.at({ x: 130, y: 115 })).toBe(Ground.lane);
    expect(ground.at(bays[0]!)).toBe(Ground.bay);
    expect(ground.at({ x: 130, y: 98 })).toBe(Ground.open);
    expect(ground.at({ x: door.x, y: door.y - 1.5 })).toBe(Ground.shut);
    expect(ground.covers(door)).toBe(true);
    expect(ground.covers({ x: 0, y: 0 })).toBe(false);
    expect(ground.at({ x: 0, y: 0 })).toBe(Ground.shut);
  });

  it('ends at the seam to the next tile', () => {
    const { life, lot } = mall();
    const ground = new LotGround(life, { ...lot, door: at(130, -4) });
    expect(ground.at({ x: 130, y: 2 })).toBe(Ground.open);
    expect(ground.at({ x: 130, y: -2 })).toBe(Ground.shut);
    const way = ground.route({ x: 130, y: 20 }, { x: 160, y: -1 })!;
    expect(way.slice(0, -1).every(({ y }) => y > 0)).toBe(true);
  });

  it.each([false, true])('leads from behind any bay to the door, over no other', (near) => {
    const { ground, bays, door } = setUp(near);
    for (const { x, y, hx, hy } of bays) {
      const from = { x: x - hx * 2.6, y: y - hy * 2.6 };
      const way = ground.route(from, door)!;
      expect(way[0]).toEqual(from);
      expect(way.at(-1)).toEqual(door);
      expect(clear(way, bays)).toBeGreaterThan(0.1);
    }
  });

  it('goes along the edge of the aisle rather than down its middle', () => {
    const { ground, bays } = setUp();
    const row = bays.filter(({ hy }) => hy > 0).sort((a, b) => a.x - b.x);
    const behind = ({ x, y }: Body) => ({ x, y: y - 2.6 });
    const way = ground.route(behind(row[0]!), behind(row.at(-1)!))!;
    for (const { y } of along(way)) {
      expect(y).toBeGreaterThan(117);
      expect(row[0]!.y - 2.2 - y).toBeCloseTo(WAYS.behind.at, 1);
    }
  });

  it('goes round a car that stands in the way, and only then', () => {
    const { ground, bays } = setUp();
    const [from, to] = [
      { x: 120, y: 117.8 },
      { x: 140, y: 117.8 },
    ];
    const car: Body = { x: 130, y: 117.2, hx: 1, hy: 0, length: 4.4, width: 1.8 };
    const straight = ground.route(from, to)!;
    expect(clear(straight, [car])).toBeLessThan(0);
    const round = ground.route(from, to, [car])!;
    expect(clear(round, [car, ...bays])).toBeGreaterThan(0.1);
    expect(ground.route(from, to)).toEqual(straight);
  });

  it('never leads through a parked car to get round one that stands behind it', () => {
    const { ground, bays } = setUp();
    const row = bays.filter(({ hy }) => hy > 0);
    let led = 0;
    for (const { x, y } of row.slice(2, -2))
      for (const aside of [-1, 0, 1])
        for (const back of [116.7, 116.9]) {
          const from = { x, y: y - 2.6 };
          const car: Body = { x: x + aside, y: back, hx: 1, hy: 0, length: 4.4, width: 1.8 };
          const way = ground.route(from, { x: x - 8, y: 112 }, [car]);
          if (!way) continue;
          led++;
          expect(clear(way, bays)).toBeGreaterThan(0);
        }
    expect(led).toBeGreaterThan(0);
  });

  it('finds no way out of a wall', () => {
    const { ground, door } = setUp();
    expect(ground.route({ x: 130, y: 91 }, door)).toBeUndefined();
  });
});
