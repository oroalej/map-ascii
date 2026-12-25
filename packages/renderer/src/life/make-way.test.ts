import { describe, expect, it } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import { bodiesOverlap } from './occupancy';
import { signalState } from './signals';
import type { Mover } from './simulate';
import { driver, placeOf, spot, stepStreet, streetGeometry, streetPm, streetWorld } from './testing/narrow-street'; // prettier-ignore
import type { CraftType } from './vehicles';

type Street = ReturnType<typeof streetWorld>;
const DT = 0.05;
const speed = (m: Mover) => (m.v ?? 0) / streetPm;

/** Someone on the street from west to east, `at` m from its middle. */
function add({ life }: Street, craft: CraftType, at: number, dir: 1 | -1, more?: Partial<Mover>) {
  const m = driver(life, craft, at, dir, 8, {
    routing: { seed: 1, turns: 0 },
    rank: 0.1 * (life.movers.length + 1),
    ...more,
  });
  life.movers.push(m);
  return m;
}
const truckAt = (street: Street, at: number, siren = true) =>
  add(street, 'firetruck', at, 1, {
    speed: 10 * streetPm,
    v: 8 * streetPm,
    rank: 0,
    ...(siren && { siren: 'on' }),
  });

/** Steps until `done`, or for `seconds`. Throws if anyone overlaps. Returns how long it took, s. */
function run({ world, life }: Street, seconds: number, done: (time: number) => boolean | void) {
  let time = 0;
  while (time < seconds) {
    stepStreet(world, DT);
    time += DT;
    const bodies = life.movers.map((m) => life.groundBodies(m).map((b) => ({ ...b })));
    bodies.forEach((one, i) =>
      bodies.slice(0, i).forEach((other, j) => {
        if (one.some((a) => other.some((b) => bodiesOverlap(a, b, 0))))
          throw new Error(`${life.movers[i]!.vehicle} is in ${life.movers[j]!.vehicle} at ${time}`);
      }),
    );
    if (done(time)) break;
  }
  return time;
}

describe('someone who comes the other way', () => {
  /** A truck from the west and a car from the east on a street with one lane each way. */
  const meet = (siren: boolean, more: Partial<Mover> = {}) => {
    const street = streetWorld(streetGeometry({ width: 8, ends: [-200, 200] })),
      truck = Object.assign(truckAt(street, -60, siren), more),
      car = add(street, 'car', 60, -1);
    return { street, truck, car, where: (m: Mover) => placeOf(street.life, m) };
  };

  it('goes over to the right and stands while a siren passes, and drives on in its lane', () => {
    const { street, truck, car, where } = meet(true);
    let beside = 0;
    run(street, 20, () => {
      if (Math.abs(where(truck).x - where(car).x) > 1) return;
      // Its right is north.
      expect(where(car).y).toBeLessThan(-2.7);
      expect(speed(car)).toBeLessThan(0.5);
      beside++;
      return true;
    });
    expect(beside).toBe(1);
    expect(run(street, 20, () => speed(car) > 5 && Math.abs(where(car).y + 2) < 0.1)).toBeLessThan(
      8,
    );
  });

  it('drives by one without it, and by one that stands there', () => {
    for (const { street, truck, car, where } of [
      meet(false),
      meet(true, { siren: 'stands', speed: 0, v: 0 }),
      meet(true, { speed: 0, v: 0 }),
    ]) {
      const held = truck.siren === 'on' ? 4 : 0;
      let stood = 0;
      const time = run(street, 40, () => {
        if (speed(car) < 0.3) stood += DT;
        return where(car).x < where(truck).x - 12;
      });
      expect(time).toBeLessThan(39);
      expect(stood).toBeLessThanOrEqual(held);
    }
  });
});

/** Two streets of a width that cross under lights, with 30 s of red left for the one from the west. */
function crossing(width: number, red = true) {
  const waits = (seed: number) => {
    let left = 0;
    while (signalState(seed, left).a !== 'green') left += 0.1;
    return left;
  };
  let seed = 0;
  while (Math.abs(waits(seed) - (red ? 30 : 0)) > 0.2) seed++;
  const b = new LifeBuilder();
  b.line([spot(-200), spot(0), spot(200)], LifeLine.roadMinor, width, 7);
  b.line([spot(0, -200), spot(0), spot(0, 200)], LifeLine.roadMinor, width, 8);
  b.signal(spot(0), width / 2 + 1, 90, 0, true, undefined, { seed });
  b.splitRoadJunctions(streetPm, 0);
  return streetWorld(b.finish());
}

describe('a queue at a red light', () => {
  /** How long a truck takes past three cars that wait, s, and until the last of them is over too. */
  const pass = (width: number, siren: boolean) => {
    const street = crossing(width),
      { life } = street,
      line = -(width / 2 + 7.75),
      queue = [0, 1, 2].map((i) => add(street, 'car', line - 7 * i, 1, { v: 0 })),
      truck = truckAt(street, line - 81, siren);
    let passed = 0;
    const over = run(street, 80, (time) => {
      const at = placeOf(life, truck).x;
      if (!passed && at > width / 2 + 5) passed = time;
      // Nobody drives out into the crossing for it.
      if (time < 29.5)
        for (const m of queue) expect(placeOf(life, m).x).toBeLessThan(-width / 2 - 2);
      return !!passed && queue.every((m) => placeOf(life, m).x > width / 2);
    });
    return { passed, over };
  };

  it.each([8, 12])('lets a siren by on a street %d m wide', (width) => {
    const { passed, over } = pass(width, true);
    expect(passed).toBeLessThan(24);
    expect(over).toBeLessThan(45);
  });

  it('has everyone else wait behind it', () => {
    expect(pass(8, false).passed).toBeGreaterThan(35);
  });
});

it('has whoever wants over a crossing wait for a siren that comes to it', () => {
  const street = crossing(8),
    { life } = street,
    truck = truckAt(street, -75);
  // From the north, with a green light.
  const car = add(street, 'car', 0, 1, {
    line: 1,
    from: life.geo.starts[1]!,
    d: 155 * streetPm,
    ...spot(0, -45),
    hx: 0,
    hy: 1,
  });
  const over = run(street, 25, () => placeOf(life, truck).x > 10);
  expect(over).toBeLessThan(18);
  expect(placeOf(life, car).y).toBeLessThan(-6);
  expect(run(street, 20, () => placeOf(life, car).y > 0)).toBeLessThan(8);
});
