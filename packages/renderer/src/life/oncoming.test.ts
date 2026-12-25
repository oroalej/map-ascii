import { describe, expect, it } from 'vitest';
import { MEET } from './config';
import type { LifeBuilder } from './geometry';
import type { Mover } from './simulate';
import {
  driver,
  place,
  placeOf,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
  trafficThrough,
} from './testing/narrow-street';
import { VEHICLES, type CraftType } from './vehicles';
import { bodiesOverlap } from './occupancy';

type Span = [number, number];
/** Something solid from x to x and y to y, m from the middle of the street. */
const solid = (b: LifeBuilder, [x0, x1]: Span, [y0, y1]: Span) =>
  b.area('blocked', [[spot(x0, y0), spot(x1, y0), spot(x1, y1), spot(x0, y1), spot(x0, y0)]]);
/** The corner of a building over the south lane of a street, and one over the north lane too. */
const oneSide = (b: LifeBuilder) => solid(b, [-10, 10], [1.2, 4]);
const bothSides = (b: LifeBuilder) => {
  solid(b, [-10, 10], [1.5, 4]);
  solid(b, [-6, 14], [-4, -1.5]);
};
const streetWith = (more?: (b: LifeBuilder) => void, width = 6) =>
  streetWorld(streetGeometry({ width, more }));
/** Nothing in the way of its own, only what `trafficThrough` checks for everybody. */
const nowhere = {
  id: 'none',
  at: place(0),
  heading: [1, 0] as [number, number],
  length: 8,
  across: [0, 0] as [number, number],
};

/** Drives until everyone is at the far end. Returns how long that took and the longest stand. */
function meet(
  { world, life }: ReturnType<typeof streetWorld>,
  drivers: Mover[],
  { limit = 90, after }: { limit?: number; after?: (time: number) => void } = {},
) {
  life.movers.push(...drivers);
  const stood = drivers.map(() => 0),
    turned = drivers.map((m) => m.dir),
    dt = 0.05;
  let longest = 0,
    time = 0,
    last = drivers.map((m) => placeOf(life, m));
  const out = new Set<number>();
  for (; time < limit && out.size < drivers.length; time += dt) {
    stepStreet(world, dt);
    after?.(time);
    const now = drivers.map((m) => placeOf(life, m));
    drivers.forEach((m, i) => {
      if (out.has(i)) return;
      if (turned[i]! * now[i]!.x > 60) out.add(i);
      expect(m.dir, `${m.vehicle} turned round at ${time.toFixed(1)} s`).toBe(turned[i]);
      expect(
        Math.hypot(now[i]!.x - last[i]!.x, now[i]!.y - last[i]!.y),
        `${m.vehicle} jumps at ${time.toFixed(1)} s`,
      ).toBeLessThan(16 * dt);
      stood[i] = Math.abs(m.v ?? 0) < MEET.standing * streetPm ? stood[i]! + dt : 0;
      longest = Math.max(longest, stood[i]);
      for (let j = 0; j < i; j++) {
        if (out.has(j)) continue;
        const [a, b] = [i, j].map((k) => ({ ...now[k]!, ...VEHICLES[drivers[k]!.vehicle!] }));
        expect(
          bodiesOverlap(a!, b!, 0),
          `${m.vehicle} runs into ${drivers[j]!.vehicle} at ${time.toFixed(1)} s`,
        ).toBe(false);
      }
    });
    last = now;
  }
  return { time, longest, through: out.size === drivers.length };
}

const pairs: [CraftType, CraftType][] = [
  ['car', 'car'],
  ['car', 'jeepney'],
  ['truck', 'truck'],
];

describe('two who meet on a two-way street', () => {
  it.each(pairs)('pass each other without a stop where there is room: %s and %s', (east, west) => {
    const street = streetWith();
    const { through, longest } = meet(street, [
      driver(street.life, east, -50, 1),
      driver(street.life, west, 50, -1),
    ]);
    expect(through).toBe(true);
    expect(longest).toBe(0);
  });

  it.each(pairs)('take turns past the corner of a building: %s and %s', (east, west) => {
    const street = streetWith(oneSide);
    const { through, longest } = meet(street, [
      driver(street.life, east, -50, 1),
      driver(street.life, west, 50, -1),
    ]);
    expect(through).toBe(true);
    expect(longest).toBeLessThan(15);
  });

  it.each(pairs)('take turns between two buildings: %s and %s', (east, west) => {
    const street = streetWith(bothSides);
    const { through, longest } = meet(street, [
      driver(street.life, east, -50, 1),
      driver(street.life, west, 50, -1),
    ]);
    expect(through).toBe(true);
    expect(longest).toBeLessThan(15);
  });

  it('keep off the middle of a street of 4 m, and pass each other', () => {
    const street = streetWith(undefined, 4);
    const { through, longest } = meet(street, [
      driver(street.life, 'car', -50, 1),
      driver(street.life, 'car', 50, -1),
    ]);
    expect(through).toBe(true);
    expect(longest).toBe(0);
  });

  it('get out again where both are in there already', () => {
    const street = streetWith(bothSides);
    const { through, longest } = meet(street, [
      driver(street.life, 'car', -7, 1, 8, { v: 0 }),
      driver(street.life, 'car', 6, -1, 8, { v: 0 }),
    ]);
    expect(through).toBe(true);
    expect(longest).toBeLessThan(25);
  });
});

it('lets someone alone through without a stop, whatever stands parked or far away', () => {
  const street = streetWith(bothSides);
  const { through, longest } = meet(street, [driver(street.life, 'jeepney', -50, 1)]);
  expect(through).toBe(true);
  expect(longest).toBe(0);
});

it('lets one through against five in a row', () => {
  const street = streetWith(bothSides);
  const row = [-40, -48, -56, -64, -72].map((x) => driver(street.life, 'car', x, 1));
  const single = driver(street.life, 'car', 55, -1);
  let waited = 0;
  const { through } = meet(street, [...row, single], {
    after: () => {
      if ((single.v ?? 0) < MEET.standing * streetPm) waited += 0.05;
    },
  });
  expect(through).toBe(true);
  expect(waited).toBeLessThan(30);
});

it('has someone stop for whoever comes at it on its own side to overtake', () => {
  const street = streetWith();
  const { life } = street;
  const passer = driver(life, 'car', -40, 1);
  const other = driver(life, 'car', 40, -1);
  const back = 170;
  life.passing.back = (m) => (m === passer && life.travelled(m) < back ? back : undefined);
  let least = Infinity;
  life.movers.push(passer, other);
  for (let time = 0; time < 12; time += 0.05) {
    // As far over the middle as an overtaker, until it is back in its lane.
    passer.roadShift = life.travelled(passer) < back - 15 ? -3 : 0;
    stepStreet(street.world);
    const gap = placeOf(life, other).x - placeOf(life, passer).x;
    if (gap > 0) least = Math.min(least, other.v! / streetPm);
    const bodies = [passer, other].map((m) => ({ ...placeOf(life, m), ...VEHICLES[m.vehicle!] }));
    expect(bodiesOverlap(bodies[0]!, bodies[1]!, 0)).toBe(false);
  }
  expect(least).toBeLessThan(3);
  expect(life.oncoming.room(passer)).toBe(Infinity);
});

describe('steady traffic both ways', () => {
  it.each([
    ['past a corner', oneSide, 6, ['car', 'jeepney'], 5, 12],
    ['between two buildings', bothSides, 6, ['car'], 4, 25],
    ['between two buildings, all sorts', bothSides, 6, undefined, 3, 35],
    ['on a street of 4 m', undefined, 4, ['car', 'motorcycle', 'tricycle'], 6, 12],
  ] as const)('flows %s', (_, more, width, kinds, least, most) => {
    const { world, life } = streetWith(more, width);
    const { through, longest } = trafficThrough(world, life, nowhere, {
      seconds: 100,
      hz: 20,
      every: 8,
      kinds: kinds && [...kinds],
    });
    expect(Math.min(through.east, through.west)).toBeGreaterThanOrEqual(least);
    expect(longest).toBeLessThan(most);
  });
});
