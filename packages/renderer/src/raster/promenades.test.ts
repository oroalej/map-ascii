import { expect, it } from 'vitest';
import { LAMP_STRIDE, LampState } from '../life/lights';
import { placePromenadeLamps, PROMENADE, type Promenade } from './promenades';

const EXTENT = 4096;
/** A unit is a quarter of a meter: the tile is about 1 km wide. */
const UNIT = 0.25;
const WIDTH = 8,
  EVERY = 15,
  X = 2000;
const walk = (points: Promenade['points'], over: Partial<Promenade> = {}): Promenade => ({
  ...{ points, width: WIDTH, every: EVERY, street: 5 },
  ...over,
});
const south = walk([
  { x: X, y: 0 },
  { x: X, y: EXTENT },
]);
const lampsOf = (
  promenades: Promenade[],
  others: Parameters<typeof placePromenadeLamps>[1] = [],
  origin = { x: 0, y: 0 },
  unit = UNIT,
) => {
  const { lamps, streets } = placePromenadeLamps(promenades, others, unit, unit, EXTENT, origin);
  const all = Array.from({ length: lamps.length / LAMP_STRIDE }, (_, i) =>
    lamps.slice(i * LAMP_STRIDE, (i + 1) * LAMP_STRIDE),
  );
  return { all, streets };
};

it('has a row along both curbs, two and two across from each other', () => {
  const { all, streets } = lampsOf([south]);
  const [west, east] = [-1, 1].map((side) => all.filter(([x]) => Math.sign(x! - X) === side));
  expect(west!.length).toBeGreaterThan((EXTENT * UNIT) / EVERY - 2);
  expect(east!.map(([, y]) => y)).toEqual(west!.map(([, y]) => y));
  west!.slice(1).forEach(([, y], i) => expect((y! - west![i]![1]!) * UNIT).toBeCloseTo(EVERY));
  for (const [x, y, state, seed, tipX, tipY, footX, footY] of all) {
    expect(Math.abs(x! - X) * UNIT).toBeCloseTo(WIDTH / 2 + PROMENADE.curb);
    // Its light is over the walk, away from the road.
    expect((Math.abs(tipX! - X) - Math.abs(x! - X)) * UNIT).toBeCloseTo(PROMENADE.arm);
    expect([tipY, footX, footY]).toEqual([y, X, y]);
    // They are looked after: none is out for good, and all have the same warm light.
    expect(state).toBe(LampState.working);
    expect(seed! >> 3).toBe(0);
  }
  expect(streets).toEqual(all.map(() => 5));
});

it('has each where it is, whichever tile or zoom places it and whichever way the street runs', () => {
  // One right on the edge of a tile is the next one's.
  const at = (all: number[][], from = 0, unit = UNIT) =>
    all.map(([x, y]) => `${Math.round(x! * unit)},${Math.round((y! + from) * unit)}`).filter((of) => !/,(0|1024)$/.test(of)).sort(); // prettier-ignore
  const whole = at(lampsOf([south]).all);
  const back = walk([...south.points].reverse());
  expect(at(lampsOf([back]).all)).toEqual(whole);
  // The same street in the tile below, and in one of a zoom less.
  const below = lampsOf([south], [], { x: 0, y: EXTENT }).all;
  const far = lampsOf([walk([{ x: X / 2, y: 0 }, { x: X / 2, y: EXTENT }])], [], undefined, 2 * UNIT).all; // prettier-ignore
  expect(at(far, 0, 2 * UNIT)).toEqual([...whole, ...at(below, EXTENT)].sort());
});

it('leaves the corners of other streets free', () => {
  const across = {
    points: [
      { x: X, y: 1000 },
      { x: EXTENT, y: 1000 },
    ],
    width: 30,
  };
  const { all } = lampsOf([south], [across]);
  const near = (side: number) =>
    all.filter(
      ([x, y]) => Math.sign(x! - X) === side && Math.abs(y! - 1000) * UNIT < 15 + PROMENADE.clear,
    );
  expect(near(1)).toHaveLength(0);
  // Beside its end the other curb goes on, but for what is right behind it.
  expect(near(-1).length).toBeLessThan(3);
  expect(all.length).toBeGreaterThan(130);
});

it('has none in the road where a promenade turns or meets another, and no two pairs together', () => {
  // In the middle of a tile each way, at any place of the lattice.
  for (let shift = 0; shift < 60; shift += 7) {
    const [x, y] = [X + shift, 2000 + shift];
    const bend = walk([{ x, y: 0 }, { x, y }, { x: EXTENT, y }]); // prettier-ignore
    const other = walk([{ x, y }, { x, y: EXTENT }], { street: 6 }); // prettier-ignore
    for (const walks of [[bend], [bend, other]]) {
      const { all } = lampsOf(walks);
      const feet = [...new Set(all.map(([, , , , , , fx, fy]) => `${fx},${fy}`))].map((f) => f.split(',').map(Number)); // prettier-ignore
      for (const [px, py] of all) {
        // From the line that goes down and the one that goes right.
        const down =
          py! <= y || walks.length > 1 ? Math.abs(px! - x) : Math.hypot(px! - x, py! - y);
        const right = px! >= x ? Math.abs(py! - y) : Math.hypot(px! - x, py! - y);
        expect(Math.min(down, right) * UNIT).toBeGreaterThanOrEqual(WIDTH / 2);
      }
      if (walks.length === 1)
        feet.forEach(([fx, fy], i) => {
          for (const [gx, gy] of feet.slice(i + 1))
            expect(Math.hypot(gx! - fx!, gy! - fy!) * UNIT).toBeGreaterThan(EVERY / 2 - 0.01);
        });
    }
  }
});
