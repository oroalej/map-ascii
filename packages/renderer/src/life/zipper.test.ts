import { describe, expect, it } from 'vitest';
import { LifeLine } from './geometry';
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
import { ZIPPER } from './zipper';

/** A one-way street from the west whose two lanes end in the middle, where one goes on. */
const merge = (width = 3.2) =>
  streetWorld(
    streetGeometry({
      width: 6,
      ends: [-160, 0],
      oneway: 1,
      more: (b) => b.line([spot(0), spot(160)], LifeLine.roadMinor, width, 8, 1),
    }),
  );
type Street = ReturnType<typeof merge>;
const LANE = { left: 0.25, right: 0.75 };
const inLane = (
  { life }: Street,
  lane: keyof typeof LANE,
  at: number,
  vehicle: CraftType = 'car',
  more: Partial<Mover> = {},
) => {
  const m = driver(life, vehicle, at, 1, 7, { lane: LANE[lane], chosenLane: LANE[lane], ...more });
  m.rank = Math.abs(at) / 1000;
  m.routing = { seed: 1, turns: 0 };
  return m;
};
/** So many cars behind each other in a lane, the first at a place. */
const queue = (street: Street, lane: keyof typeof LANE, first: number, count: number) =>
  Array.from({ length: count }, (_, i) => inLane(street, lane, first - i * 9));

/** Drives until all are well out of the merge. In which order they came out, and how long it took. */
function drive({ world, life }: Street, movers: Mover[], limit = 90) {
  life.movers.push(...movers);
  const out: Mover[] = [],
    bumps: string[] = [],
    dt = 0.1;
  let time = 0;
  for (; time < limit && out.length < movers.length; time += dt) {
    stepStreet(world, dt);
    const now = movers.map((m) => ({ ...placeOf(life, m), ...VEHICLES[m.vehicle!] }));
    movers.forEach((m, i) => {
      if (now[i]!.x > 12 && !out.includes(m)) out.push(m);
      for (let j = 0; j < i; j++)
        if (bodiesOverlap(now[i]!, now[j]!, 0)) bumps.push(`${j} and ${i} at ${time.toFixed(1)} s`);
    });
  }
  expect(bumps).toEqual([]);
  expect(out).toHaveLength(movers.length);
  return { out, time };
}
const sides = (out: Mover[]) => out.map((m) => (m.lane < 0.5 ? 'L' : 'R')).join('');

describe('two lanes that run into one', () => {
  it('let one from each side go in turn', () => {
    const street = merge();
    const { out } = drive(street, [
      ...queue(street, 'left', -30, 4),
      ...queue(street, 'right', -33, 4),
    ]);
    expect(sides(out)).toMatch(/^(LR){4}$|^(RL){4}$/);
  });

  it('take no longer for it than one behind the other', () => {
    const both = merge(),
      single = merge();
    const zipped = drive(both, [...queue(both, 'left', -30, 3), ...queue(both, 'right', -33, 3)]);
    const line = drive(single, queue(single, 'left', -30, 6));
    expect(zipped.time).toBeLessThan(line.time * 1.25);
  });

  it('let riders in turn too, though they are short and quick', () => {
    const street = merge();
    const riders = [-30, -34, -38, -42].map((at) => inLane(street, 'right', at, 'motorcycle'));
    const { out } = drive(street, [...queue(street, 'left', -31, 4), ...riders]);
    expect(sides(out)).not.toMatch(/RRR|LLL/);
  });

  it('wait for nobody who is still far off', () => {
    const street = merge();
    const { out } = drive(street, [
      ...queue(street, 'left', -30, 3),
      inLane(street, 'right', -30 - 3 * 9 - 2 * ZIPPER.abreast),
    ]);
    expect(sides(out)).toBe('LLLR');
  });

  it('pass whoever has its turn and stays where it is', () => {
    const street = merge();
    const stands = inLane(street, 'right', -14, 'car', { speed: 0, v: 0 });
    const movers = [stands, ...queue(street, 'left', -30, 3)];
    street.life.movers.push(...movers);
    for (let time = 0; time < 30; time += 0.1) {
      stepStreet(street.world, 0.1);
      stands.speed = stands.v = 0;
    }
    expect(movers.slice(1).every((m) => placeOf(street.life, m).x > 12)).toBe(true);
  });

  it('blinks for the lane that ends', () => {
    const street = merge();
    const [left] = queue(street, 'left', -30, 1),
      [right] = queue(street, 'right', -33, 1);
    street.life.movers.push(left!, right!);
    const seen = new Set<string>();
    for (let time = 0; time < 8; time += 0.1) {
      stepStreet(street.world, 0.1);
      for (const [m, side] of street.life.zipper.signals)
        seen.add(`${m === left ? 'left' : 'right'} lane blinks ${side}`);
    }
    expect([...seen]).toHaveLength(1);
    expect(['left lane blinks right', 'right lane blinks left']).toContain([...seen][0]);
  });

  it('leaves streets alone whose lanes go on', () => {
    const street = merge(6);
    street.life.movers.push(...queue(street, 'left', -30, 2), ...queue(street, 'right', -33, 2));
    for (let time = 0; time < 5; time += 0.1) stepStreet(street.world, 0.1);
    expect(street.life.lanesEnd(0, 1)).toBe(false);
    expect(street.life.zipper.signals.size).toBe(0);
    expect(street.life.movers.some((m) => (m.v ?? 0) < 3 * streetPm)).toBe(false);
  });
});
