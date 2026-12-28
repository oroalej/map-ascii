import { describe, expect, it, vi } from 'vitest';
import { activityLevels, MEET } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import type { ServiceState } from './service-vehicles';
import type { Mover } from './simulate';
import { driver, placeOf, spot, stepStreet, streetGeometry, streetPm, streetWorld } from './testing/narrow-street'; // prettier-ignore

type Span = [number, number];
/** Buildings on both sides of a street from x to x, m from its middle: only one fits between. */
const pinch = (b: LifeBuilder, [x0, x1]: Span, wide = 3) => {
  for (const [y0, y1] of [
    [wide / 2, 4],
    [-4, -wide / 2],
  ] as Span[])
    b.area('blocked', [[spot(x0, y0), spot(x1, y0), spot(x1, y1), spot(x0, y1), spot(x0, y0)]]);
};
type Street = ReturnType<typeof streetWorld>;
/** Steps until `done`, or for `seconds`. Returns how long that took. */
function run({ world }: Street, seconds: number, each: (time: number) => boolean | void) {
  let time = 0;
  for (; time < seconds; time += 0.05) {
    stepStreet(world);
    if (each(time)) break;
  }
  return time;
}
const speed = (m: Mover) => (m.v ?? 0) / streetPm;

describe('someone who appears in front of one that overtakes', () => {
  /** A car past the middle of a tricycle, and another that comes at it from `gap` m away. */
  const appears = (gap: number) => {
    const street = streetWorld(),
      { life } = street;
    const slow = driver(life, 'tricycle', -105, 1, 6),
      passer = driver(life, 'car', -122, 1, 8, { rank: 0.3 });
    life.movers.push(slow, passer);
    run(street, 20, () => !!passer.maneuver && life.travelled(passer) > life.travelled(slow) - 2.5);
    expect(passer.maneuver?.kind).toBe('pass');
    const other = driver(life, 'car', placeOf(life, passer).x + gap, -1, 8, { rank: 0.2 });
    life.movers.push(other);
    return { street, life, passer, other };
  };

  it('has them stop in time, not at its bumper', () => {
    const { street, passer, other, life } = appears(45);
    let was = speed(other),
      hardest = 0;
    run(street, 15, () => {
      hardest = Math.max(hardest, (was - speed(other)) / 0.05);
      was = speed(other);
      return passer.maneuver === undefined;
    });
    expect(hardest).toBeLessThan(8);
    expect(placeOf(life, passer).y).toBeGreaterThan(1);
  });

  it('gets it back into its lane where they end up nose to nose', () => {
    const { street, passer } = appears(25);
    expect(run(street, 60, () => passer.maneuver === undefined)).toBeLessThan(40);
  });
});

it('tells of whoever waited for another at a narrow place', () => {
  const street = streetWorld(streetGeometry({ more: (b) => pinch(b, [-8, 8]) })),
    { life } = street;
  const turn = vi.spyOn(life.overtakes, 'turn');
  const first = driver(life, 'car', -30, 1),
    second = driver(life, 'car', 45, -1);
  life.movers.push(first, second);
  run(street, 40, () => placeOf(life, second).x < -30);
  expect(turn.mock.calls).toEqual([[first, second]]);
});

it("has a truck that backs out of another's way beep, and tells of it once", () => {
  const street = streetWorld(streetGeometry({ more: (b) => pinch(b, [-40, 40], 4) })),
    { life, world, center } = street;
  const retreat = vi.spyOn(life.overtakes, 'retreat');
  life.movers.push(
    driver(life, 'truck', -9, 1, 8, { v: 0 }),
    driver(life, 'truck', 4, -1, 8, { v: 0 }),
  );
  let beeps = 0;
  run(street, 3, () => {
    const backing = world.visible(18, activityLevels(1), center).filter((agent) => agent.backing);
    expect(backing.length).toBeLessThanOrEqual(1);
    beeps += backing.length;
  });
  expect(retreat).toHaveBeenCalledTimes(1);
  expect(beeps).toBeGreaterThan(20);
});

it('keeps a turn in one street apart from one in the next', () => {
  const b = new LifeBuilder();
  b.line([spot(-160), spot(0)], LifeLine.roadMinor, 6, 7);
  b.line([spot(0), spot(160)], LifeLine.roadMinor, 6, 8);
  for (const span of [[-34, -28], [15, 23], [60, 75]] as Span[]) pinch(b, span); // prettier-ignore
  const street = streetWorld(b.finish()),
    { life } = street;
  const onNext = (at: number, pace: number) => {
    const m = driver(life, 'car', at, -1, pace);
    m.line = 1;
    m.from = life.geo.starts[2]! - 1;
    m.d = Math.abs(m.x - life.geo.coords[m.from * 2]!);
    return m;
  };
  // One keeps it waiting at the first, so it is still in there when it asks for the next.
  const car = driver(life, 'car', -58, 1),
    others = [onNext(6, 3), onNext(75, 1.5)];
  life.movers.push(car, ...others);
  for (const m of life.movers) m.routing = { seed: 1, turns: 0 };
  let stood = 0;
  run(street, 40, () => {
    const at = placeOf(life, car).x;
    // Whoever is in the last one already has it to itself.
    if (placeOf(life, others[1]!).x > 60) expect(at).toBeLessThan(58);
    if (at > 24 && car.roadBackoff !== undefined) stood++;
    return at > 80;
  });
  expect(stood).toBe(0);
  expect(placeOf(life, car).x).toBeGreaterThan(80);
});

it('stops backing out once there is nobody left to make way for', () => {
  const street = streetWorld(streetGeometry({ more: (b) => pinch(b, [-40, 40]) })),
    { life } = street;
  const pair = [
    driver(life, 'car', -9, 1, 8, { v: 0 }),
    driver(life, 'car', 4, -1, 8, { v: 0 }),
  ] as const;
  life.movers.push(...pair);
  run(street, 3, () => {});
  const stays = pair.find((m) => m.roadBackoff !== undefined)!;
  expect(stays).toBeDefined();
  life.release(pair.find((m) => m !== stays)!);
  run(street, 3, () => {});
  expect(stays.roadBackoff).toBeUndefined();
  expect(speed(stays)).toBeGreaterThan(1);
});

it('backs up when asked to, also while it waits for its turn', () => {
  const street = streetWorld(streetGeometry({ more: (b) => pinch(b, [-10, 10]) })),
    { life } = street;
  // One that comes out at a walking pace, so the other has to wait.
  const waits = driver(life, 'car', -30, 1);
  life.movers.push(waits, driver(life, 'car', 8, -1, 1));
  run(street, 10, () => life.oncoming.holds(waits) && speed(waits) < 0.05);
  const { x } = placeOf(life, waits);
  expect(x).toBeGreaterThan(-28);
  life.askBack(waits);
  run(street, 4, () => {});
  expect(placeOf(life, waits).x).toBeLessThan(x - 2);
});

it('never asks an ambulance at its scene to back up', () => {
  const b = new LifeBuilder();
  b.line([spot(-160), spot(160)], LifeLine.roadMinor, 6, 7);
  b.line([spot(0, -80), spot(0, 80)], LifeLine.roadMinor, 6, 8);
  const street = streetWorld(b.finish()),
    { life } = street;
  const ambulance = driver(life, 'car', 0, 1, 8, { v: 0 });
  Object.assign(ambulance, {
    line: 1,
    from: life.geo.starts[1]!,
    d: 80 * streetPm,
    hx: 0,
    hy: 1,
    emergency: { phase: 'onscene' },
  });
  life.movers.push(driver(life, 'car', -20, 1), ambulance);
  run(street, 14, () => {
    expect(ambulance.roadBackoff).toBeUndefined();
  });
  expect(placeOf(life, life.movers[0]!).x).toBeLessThan(0);
});

it('gives way before the rails, not on them', () => {
  const track = -20;
  const street = streetWorld(
      streetGeometry({
        more: (b) => {
          pinch(b, [-10, 14]);
          b.line([spot(track, -190), spot(track, 190)], LifeLine.rail, 0, 9);
        },
      }),
    ),
    { life } = street;
  const car = driver(life, 'car', -60, 1);
  life.movers.push(car, ...[26, 35, 44, 53].map((x) => driver(life, 'car', x, -1)));
  let waited = 0;
  run(street, 40, () => {
    const { x } = placeOf(life, car);
    if (speed(car) < MEET.standing) {
      waited += 0.05;
      expect(x + 2.2 < track - 3 || x - 2.2 > track + 3, `stands at ${x}`).toBe(true);
    }
    return x > 30;
  });
  expect(waited).toBeGreaterThan(1);
  expect(placeOf(life, car).x).toBeGreaterThan(30);
});

it('has a truck that was called and waits in a corner go and see before long: the other may be waiting for that corner', () => {
  const goes = (service?: ServiceState) => {
    const street = streetWorld(streetGeometry({ more: (b) => pinch(b, [-10, 10]) })),
      { life } = street;
    vi.spyOn(life.oncoming as unknown as { inJunction: () => boolean }, 'inJunction').mockReturnValue(true); // prettier-ignore
    const waits = driver(life, 'car', -30, 1, 8, service ? { service } : {});
    life.movers.push(waits, driver(life, 'car', 4, -1, 0));
    const stood = run(street, 20, () => life.oncoming.holds(waits));
    return run(street, 20, () => !life.oncoming.holds(waits)) - Number(stood >= 20) * 100;
  };
  const soon = goes({ id: 'truck', goes: true });
  expect(soon).toBeGreaterThan(2);
  expect(soon).toBeLessThan(MEET.corner + 2);
  expect(goes({ id: 'truck' })).toBeGreaterThan(19);
  expect(goes()).toBeGreaterThan(19);
});

it('lets one of two in who wait at the far ends of a long street that only one fits through', () => {
  const b = new LifeBuilder();
  b.line([spot(-160), spot(-55)], LifeLine.roadMinor, 8, 7);
  b.line([spot(-55), spot(55)], LifeLine.roadMinor, 6, 8);
  b.line([spot(55), spot(160)], LifeLine.roadMinor, 8, 9);
  // Nobody can turn into these.
  b.line([spot(-55, -60), spot(-55)], LifeLine.roadMinor, 6, 10, 1);
  b.line([spot(55, -60), spot(55)], LifeLine.roadMinor, 6, 11, 1);
  pinch(b, [-45, 45]);
  const street = streetWorld(b.finish()),
    { life } = street;
  const at = (x: number, dir: 1 | -1, line: number) => {
    const from = life.geo.starts[line + Number(dir < 0)]! - Number(dir < 0),
      m = driver(life, 'car', x, dir);
    return Object.assign(m, { line, from, d: Math.abs(m.x - life.geo.coords[from * 2]!) });
  };
  const [one, other] = [at(-85, 1, 0), at(85, -1, 2)];
  life.movers.push(one, other);
  const time = run(street, 60, () => placeOf(life, one).x > 70 && placeOf(life, other).x < -70);
  expect(time).toBeLessThan(59);
});
