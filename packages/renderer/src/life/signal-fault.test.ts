import { describe, expect, it } from 'vitest';
import { SIGNAL } from './config';
import { bodiesOverlap, pointInside } from './occupancy';
import { FAULT } from './signals';
import type { Mover } from './simulate';
import { signalJunction } from './testing/signal-junction';

const HZ = 10;
/** The whole fault, from the clicks until the lights have been back for a few seconds. */
const SECONDS = 1 + FAULT.seconds + SIGNAL.amber + FAULT.red + 5;

/** Who ran into whom around a junction, and who got over it, with its lights and without them. */
function cross(crowd: number, broken: boolean) {
  const f = signalJunction([30, 45], crowd);
  const { life, cars, people, far } = f;
  const inside = new Set<Mover>(),
    walking = new Set<Mover>();
  const met: string[] = [];
  let through = 0,
    walked = 0;
  for (let i = 0; i < SECONDS * HZ; i++) {
    if (broken && i === HZ) {
      const wents = Array.from({ length: FAULT.clicks }, () => f.click());
      expect(wents.at(-1)).toBe('broke');
    }
    f.step(1 / HZ);
    const near = (owners: Mover[]) =>
      owners.filter((m) => far(m) < 40).map((m) => ({ m, bodies: life.groundBodies(m) }));
    const vehicles = near(cars),
      walkers = near(people);
    vehicles.forEach((one, at) => {
      for (const other of [...vehicles.slice(at + 1), ...walkers])
        if (one.bodies.some((a) => other.bodies.some((b) => bodiesOverlap(a, b, -0.05))))
          met.push(`${other.m.kind} ${(i / HZ).toFixed(1)}`);
      if (far(one.m) < 8) inside.add(one.m);
      else if (far(one.m) > 14 && inside.delete(one.m) && i > HZ && i < HZ * FAULT.seconds)
        through++;
    });
    for (const { m, bodies } of walkers) {
      const over = life.crossingWaits.records.some(({ quad }) =>
        bodies.some((body) => pointInside(body, [quad])),
      );
      if (over) walking.add(m);
      else if (walking.delete(m)) walked++;
    }
  }
  return { met, through, walked };
}

describe('a busy junction', () => {
  it('has vehicles take turns while its lights are out', () => {
    const { met, through } = cross(0, true);
    expect(met).toEqual([]);
    expect(through).toBeGreaterThanOrEqual(3);
  });
  it.each([
    ['with its lights', false],
    ['while they are out, when people go first', true],
  ])('has nobody run into another %s', (_, broken) => {
    const { met, walked } = cross(8, broken);
    expect(met).toEqual([]);
    expect(walked).toBeGreaterThan(broken ? 5 : 2);
  });
});
