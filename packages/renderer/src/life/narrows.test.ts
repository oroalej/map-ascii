import { describe, expect, it } from 'vitest';
import {
  driver,
  inTheWay,
  placeOf,
  reachesInto,
  stepStreet,
  streetPm,
  streetWorld,
  trafficThrough,
} from './testing/narrow-street';
import { VEHICLES, type CraftType } from './vehicles';
import { NARROWS } from './narrows';

describe('a street with one lane in the way', () => {
  it('is there at once where nobody is, and takes nothing from the way that keeps its lane', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    expect(world.narrows.get('pit')).toBeUndefined();
    stepStreet(world);
    expect(world.narrows.get('pit')).toMatchObject({ placed: true, fits: true, shared: true });
    const west = driver(life, 'car', 0, -1);
    life.movers.push(west);
    expect(placeOf(life, west).y).toBeCloseTo(-1.5);
  });

  it('has everyone wait where they are still in their own lane, clear of whoever comes out', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    const { stops } = world.narrows.get('pit')!;
    for (const kind of ['car', 'motorcycle', 'bus', 'truck', 'firetruck'] as CraftType[]) {
      const { length, width } = VEHICLES[kind];
      const waiting = driver(life, kind, -stops[0] - length / 2, 1);
      life.movers.push(waiting);
      expect(placeOf(life, waiting).hy, kind).toBe(0);
      expect(placeOf(life, waiting).y, kind).toBeCloseTo(1.5);
      life.movers.length = 0;
      // All the way out of it, whoever comes keeps off the other lane beyond that lane's stop.
      const lane = [
        [stops[1], stops[1] + 30],
        [-2.8, -0.2],
      ] as const;
      for (let at = 0; at < stops[1] + 20; at += 0.5) {
        const out = driver(life, kind, at, 1);
        const body = { ...placeOf(life, out), length, width };
        expect(reachesInto(body, [...lane[0]], [...lane[1]]), `${kind} at ${at}`).toBe(false);
      }
    }
  });

  it('lets both ways through in turn, and nobody into it', () => {
    const { world, life } = streetWorld();
    const pit = inTheWay();
    world.narrows.set('test', [pit]);
    const { through, longest, turns, sideways } = trafficThrough(world, life, pit, {
      hz: 20,
      seconds: 110,
      edge: 90,
    });
    expect(through.east).toBeGreaterThanOrEqual(3);
    expect(through.west).toBeGreaterThanOrEqual(3);
    expect(turns).toBeGreaterThanOrEqual(2);
    expect(longest).toBeLessThan(2 * NARROWS.turns.most);
    expect(sideways).toBeLessThanOrEqual(1.1);
  });

  it('lets one lone driver through without stopping', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    const m = driver(life, 'car', -100, 1);
    life.movers.push(m);
    let slowest = Infinity;
    for (let i = 0; i < 20 * 45 && placeOf(life, m).x < 100; i++) {
      stepStreet(world);
      slowest = Math.min(slowest, m.v! / streetPm);
    }
    expect(placeOf(life, m).x).toBeGreaterThanOrEqual(100);
    expect(slowest).toBeGreaterThan(NARROWS.pace * 0.9);
  });
});
