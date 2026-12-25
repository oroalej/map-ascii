import { expect, it } from 'vitest';
import { hashString } from '../raster/geometry';
import { LifeLine } from './geometry';
import type { Movement } from './junctions';
import type { Mover } from './simulate';
import { SECOND_THOUGHTS } from './second-thoughts';
import {
  STREET,
  driver,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
} from './testing/narrow-street';
import { signalJunction } from './testing/signal-junction';

/** A street that goes on straight and to the right behind a junction. */
const crossroads = (side = true) =>
  streetWorld(
    streetGeometry({
      width: 6,
      ends: [-160, 0],
      more: (b) => {
        b.line([spot(0), spot(160)], LifeLine.roadMinor, 6, 8);
        b.line([spot(0, -160), spot(0)], LifeLine.roadMinor, 6, 9, 1);
        if (side) b.line([spot(0), spot(0, 160)], LifeLine.roadMinor, 6, 10);
      },
    }),
  );
/** Someone who comes to it while the street straight on is full, and how long it takes to be past. */
function comesTo({ world, life }: ReturnType<typeof crossroads>, limit = 40) {
  const queue = [9, 16, 23, 30]
    .map((at) => driver(life, 'car', at, 1, 0))
    .map((m, i) => {
      const line = 1,
        from = life.geo.starts[line]!;
      return Object.assign(m, { line, from, d: (9 + i * 7) * streetPm, rank: 0.001 * i });
    });
  const m: Mover = driver(life, 'car', -40, 1, 7);
  // Whatever it draws: it means to go straight on.
  m.routing = { seed: 1, turns: 0 };
  life.movers.push(...queue, m);
  let time = 0;
  for (; time < limit && m.line === 0; time += 0.05) {
    if (!m.shunned && m.routing?.plan && m.routing.plan.exit !== 2)
      m.routing = { ...m.routing, plan: { ...m.routing.plan, exit: 2, target: life.directedExit(2, m.routing.plan.vertex) } }; // prettier-ignore
    for (const q of queue) q.speed = q.v = 0;
    stepStreet(world);
  }
  return { m, time };
}

it('takes another street when the one it wants stays full', () => {
  const { m, time } = comesTo(crossroads());
  expect(m.line).toBe(3);
  expect(time).toBeGreaterThan(SECOND_THOUGHTS.after[0]);
  expect(time).toBeLessThan(SECOND_THOUGHTS.after[1] + 20);
});

it('takes another street at a green light too', () => {
  const { world, life, cars } = signalJunction([25]),
    { starts, lineIds } = life.geo,
    ahead = lineIds!.indexOf(hashString('signalized-road:2')),
    m = cars[0]!;
  // Both lanes of the street straight on are full right behind the junction.
  const queue = [15, 24].flatMap((at) =>
    [0.1, 0.75].map((lane): Mover => ({
      ...m,
      vehicle: 'car',
      line: ahead,
      from: starts[ahead]!,
      dir: 1,
      d: at * life.perMeter,
      x: STREET.middle - at * life.perMeter,
      hx: -1,
      lane,
      rank: 0.5 + at / 100 + lane / 1000,
    })),
  );
  life.movers.splice(0, life.movers.length, ...queue, m);
  m.routing = { seed: 1, turns: 0 };
  const from = m.line;
  for (let time = 0; time < 120 && m.line === from; time += 0.05) {
    if (!m.shunned && m.routing?.plan && m.routing.plan.exit !== ahead * 2)
      m.routing = { ...m.routing, plan: { ...m.routing.plan, exit: ahead * 2, target: life.directedExit(ahead * 2, m.routing.plan.vertex) } }; // prettier-ignore
    for (const q of queue) q.speed = q.v = 0;
    stepStreet(world);
  }
  expect(m.shunned?.has(ahead * 2)).toBe(true);
  expect(m.line).not.toBe(from);
  expect(m.line).not.toBe(ahead);
});

it('waits on where there is no other', () => {
  const { m } = comesTo(crossroads(false));
  expect(m.line).toBe(0);
});

it('counts for each of two streets that it wants into at once', () => {
  const { life } = crossroads(),
    m = driver(life, 'car', -5, 1, 0);
  const wants = (line: number) =>
    ({ line: 0, dir: 1, exit: { line, out: 1 } }) as unknown as Movement;
  let gave = false;
  for (life.time = 0; life.time < SECOND_THOUGHTS.after[1] + 1 && !gave; life.time += 0.1)
    for (const line of [1, 3]) gave ||= life.secondThoughts.shut(m, wants(line));
  expect(gave).toBe(true);
  expect(life.time).toBeGreaterThan(SECOND_THOUGHTS.after[0]);
});
