import { describe, expect, it } from 'vitest';
import { NARROWS } from './narrows';
import type { Mover } from './simulate';
import {
  driver,
  inTheWay,
  placeOf,
  stepStreet,
  streetPm,
  streetWorld,
} from './testing/narrow-street';
import type { CraftType } from './vehicles';

const checks = { seconds: [3, 5], queue: 2 } as const;
/** For how many seconds each of them was looked at until all were through, or time was up. */
function through(movers: (life: ReturnType<typeof streetWorld>['life']) => Mover[], seconds = 120) {
  const { world, life } = streetWorld();
  world.narrows.set('test', [inTheWay({ checks, turns: { least: 10, most: 30 } })]);
  stepStreet(world);
  const all = movers(life);
  life.movers.push(...all);
  const looked = new Map<Mover, number>();
  const past = new Set<Mover>();
  let atOnce = 0;
  for (let t = 0; t < seconds && past.size < all.length; t += 0.05) {
    stepStreet(world);
    const { checking, stops } = world.narrows.get('pit')!;
    checking.forEach((m, way) => {
      if (!m) return;
      looked.set(m, (looked.get(m) ?? 0) + 0.05);
      // Each stands before the stop of the way it goes.
      expect(m.dir).toBe(way ? -1 : 1);
      expect(m.dir * placeOf(life, m).x).toBeLessThan(-stops[way]! + 0.1);
      expect(m.v! / streetPm).toBeLessThan(NARROWS.standing + 0.01);
    });
    for (const m of all) if (m.dir * placeOf(life, m).x > 40) past.add(m);
    atOnce = Math.max(atOnce, checking.filter(Boolean).length);
  }
  return { all, past, looked, atOnce };
}

describe('a narrow place where somebody has a look at each', () => {
  it('has each stand at the stop for some seconds, once, and lets them all through', () => {
    const { past, looked, atOnce } = through((life) => [
      driver(life, 'car', -60, 1),
      driver(life, 'jeepney', -100, 1),
      driver(life, 'motorcycle', 80, -1),
    ]);
    expect(looked.size).toBe(3);
    for (const [m, seconds] of looked) {
      expect(seconds, m.vehicle).toBeGreaterThan(checks.seconds[0] - 0.2);
      expect(seconds, m.vehicle).toBeLessThan(checks.seconds[1] + 0.2);
    }
    // Only those whose turn it is.
    expect(atOnce).toBe(1);
    expect(past.size).toBe(3);
  });

  it('waves the first of a long line through, and looks at the last ones again', () => {
    const kinds: CraftType[] = ['car', 'tricycle', 'car', 'motorcycle', 'car', 'tricycle'];
    const { all, past, looked } = through((life) =>
      kinds.map((kind, i) => driver(life, kind, -45 - i * 9, 1)),
    );
    expect(looked.has(all[0]!)).toBe(false);
    expect(looked.has(all.at(-1)!)).toBe(true);
    expect(past.size).toBe(6);
  });

  it('waves everyone through who is in the way of an ambulance', () => {
    const { past, looked } = through((life) => [
      driver(life, 'car', -60, 1),
      driver(life, 'ambulance', -90, 1, 8, {
        emergency: {
          ...{ id: 'a', kind: 'ambulance', phase: 'responding', lights: true },
          ...{ baseSpeedMps: 8, remaining: 0, offscreen: 0, run: 1 },
        },
      }),
    ]);
    expect(looked.size).toBe(0);
    expect(past.size).toBe(2);
  });

  it('never holds up an ambulance', () => {
    const { past, looked } = through((life) => [
      driver(life, 'ambulance', -90, 1, 8, {
        emergency: {
          ...{ id: 'a', kind: 'ambulance', phase: 'responding', lights: true },
          ...{ baseSpeedMps: 8, remaining: 0, offscreen: 0, run: 1 },
        },
      }),
    ]);
    expect(looked.size).toBe(0);
    expect(past.size).toBe(1);
  });
});
