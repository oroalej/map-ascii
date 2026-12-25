import { describe, expect, it } from 'vitest';
import type { Pose } from '../curves';
import { bodiesOverlap, type Point } from '../occupancy';
import type { Mover } from '../simulate';
import { Coming } from './coming';
import { Going } from './going';
import { backedIn, bodyOf, SHUTS, type Spot } from './lot-state';
import type { Maneuver } from './maneuver';
import { DT, driveAt, errandsOf, perMeter, quietTown, standAt } from './town.test-utils';

type Town = ReturnType<typeof quietTown>;
const dt = 2 * DT;
const metres = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y) / perMeter;
const turnOf = (errand: Coming | Going) => (errand as unknown as { turn?: Maneuver }).turn!;

/** Has somebody stand in the way of a car that turns, until that is over, and watches it. */
function hold(town: Town, errand: Coming | Going, m: Mover, place: Point) {
  const { life } = town,
    turn = turnOf(errand);
  const someone = standAt(town, place);
  const where = (): Pose => ({
    ...(errand instanceof Going && errand.over ? errand.car : life.pose(m)),
  });
  const saw = { seconds: 0, done: 0, fastest: 0, touches: false };
  let last = where();
  saw.seconds = town.pass(
    40,
    () => {
      const pose = where(),
        body = bodyOf(pose, m.vehicle!, perMeter);
      saw.done = Math.max(saw.done, turn.done);
      saw.fastest = Math.max(saw.fastest, metres(pose, last) / dt);
      saw.touches ||= life.groundBodies(someone, 0, []).some((one) => bodiesOverlap(body, one, 0));
      last = pose;
      return errand.over;
    },
    dt,
  );
  return saw;
}

/** It got some way, waited, and went back without a jump or touching anybody. */
function expectReturn({ seconds, done, fastest, touches }: ReturnType<typeof hold>) {
  expect(done).toBeGreaterThan(0.3);
  expect(done).toBeLessThan(0.9);
  expect(seconds).toBeGreaterThan(8);
  expect(seconds).toBeLessThan(25);
  expect(fastest).toBeLessThan(2);
  expect(touches).toBe(false);
}
function expectNothingLeft(town: Town, spot: Spot) {
  const { streets } = town.lots;
  expect(errandsOf(town)).toEqual([]);
  expect(streets.quiet).toBe(true);
  expect(streets.turning.size).toBe(0);
  expect(town.life.movers.some(({ offRoad }) => offRoad)).toBe(false);
  expect(spot.kept).toBeUndefined();
}

describe('a car that finds somebody in its way as it', () => {
  it.each([
    ['backs out', false],
    ['drives out', true],
  ])('%s goes back into its bay, and stays there', (_, tail) => {
    const town = quietTown(0.6),
      { lots, lot, life } = town;
    const spot = lot.byLine
      .get(3)!
      .find(
        (one) =>
          one.car &&
          backedIn(one.bay, one.car) === tail &&
          lot.out(one).some((way) => lot.open(one, way, true)),
      )!;
    const car = spot.car!,
      before = { ...car };
    const going = new Going(lots, lot, spot, car, true);
    lots.begin(going);
    town.pass(10, () => going.owner !== car, dt);
    const m = going.owner as Mover;
    expect(m.offRoad).toBeDefined();

    expectReturn(hold(town, going, m, turnOf(going).start()));
    expectNothingLeft(town, spot);
    expect(life.movers).not.toContain(m);
    expect(spot.car).toBe(car);
    expect(car).toEqual(before);
    expect(life.parked.filter((one) => metres(one, spot.bay) < 1)).toEqual([car]);
    // Whoever else could leave does now, but not this one again.
    const { go } = lots as unknown as { go: (lot: unknown, fetched: boolean) => void };
    for (let i = 0; i < lot.spots.length; i++) go.call(lots, lot, true);
    const leaving = errandsOf(town).map((errand) => (errand as Going).spot);
    expect(leaving.length).toBeGreaterThan(20);
    expect(leaving).not.toContain(spot);
  });

  it.each([
    ['drives in', false],
    ['backs in', true],
  ])('%s goes back to its lane, and drives on', (_, tail) => {
    const town = quietTown(0.2),
      { lots, lot, life } = town;
    const way = { dir: 1, tail } as const;
    // In the middle of the street, where that is straight.
    const spot = lot.byLine.get(3)!.find((one) => {
      const on = one.bay.along / perMeter;
      return on > 50 && on < 60 && lot.isFree(one, 0) && lot.open(one, way);
    })!;
    const gate = lot.gate(spot, way);
    const m = driveAt(town, { line: 3, dir: 1, along: gate - 8 }, 2);
    const coming = new Coming(lots, lot, m, spot, way);
    lots.begin(coming);
    town.pass(15, () => turnOf(coming)?.done > 0.3, dt);
    expect(m.offRoad).toBeDefined();

    const lane = turnOf(coming).start();
    expectReturn(hold(town, coming, m, spot.bay));
    expectNothingLeft(town, spot);
    expect(metres(life.pose(m), lane)).toBeLessThan(0.05);
    expect(m.laneSignal).toBeUndefined();
    expect(spot.car).toBeUndefined();
    // Nobody wants this bay for a while.
    expect(lot.isFree(spot, lots.clock)).toBe(false);
    expect(lot.isFree(spot, lots.clock + SHUTS)).toBe(true);
    expect(town.pass(10, () => lots.streets.along(m) > gate + 10, dt)).toBeLessThan(10);
    expect(life.movers).toContain(m);
  });
});
