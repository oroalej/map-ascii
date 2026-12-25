import { describe, expect, it, vi } from 'vitest';
import { LifeInspection } from '../inspection';
import { bodiesOverlap } from '../occupancy';
import type { Mover, VisibleAgent } from '../simulate';
import { completeScenarioState } from '../testing/scenarios';
import { Coming } from './coming';
import { Going } from './going';
import { bodyOf } from './lot-state';
import { Seeking } from './seeking';
import {
  DT,
  driveAt,
  errandsOf,
  lotTown,
  perMeter,
  quietTown,
  standAt,
  type LotTown,
} from './town.test-utils';
import type { LotCar } from './types';

const standing = ({ life }: LotTown) => life.parked.filter((car): car is LotCar => !!car.lot);
const lotOf = ({ lots }: LotTown) => lots.lots[0]!;
const metres = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y) / perMeter;

/** Sees to it, step by step, that no car on its way in or out of a bay jumps or runs into another. */
function watched(town: LotTown) {
  const { life } = town;
  type Seen = { x: number; y: number; hx: number; hy: number; turns: boolean };
  let last = new Map<Mover, Seen>();
  const most = { step: 0, turn: 0 };
  let touching = 0;
  return {
    most,
    get touching() {
      return touching;
    },
    look() {
      const now = new Map<Mover, Seen>();
      for (const m of life.movers) {
        if (m.kind !== 'vehicle') continue;
        const pose = { ...life.pose(m), turns: !!m.offRoad },
          was = last.get(m);
        now.set(m, pose);
        if (!pose.turns && !was?.turns) continue;
        if (was) {
          most.step = Math.max(most.step, metres(pose, was));
          const same = Math.min(1, pose.hx * was.hx + pose.hy * was.hy);
          most.turn = Math.max(most.turn, (Math.acos(same) * 180) / Math.PI);
        }
        const body = bodyOf(pose, m.vehicle!, perMeter);
        const hits = (other: Parameters<typeof bodyOf>[0], vehicle: LotCar['vehicle']) =>
          metres(pose, other) < 9 && bodiesOverlap(body, bodyOf(other, vehicle, perMeter), -0.25);
        if (life.parked.some((car) => hits(car, car.vehicle))) touching++;
        for (const other of life.movers)
          if (other !== m && other.kind === 'vehicle' && hits(life.pose(other), other.vehicle!))
            touching++;
      }
      last = now;
    },
  };
}

describe('the cars of a parking lot', () => {
  it('are as many as the hour says, and the same for everyone', () => {
    const [few, more] = [lotTown({ level: 0.3 }), lotTown({ level: 0.8 })];
    const { length } = lotOf(few).spots;
    expect(length).toBeGreaterThan(80);
    expect(standing(few)).toHaveLength(Math.round(0.3 * length));
    expect(standing(more)).toHaveLength(Math.round(0.8 * length));
    // Whoever is there when few are is there when more are.
    expect(standing(more)).toEqual(expect.arrayContaining(standing(few)));
    expect(standing(lotTown({ level: 0.3 }))).toEqual(standing(few));
    // Another hour at the turn of the clock: those who stay are the very same.
    const before = standing(few);
    few.set(0.8);
    expect(standing(few)).toEqual(standing(more));
    expect(before.every((car) => standing(few).includes(car))).toBe(true);
    few.set(0);
    expect(standing(few)).toHaveLength(0);
  });

  it('come from the street into a bay, and back out of theirs and drive off', () => {
    const town = lotTown({ level: 0.6 }),
      { life } = town;
    const watch = watched(town);
    const came: { m: Mover; car?: LotCar }[] = [],
      went = new Map<Mover, { drove: boolean }>();
    const both = () => {
      watch.look();
      for (const errand of errandsOf(town)) {
        const m = errand.owner as Mover;
        if (!m.offRoad) continue;
        if (errand instanceof Coming) {
          if (!came.some((one) => one.m === m)) came.push({ m });
        } else if (!went.has(m)) went.set(m, { drove: false });
      }
      for (const one of came) {
        if (one.car || life.movers.includes(one.m)) continue;
        // It stands where it stopped, and is the same car.
        one.car = standing(town).find(
          (car) => metres(car, one.m) < 9 && car.paint === one.m.paint,
        )!;
        expect(one.car).toMatchObject({ vehicle: one.m.vehicle });
        expect(lotOf(town).spots.some(({ bay }) => metres(bay, one.car!) < 0.01)).toBe(true);
      }
      for (const [m, one] of went)
        if (!m.offRoad && (m.v ?? 0) > perMeter && life.movers.includes(m)) one.drove = true;
      return came.some(({ car }) => car) && [...went.values()].some(({ drove }) => drove);
    };
    town.pass(70, both, 2 * DT);
    expect(came.filter(({ car }) => car).length).toBeGreaterThan(0);
    expect([...went.values()].filter(({ drove }) => drove).length).toBeGreaterThan(0);
    expect(watch.most.step).toBeLessThan(0.35);
    expect(watch.most.turn).toBeLessThan(15);
    expect(watch.touching).toBe(0);
    // The streets have as many as before, more or less.
    expect(Math.abs(lotOf(town).count() - lotOf(town).target)).toBeLessThanOrEqual(4);
  });

  it('go round a full lot of a mall, and one waits for the next bay', () => {
    const town = lotTown({ level: 1 }),
      { life, lots } = town;
    const leaves = lots as unknown as { go(lot: unknown, fetched: boolean): void };
    const seen: Partial<Record<NonNullable<VisibleAgent['parking']>, VisibleAgent>> = {};
    const stood = new Map<Mover, number>();
    let takes = false,
      took = false,
      longest = 0,
      most = 0;
    const watch = watched(town);
    let steps = 0;
    town.pass(60, () => {
      watch.look();
      // Somebody goes back to their car every few seconds, until one is waited for.
      if (!takes && steps++ % 90 === 0) leaves.go(lotOf(town), false);
      const errands = errandsOf(town);
      most = Math.max(most, errands.filter((errand) => errand instanceof Seeking).length);
      if (!seen.waits)
        for (const agent of town.see()) if (agent.parking) seen[agent.parking] = agent;
      for (const errand of errands)
        if (errand instanceof Going && errand.taker?.stands) takes = true;
        else if (takes && errand instanceof Coming) took = true;
      // Nobody stands on the street for it.
      for (const m of life.movers) {
        const still = m.line < 2 && m.vehicle && (m.v ?? 0) < 0.1 * perMeter && town.near(m);
        stood.set(m, still ? (stood.get(m) ?? 0) + DT : 0);
        longest = Math.max(longest, stood.get(m)!);
      }
      return took && !!seen.seeks && !!seen.waits;
    });
    expect(most).toBeGreaterThan(1);
    expect(most).toBeLessThanOrEqual(5);
    // The one that waited has the bay.
    expect(took).toBe(true);
    expect(seen.seeks?.fieldLabel).toBe('Car looking for a parking spot (simulated)');
    expect(seen.waits?.lamps?.kind).toBe('hazard');
    expect(longest).toBeLessThan(20);
    expect(watch.touching).toBe(0);
  });

  it('stay at a full lot for a while if nobody goes round it for a bay', () => {
    const town = quietTown(1),
      { lots, lot } = town;
    const went = new Map<Going, number>();
    town.pass(
      60,
      () => {
        // It is always somebody's turn.
        lot.next = 0;
        for (const errand of errandsOf(town))
          if (errand instanceof Going && !went.has(errand)) went.set(errand, lots.clock);
        return went.size > 1;
      },
      3 * DT,
    );
    const [first, second] = [...went.values()];
    expect(second! - first!).toBeGreaterThan(40);
  });

  it('keep their hazard lights as they are while somebody looks at one that waits', () => {
    const town = quietTown(1),
      { lots, lot, world } = town;
    const inspection = new LifeInspection();
    Object.assign(world, { inspection });
    const m = driveAt(town, { line: 3, dir: 1, along: 45 }, 2);
    lots.begin(new Seeking(lots, lot, m, { line: 3, dir: 1, along: 45 }));
    town.step();
    const spot = lot.byLine.get(3)!.find(({ bay }) => bay.along > 63 * perMeter)!;
    lots.begin(new Going(lots, lot, spot, spot.car!, true));
    const waits = () => town.see().find(({ parking }) => parking === 'waits');
    expect(town.pass(15, () => !!waits(), 2 * DT)).toBeLessThan(15);
    const blinks = () => {
      const lamps = new Set<unknown>();
      town.pass(1.5, () => void lamps.add(waits()?.lamps), 2 * DT);
      return [...lamps];
    };
    expect(blinks()).toHaveLength(2);
    inspection.select({ id: waits()!.inspectionId!, revision: 1, time: 0 }, lots.clock);
    expect(blinks()).toEqual([expect.objectContaining({ kind: 'hazard' })]);
  });

  it('are all accounted for, whatever becomes of one of them', () => {
    const town = lotTown({ level: 0.9 }),
      { life } = town;
    const fits = () => {
      const cars = lotOf(town).spots.flatMap(({ car }) => car ?? []);
      expect(new Set(standing(town))).toEqual(new Set(cars));
      expect(life.movers.filter((m) => m.offRoad)).toHaveLength(
        errandsOf(town).filter(({ owner }) => (owner as Mover).offRoad).length,
      );
    };
    const turning = () => life.movers.find((m) => m.offRoad);
    // The ground of a bay is something else's from now on.
    const [first] = standing(town);
    life.parked.splice(life.parked.indexOf(first!), 1);
    town.pass(3);
    fits();
    expect(standing(town)).not.toContain(first);
    // Someone takes one off the map right as it turns.
    town.pass(30, () => !!turning());
    (town.world as unknown as { takeOff(life: unknown, m: Mover): void }).takeOff(life, turning()!);
    town.pass(1);
    fits();
    // Nobody looks at one that turns any more: it has parked, or gone.
    town.pass(30, () => !!turning());
    town.set(0.2);
    expect(turning()).toBeUndefined();
    expect(standing(town)).toHaveLength(lotOf(town).target);
    fits();
  });

  it('come back to their bays after an event that had the ground', () => {
    const town = lotTown({ level: 0.8 }),
      { life } = town;
    const cars = () => new Set([...life.residentParked()].filter((car) => car.lot));
    const known = () => new Set(lotOf(town).spots.flatMap(({ car }) => car ?? []));
    const close = (closed: boolean) =>
      life.reconcileSeasonalActors(
        () => false,
        ({ x }) => closed && x < 300 * perMeter,
        closed,
      );
    const before = standing(town).length;
    close(true);
    expect(standing(town).length).toBeLessThan(0.7 * before);
    // It stays closed for longer than it takes to notice that a bay is somebody else's.
    const keeps = vi.spyOn(life, 'reconcileSeasonalActors').mockReturnValue();
    town.pass(3);
    keeps.mockRestore();
    close(false);
    expect(new Set(standing(town))).toEqual(cars());
    expect(cars()).toEqual(known());
    // Those who leave meanwhile don't come back with the others.
    close(true);
    town.set(0);
    close(false);
    expect(standing(town)).toHaveLength(0);
  });

  it('stay if people stand in their way, and the street is free again', () => {
    const town = lotTown({ level: 0.9 }),
      { life, lots } = town;
    const spot = lotOf(town).spots.find(
      (one) =>
        one.car &&
        lotOf(town)
          .out(one)
          .some((way) => lotOf(town).open(one, way, true)),
    )!;
    const { car, bay } = spot;
    standAt(town, life.pointAt(bay.line, bay.along));
    const going = new Going(lots, lotOf(town), spot, car!, true);
    lots.begin(going);
    const keepsOff = () =>
      (lots.streets as unknown as { holds: Map<object, unknown> }).holds.has(going);
    let held = 0;
    const over = town.pass(
      40,
      () => {
        if (keepsOff()) held += 3 * DT;
        return going.over;
      },
      3 * DT,
    );
    expect(over).toBeLessThan(40);
    expect(spot.car).toBe(car);
    expect(held).toBeLessThan(11);
    expect(keepsOff()).toBe(false);
  });

  it('let one by that can no longer stop, and then leave', () => {
    const town = lotTown({ level: 0.6 }),
      { lots } = town,
      lot = lotOf(town);
    town.step();
    const spot = lot.byLine
      .get(3)!
      .find((one) => one.car && lot.open(one, { dir: 1, tail: false }, true))!;
    const at = spot.bay.along / perMeter,
      car = spot.car!;
    const m = driveAt(town, { line: 3, dir: 1, along: at - 17 }, 3.6);
    const going = new Going(lots, lot, spot, car, true);
    lots.begin(going);
    let stood = 0,
      left = -Infinity;
    town.pass(40, () => {
      if ((m.v ?? 0) < 0.1 * perMeter) stood += DT;
      if (going.owner !== car) left = m.line === 3 ? lots.streets.along(m) - at : Infinity;
      return left > -Infinity;
    });
    expect(left).toBeGreaterThan(3);
    expect(stood).toBeLessThan(1);
  });

  it('go round once more for a bay that lies behind them', () => {
    const town = lotTown({ level: 0.2 }),
      { lots, life } = town,
      lot = lotOf(town);
    town.step();
    const line = 3,
      way = { dir: 1, tail: false } as const;
    const spot = lot.byLine
      .get(line)!
      .find((one) => lot.isFree(one, 0) && lot.open(one, way) && lot.gate(one, way) < 40)!;
    const m = driveAt(town, { line, dir: 1, along: 70 }, 3.6);
    const errand = new Coming(lots, lot, m, spot, way);
    lots.begin(errand);
    let stood = 0,
      longest = 0;
    town.pass(110, () => {
      stood = !m.offRoad && (m.v ?? 0) < 0.1 * perMeter ? stood + DT : 0;
      longest = Math.max(longest, stood);
      return errand.over;
    });
    expect(errand.over).toBe(true);
    expect(life.movers).not.toContain(m);
    expect(longest).toBeLessThan(12);
  });

  it('are done with it when fewer are drawn from now on', () => {
    const town = lotTown({ level: 0.9 }),
      { life } = town;
    const turning = () => life.movers.find((m) => m.offRoad);
    town.pass(30, () => !!turning());
    const m = turning()!;
    m.rank = 0.9;
    town.see(0.3);
    town.step();
    expect(m.offRoad).toBeUndefined();
    expect(errandsOf(town).some(({ owner }) => owner === m)).toBe(false);
  });

  it('do the same again in the same city', () => {
    const run = () => {
      const town = lotTown({ level: 0.9 });
      town.pass(12);
      return JSON.stringify(completeScenarioState(town.world));
    };
    expect(run()).toBe(run());
  });

  it('leave a city alone that has no hours for its lots', () => {
    const { life, world } = lotTown({ parking: false });
    expect(life.lots).toBeUndefined();
    expect(life.parked.some((car) => car.lot)).toBe(false);
    world.setParking({});
    expect(life.lots).toBeDefined();
    world.setParking(undefined);
    expect(life.lots).toBeUndefined();
    expect(life.parked.some((car) => car.lot)).toBe(false);
  });
});
