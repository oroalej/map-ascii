import { expect, it } from 'vitest';
import type { LifeBuilder } from './geometry';
import { LifeLine } from './geometry';
import {
  driver,
  placeOf,
  spot,
  STREET,
  stepStreet,
  streetGeometry,
  streetPm,
  streetTile,
  streetWorld,
} from './testing/narrow-street';
import type { Parked } from './simulate';

type Span = [number, number];
/** Something solid from x to x and y to y, m from the middle of the street. */
const solid = (b: LifeBuilder, [x0, x1]: Span, [y0, y1]: Span) =>
  b.area('blocked', [[spot(x0, y0), spot(x1, y0), spot(x1, y1), spot(x0, y1), spot(x0, y0)]]);

/** Steps until the driver heads west again and is `past` m from the middle. Returns how long, s. */
function untilBack({ world, life }: ReturnType<typeof streetWorld>, past: number, limit = 60) {
  const m = life.movers[0]!,
    dt = 0.05;
  for (let time = 0; time < limit; time += dt) {
    stepStreet(world, dt);
    if (m.dir === -1 && placeOf(life, m).x < past) return time;
  }
  return Infinity;
}

it('turns back before a wall across the street', () => {
  const geo = streetGeometry({ more: (b) => solid(b, [12, 16], [-6, 6]) });
  const street = streetWorld(geo);
  street.life.movers.push(driver(street.life, 'car', -20, 1));
  expect(untilBack(street, -10)).toBeLessThan(30);
});

it('backs out of a passage too narrow to turn round in', () => {
  const geo = streetGeometry({
    more: (b) => {
      solid(b, [-6, 14], [1.6, 6]);
      solid(b, [-6, 14], [-6, -1.6]);
      solid(b, [12, 16], [-6, 6]);
    },
  });
  const street = streetWorld(geo);
  street.life.movers.push(driver(street.life, 'car', -30, 1));
  expect(untilBack(street, -20)).toBeLessThan(60);
});

it('takes parked vehicles across the street for fixed, and turns back', () => {
  const street = streetWorld();
  const parked = (y: number): Parked => ({
    ...spot(14, y),
    hx: 1,
    hy: 0,
    vehicle: 'car',
    paint: 0,
  });
  street.life.parked.push(parked(-2), parked(0), parked(2));
  street.life.movers.push(driver(street.life, 'car', -20, 1));
  expect(untilBack(street, -10)).toBeLessThan(30);
});

it('backs up where its body is already over the edge of the tile', () => {
  // The street runs just inside the west edge: whoever drives south keeps right, over it.
  const x = 0.5 * streetPm;
  const street = streetWorld(
    streetGeometry({
      more: (b) =>
        b.line(
          [
            { x, y: STREET.y - 100 * streetPm },
            { x, y: STREET.y + 100 * streetPm },
          ],
          LifeLine.roadMinor,
          6,
        ),
    }),
    streetTile,
  );
  const { life, world } = street;
  const m = driver(life, 'car', 0, 1, 0, {
    line: 1,
    from: life.geo.starts[1]!,
    d: 100 * streetPm,
    x,
    y: STREET.y,
    hx: 0,
    hy: 1,
    speed: 8 * streetPm,
  });
  life.movers.push(m);
  expect(life.groundBodies(m)[0]!.x).toBeLessThan(0);
  m.roadBackoff = 3;
  for (let i = 0; i < 80 && m.roadBackoff !== undefined; i++) stepStreet(world);
  expect((STREET.y - m.y) / streetPm).toBeGreaterThan(2.5);
});
