import { describe, expect, it, vi } from 'vitest';
import { LifeLine, type LifeBuilder } from './geometry';
import { bodiesOverlap } from './occupancy';
import type { Mover } from './simulate';
import {
  driver,
  placeOf,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
} from './testing/narrow-street';
import { VEHICLES, type CraftType } from './vehicles';
import { easeOver, roomLeft, WIDE_TURN } from './wide-turns';

/**
 * A street from the west ends at one from north to south: whoever comes from the west can only turn
 * right, south (`side` 1), or left, north. The rest of that street is one-way, against them.
 */
const corner = (width: number, side: 1 | -1 = 1, more?: (b: LifeBuilder) => void) =>
  streetWorld(
    streetGeometry({
      width,
      ends: [-120, 0],
      more: (b) => {
        b.line([spot(0), spot(0, side * 120)], LifeLine.roadMinor, width, 8);
        b.line([spot(0, -side * 120), spot(0)], LifeLine.roadMinor, width, 9, 1);
        more?.(b);
      },
    }),
  );
type Street = ReturnType<typeof corner>;

/** Drives them until the first is 50 m down the other street. Every place it was, and who stood. */
function turnOff({ world, life }: Street, drivers: Mover[], side: 1 | -1 = 1) {
  life.movers.push(...drivers);
  const way: ReturnType<typeof placeOf>[] = [],
    dt = 0.05;
  let stood = 0;
  for (let time = 0; time < 60; time += dt) {
    stepStreet(world, dt);
    const now = drivers.map((m) => ({ ...placeOf(life, m), ...VEHICLES[m.vehicle!] }));
    way.push(now[0]!);
    if ((drivers[0]!.v ?? 0) < 0.3 * streetPm) stood += dt;
    for (let i = 1; i < now.length; i++)
      expect(bodiesOverlap(now[0]!, now[i]!, 0), `runs into someone at ${time.toFixed(1)} s`).toBe(
        false,
      );
    if (now[0]!.y * side > 50) return { way, stood };
  }
  throw new Error(`${drivers[0]!.vehicle} is still at ${JSON.stringify(way.at(-1))}`);
}
const heading = (p: { hx: number; hy: number }) => Math.atan2(p.hy, p.hx);
/** The tightest it turns anywhere, m, over stretches of 1.5 m. */
function tightest(way: ReturnType<typeof placeOf>[]) {
  let least = Infinity;
  for (let i = 0, j = 0; j < way.length; j++) {
    while (i < j && Math.hypot(way[j]!.x - way[i]!.x, way[j]!.y - way[i]!.y) > 1.5) i++;
    const from = way[Math.max(0, i - 1)]!,
      moved = Math.hypot(way[j]!.x - from.x, way[j]!.y - from.y);
    if (moved > 1.4)
      least = Math.min(least, moved / Math.abs(heading(way[j]!) - heading(from) || 1e-9));
  }
  return least;
}
const from = (street: Street, vehicle: CraftType) => driver(street.life, vehicle, -60, 1);

describe('a right turn', () => {
  it.each(['truck', 'bus'] as const)('%s: swings out to the left first, and turns wider', (v) => {
    const street = corner(6);
    const { way, stood } = turnOff(street, [from(street, v)]);
    const lane = way[0]!.y;
    // Over to the left before the corner, and back in its lane further on.
    expect(Math.min(...way.map(({ y }) => y))).toBeLessThan(lane - 0.5);
    expect(Math.max(...way.map(({ x }) => x))).toBeGreaterThan(-lane + 0.7);
    expect(way.at(-1)!.x).toBeCloseTo(-lane, 1);
    expect(tightest(way)).toBeGreaterThan(4);
    expect(stood).toBe(0);
  });

  it('is one smooth way: no jump and no jerk of the wheel', () => {
    const street = corner(6);
    const { way } = turnOff(street, [from(street, 'truck')]);
    for (let i = 1; i < way.length; i++) {
      expect(Math.hypot(way[i]!.x - way[i - 1]!.x, way[i]!.y - way[i - 1]!.y)).toBeLessThan(0.7);
      expect(Math.abs(heading(way[i]!) - heading(way[i - 1]!))).toBeLessThan(0.12);
    }
  });

  it.each(['motorcycle', 'bicycle', 'car'] as const)('%s: brakes for it, never at once', (v) => {
    const street = corner(3);
    const { way } = turnOff(street, [from(street, v)]);
    const paces = way.slice(1).map((p, i) => Math.hypot(p.x - way[i]!.x, p.y - way[i]!.y) / 0.05);
    const jerks = paces.slice(1).map((pace, i) => Math.abs(pace - paces[i]!));
    expect(Math.max(...jerks.slice(5))).toBeLessThan(0.4);
  });
  it('is taken in its lane by a car', () => {
    const street = corner(8);
    const { way } = turnOff(street, [from(street, 'car')]);
    expect(Math.min(...way.map(({ y }) => y))).toBeGreaterThan(way[0]!.y - 0.1);
  });
});

/** A car that comes up the other street from the south, `at` m from the corner. */
const comesUp = (street: Street, at: number) =>
  driver(street.life, 'car', 0, 1, 8, {
    line: 1,
    from: street.life.geo.starts[2]! - 1,
    dir: -1,
    d: (120 - at) * streetPm,
    ...spot(0, at),
    hx: 0,
    hy: -1,
  });

it.each([15, 35, 50])('settles it with a car that is %i m from the corner', (at) => {
  const street = corner(6);
  const car = comesUp(street, at);
  const { stood } = turnOff(street, [from(street, 'truck'), car]);
  expect(stood).toBeLessThan(15);
});

it('has the car thank a truck that waited for it', () => {
  const street = corner(6);
  const truck = from(street, 'truck'),
    car = comesUp(street, 50);
  const turn = vi.spyOn(street.life.overtakes, 'turn');
  expect(turnOff(street, [truck, car]).stood).toBeGreaterThan(1);
  expect(turn.mock.calls).toEqual([[car, truck]]);
});

it('keeps a car that turns left out of the lane of whoever waits at the corner', () => {
  const street = corner(8, -1);
  const { way } = turnOff(street, [from(street, 'car')], -1);
  const { length, width } = VEHICLES.car;
  for (const p of way)
    for (const along of [length / 2, -length / 2]) {
      // Its left side, over the street it turns into, beyond the crossing itself.
      const x = p.x + p.hx * along + (p.hy * width) / 2,
        y = p.y + p.hy * along - (p.hx * width) / 2;
      if (y < -4.5) expect(x).toBeGreaterThan(-0.05);
    }
});

describe('the room for it', () => {
  it('is its own side first, then a little over the middle, never past the edge', () => {
    const { own, over } = roomLeft(2, 2.5, 8, false, WIDE_TURN.over.out);
    expect(own).toBeCloseTo(0.75);
    expect(own + over).toBeCloseTo(WIDE_TURN.most);
    expect(roomLeft(0, 2.5, 3, true, 2)).toEqual({ own: 0, over: 0 });
    expect(roomLeft(1.5, 2.5, 8, true, 2).over).toBe(0);
  });

  it('is moved over in gently, or not at all', () => {
    expect(easeOver(0, 0)).toBe(0);
    expect(easeOver(0.5, 40)).toBe(WIDE_TURN.ease.least);
    expect(easeOver(2, 40)).toBeCloseTo(15);
    expect(easeOver(2, 12.5)).toBe(12.5);
    expect(easeOver(2, 10)).toBeUndefined();
  });
});
