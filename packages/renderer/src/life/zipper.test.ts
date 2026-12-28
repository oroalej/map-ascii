import { describe, expect, it } from 'vitest';
import { LifeLine } from './geometry';
import { JunctionTable } from './junctions';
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
import { lanesEnd } from './tile/carriageway';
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

  it('pass whoever stands just before the end as well', () => {
    const street = merge();
    const stands = inLane(street, 'right', -10.2, 'car', { speed: 0, v: 0 });
    const movers = [stands, ...queue(street, 'left', -30, 3)];
    street.life.movers.push(...movers);
    let time = 0;
    for (; time < 40 && placeOf(street.life, movers[3]!).x < 12; time += 0.1) {
      stepStreet(street.world, 0.1);
      stands.speed = stands.v = 0;
    }
    expect(time).toBeLessThan(20);
  });

  it('go by the junction where that lets only one of them go', () => {
    const { life } = merge();
    const at = (lane: keyof typeof LANE) =>
      inLane({ life } as Street, lane, -6, 'car', { speed: 0, v: 0, next: 2 });
    const [held, goes] = [at('left'), at('right')];
    life.movers.push(held, goes);
    life.prepareTraffic(() => true);
    // Both noses are at the line, but for a rounding error.
    const table = {
      holds: () => [{ carried: false, movement: { key: 'x', line: 0, dir: 1, ahead: -1e-9 } }],
      canEnter: (m: Mover) => m === goes,
    } as unknown as JunctionTable;
    for (let i = 0; i < 3; i++) life.zipper.prepare(table, 0.1);
    expect(life.zipper.leads(goes, held)).toBe(true);
    expect(life.zipper.leads(held, goes)).toBe(false);
  });

  it('pass whoever may go into the junction but stands behind the one who waits', () => {
    const { life } = merge();
    const at = (lane: keyof typeof LANE, vehicle: CraftType) =>
      inLane({ life } as Street, lane, -6, vehicle, { speed: 0, v: 0, next: 2 });
    const [car, rider] = [at('left', 'car'), at('right', 'motorcycle')];
    life.movers.push(car, rider);
    life.prepareTraffic(() => true);
    // The rider's nose is over the line, but it isn't through yet, and the junction lets both go.
    // The car had its turn before that one rolled up beside it.
    let nose = 2.5;
    const table = {
      holds: (m: Mover) => {
        const ahead = (m === car ? 2 : nose) * life.perMeter;
        return [{ carried: false, movement: { key: 'x', line: 0, dir: 1, ahead } }];
      },
      canEnter: () => true,
    } as unknown as JunctionTable;
    life.zipper.prepare(table, 0.1);
    nose = -0.3;
    const wait = (seconds: number) => {
      for (let time = 0; time < seconds; time += 0.1) life.zipper.prepare(table, 0.1);
    };
    wait(ZIPPER.patience - 0.5);
    expect(life.zipper.leads(car, rider)).toBe(true);
    wait(1);
    expect(life.zipper.leads(rider, car)).toBe(true);
    // And that one keeps the turn until the car moves again.
    wait(3 * ZIPPER.patience);
    expect(life.zipper.leads(rider, car)).toBe(true);
  });

  it('leave out whoever comes with a siren, or is held by the visitor', () => {
    const street = merge();
    const siren = inLane(street, 'right', -20, 'truck', {
      emergency: { lights: true } as Mover['emergency'],
    });
    const [first, second] = queue(street, 'left', -14, 2),
      other = inLane(street, 'right', -32);
    street.life.movers.push(first!, second!, siren, other);
    street.life.inspected = first;
    street.life.prepareTraffic(() => true);
    street.life.zipper.prepare(new JunctionTable(), 0.1);
    const holds = (m?: Mover) => street.life.zipper.holds(m!);
    expect([siren, first].map(holds)).toEqual([false, false]);
    expect([second, other].map(holds)).toEqual([true, true]);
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
    expect(lanesEnd(street.life, 0, 1)).toBe(false);
    expect(street.life.zipper.signals.size).toBe(0);
    expect(street.life.movers.some((m) => (m.v ?? 0) < 3 * streetPm)).toBe(false);
  });
});
