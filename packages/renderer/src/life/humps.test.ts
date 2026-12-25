import { describe, expect, it } from 'vitest';
import { HUMP_STRIDE } from './hump-sites';
import { HUMP_DRIVE } from './humps';
import type { Mover, TileLife } from './simulate';
import {
  driver,
  placeOf,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
} from './testing/narrow-street';

/** The street with a hump so many m east of its middle. */
function humpedStreet(...at: number[]) {
  const geo = streetGeometry();
  geo.humps = Float32Array.from(
    at.flatMap((x) => [spot(x).x, spot(x).y, 1, 0, 6, 0, (x + 160) * streetPm]),
  );
  expect(geo.humps).toHaveLength(at.length * HUMP_STRIDE);
  return streetWorld(geo);
}
const speedOf = (m: Mover) => (m.v ?? m.speed) / streetPm;
const near = (life: TileLife, m: Mover, x: number) => Math.abs(placeOf(life, m).x - x) < 1.5;

describe('speed humps', () => {
  it.each([
    ['car', 1],
    ['motorcycle', -1],
    ['jeepney', 1],
    ['truck', -1],
  ] as const)('has a %s slow down, roll over and speed up again', (kind, dir) => {
    const { world, life } = humpedStreet(0);
    const m = driver(life, kind, -100 * dir, dir, 9);
    life.movers.push(m);
    const [low, high] = HUMP_DRIVE.pace[kind as 'truck'] ?? HUMP_DRIVE.pace.default!;
    let over = 0,
      hardest = 0,
      fastest = 0,
      before = speedOf(m);
    for (let i = 0; i < 30 * 20 && placeOf(life, m).x * dir < 80; i++) {
      stepStreet(world);
      const v = speedOf(m);
      hardest = Math.max(hardest, (before - v) / 0.05);
      before = v;
      if (near(life, m, 0)) over = Math.max(over, v);
      if (placeOf(life, m).x * dir > 40) fastest = Math.max(fastest, v);
    }
    expect(over).toBeGreaterThan(low - 0.3);
    expect(over).toBeLessThan(high + 0.3);
    expect(fastest).toBeGreaterThan(over + 2);
    expect(hardest).toBeLessThan(3);
  });

  it('takes a queue over one by one, and nobody passes there', () => {
    const { world, life } = humpedStreet(0);
    const queue = [-60, -72, -84].map((at) => driver(life, 'car', at, 1, 8));
    life.movers.push(driver(life, 'tricycle', -48, 1, 5), ...queue);
    const slowest = queue.map(() => ({ x: 0, v: Infinity }));
    for (let i = 0; i < 40 * 20 && placeOf(life, queue[2]!).x < 20; i++) {
      stepStreet(world);
      queue.forEach((m, k) => {
        const { x, y } = placeOf(life, m);
        if (Math.abs(x) < 2) {
          slowest[k]!.v = Math.min(slowest[k]!.v, speedOf(m));
          expect(y).toBeGreaterThan(0.5);
          expect(m.maneuver).toBeUndefined();
        }
      });
    }
    for (const { v } of slowest) expect(v).toBeLessThan(HUMP_DRIVE.pace.default![1] + 0.3);
  });

  it('lifts the front wheels first, and then the rear ones', () => {
    const { world, life } = humpedStreet(0);
    const m = driver(life, 'jeepney', -30, 1, 6);
    life.movers.push(m);
    const tops = [0, 0].map(() => ({ x: 0, high: 0 }));
    for (let i = 0; i < 30 * 20 && placeOf(life, m).x < 15; i++) {
      stepStreet(world);
      life.humps!.under(m)?.forEach((high, axle) => {
        if (high > tops[axle]!.high) tops[axle] = { x: placeOf(life, m).x, high };
      });
    }
    expect(tops[0]!.high).toBeGreaterThan(0.95);
    expect(tops[1]!.high).toBeGreaterThan(0.95);
    expect(tops[1]!.x - tops[0]!.x).toBeGreaterThan(3);
    expect(life.humps!.under(m)).toBeUndefined();
  });

  it('shakes only those who go over too fast, once each', () => {
    const { world, life } = humpedStreet(0);
    const rough = Array.from({ length: 400 }, (_, i) => ({ rank: i / 400 }) as Mover).filter(
      (one) => life.humps!.rough({ ...one, vehicle: 'car' }),
    );
    expect(rough.length).toBeGreaterThan(5);
    expect(rough.length).toBeLessThan(60);
    let asked = 0;
    for (const { rank } of rough.slice(0, 12)) {
      const m = driver(life, 'car', -20, 1, 9, { rank });
      life.movers.length = 0;
      life.movers.push(m);
      let own = 0;
      for (let i = 0; i < 12 * 20 && placeOf(life, m).x < 20; i++) {
        stepStreet(world);
        for (const { mood } of life.humps!.drain()) {
          expect(mood).toBe('bumped');
          own++;
        }
      }
      expect(own).toBeLessThan(2);
      asked += own;
    }
    expect(asked).toBeGreaterThan(2);
  });

  it('has a few of the others say that there is one, before they are over it', () => {
    const { world, life } = humpedStreet(0);
    let asked = 0;
    for (let i = 0; i < 60; i++) {
      const m = driver(life, 'jeepney', -14, 1, 4, { rank: i / 60 });
      if (life.humps!.rough(m)) continue;
      life.movers.length = 0;
      life.movers.push(m);
      for (let k = 0; k < 6 * 20 && placeOf(life, m).x < 4; k++) {
        stepStreet(world);
        for (const { mood } of life.humps!.drain()) {
          expect(mood).toBe('slowly');
          expect(placeOf(life, m).x).toBeLessThan(0);
          asked++;
        }
      }
    }
    expect(asked).toBeGreaterThan(0);
    expect(asked).toBeLessThan(15);
  });

  it('leaves a street without any as it was', () => {
    const { life } = streetWorld();
    expect(life.humps).toBeUndefined();
  });
});
