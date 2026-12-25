import { expect, it } from 'vitest';
import { DRIVER, FOLLOW, kinematicsOf } from './config';
import { projectMover, SegmentGrid } from './continuity';
import { LifeBuilder, LifeLine } from './geometry';
import { BRAKE } from './lamps';
import { settle, approach } from './motion';
import { signalState } from './signals';
import { TileLife, type Mover } from './simulate';
import {
  brakeShare,
  extraGap,
  extraHeadway,
  greenReaction,
  hasTemperament,
  launchAccel,
  paceDrift,
} from './temperament';
import { driveMover, drivePm as pm, driveRoad, driveStep, driveTile } from './testing/driving';
import { VEHICLES, type CraftType } from './vehicles';

const driver = (rank: number, vehicle: CraftType = 'car') =>
  ({ kind: 'vehicle', vehicle, rank, speed: 10 }) as Mover;
const ranks = Array.from({ length: 200 }, (_, i) => (i + 0.37) / 200);

it('gives drivers stable differences that never take room away', () => {
  for (const trait of [extraHeadway, extraGap, brakeShare, greenReaction])
    expect(new Set(ranks.map((r) => trait(driver(r)).toFixed(3))).size).toBeGreaterThan(50);
  for (const rank of ranks) {
    const m = driver(rank);
    expect(extraHeadway(m)).toBe(extraHeadway(driver(rank)));
    expect(extraHeadway(m)).toBeGreaterThanOrEqual(0);
    expect(extraGap(m)).toBeGreaterThan(0);
    expect(brakeShare(m)).toBeLessThanOrEqual(1);
    for (const v of [0, 1, 5]) {
      const accel = launchAccel(m, 2, v);
      expect(accel).toBeGreaterThan(0);
      expect(accel).toBeLessThanOrEqual(2 * DRIVER.accel.default![1]);
    }
  }
  const launch = (vehicle: CraftType) =>
    ranks.reduce((n, r) => n + launchAccel(driver(r, vehicle), 1, 5), 0) / ranks.length;
  expect(launch('motorcycle')).toBeGreaterThan(launch('car'));
  expect(launch('car')).toBeGreaterThan(launch('jeepney'));
});

it('keeps urgent runs out of it', () => {
  const m = driver(0.4, 'ambulance');
  expect(hasTemperament(m)).toBe(true);
  m.emergency = { lights: true } as NonNullable<Mover['emergency']>;
  expect(hasTemperament(m)).toBe(false);
});

it('keeps every driver on the same traits and pace across a tile handoff', () => {
  const life = driveRoad(),
    m = driveMover(life, 1000, 8, 0.61);
  const copy = projectMover(life, life, m, new SegmentGrid(life.geo, pm))!;
  for (const trait of [extraHeadway, extraGap, brakeShare, greenReaction])
    expect(trait(copy)).toBe(trait(m));
  expect(paceDrift(copy, 123.4)).toBe(paceDrift(m, 123.4));
});

it('lets the brake go at the end of a stop without ever asking for more than comfort', () => {
  const brake = 3;
  for (const lead of [0, 4]) {
    let previous = Infinity;
    for (let gap = 40; gap > 0.1; gap -= 0.01) {
      const v = settle(gap, lead, brake, 1);
      expect(v).toBeLessThanOrEqual(approach(gap, lead, brake));
      expect(v).toBeLessThan(previous);
      const slowing = v * ((v - settle(gap - 0.01, lead, brake, 1)) / 0.01);
      expect(slowing).toBeLessThanOrEqual(brake * 1.01);
      if (lead === 0 && v < 0.5) expect(slowing).toBeLessThan(brake / 2);
      previous = v;
    }
  }
  expect(settle(0, 0, brake, 1)).toBe(0);
});

it('varies the pace of free traffic and boats without a flicker of the brake lamps', () => {
  for (const kind of ['vehicle', 'boat'] as const) {
    const boat = kind === 'boat';
    const life = driveRoad(1, 0, boat ? LifeLine.river : LifeLine.roadMajor);
    const m = driveMover(life, 200, boat ? 2 : 11, 0.42);
    m.kind = kind;
    if (boat) m.vehicle = 'banca';
    let low = Infinity,
      high = 0;
    (life as unknown as { rushRng: () => number }).rushRng = () => 1;
    for (let i = 0; i < 1200; i++) {
      const before = m.v!;
      if (m.x > 2500) Object.assign(m, { d: 200, x: 200 });
      driveStep(life);
      expect((before - m.v!) / pm / 0.1).toBeLessThan(BRAKE.on / 1.5);
      low = Math.min(low, m.v!);
      high = Math.max(high, m.v!);
    }
    expect(high).toBeLessThanOrEqual(m.speed);
    expect((high - low) / m.speed).toBeGreaterThan(0.025);
    expect(low / m.speed).toBeGreaterThan(0.8);
  }
});

function queue(count: number, seed = 0) {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 0, y: 2000 },
      { x: 4000, y: 2000 },
    ],
    LifeLine.roadMajor,
    // Too narrow to overtake on: this is about the queue.
    4,
    77,
  );
  b.signal({ x: 2500, y: 2000 }, 4, 90, 0, false);
  const life = new TileLife(driveTile, b.finish(), 1);
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = life.scenes.sites.length = 0;
  (life as unknown as { rushRng: () => number }).rushRng = () => 1;
  const crafts: CraftType[] = ['car', 'tricycle', 'jeepney', 'car', 'truck'];
  let x = 2500 - 12 * pm;
  for (let i = 0; i < count; i++) {
    const vehicle = crafts[(i + seed) % crafts.length]!;
    x -= (VEHICLES[vehicle].length / 2) * pm;
    const m = driveMover(life, x - 6 * pm, 9, ((i + seed * 13) * 0.618 + 0.1) % 1);
    m.vehicle = vehicle;
    m.v = 0;
    x -= (VEHICLES[vehicle].length / 2 + 3) * pm;
  }
  const at = life.signals.signals[0]!.seed;
  const green = Array.from({ length: 2000 }, (_, i) => i / 10).find(
    (t) => signalState(at, t).a === 'green' && signalState(at, t - 0.1).a !== 'green',
  )!;
  const run = (from: number, to: number, each?: (clock: number) => void) => {
    for (let clock = from; clock < to; clock += 0.1) {
      driveStep(life, 0, { clock });
      each?.(clock);
    }
  };
  return { life, green, run };
}

it('unfolds a queue at a green light one driver after another', () => {
  const { life, green, run } = queue(6);
  run(green - 20, green - 0.05);
  const rest = life.movers.map((m) => m.x);
  const gaps = life.movers.slice(1).map((m, i) => {
    const lead = life.movers[i]!;
    return (lead.x - m.x) / pm - (VEHICLES[lead.vehicle!].length + VEHICLES[m.vehicle!].length) / 2;
  });
  for (const gap of gaps) expect(gap).toBeGreaterThanOrEqual(FOLLOW.minGap - 1e-6);
  expect(Math.max(...gaps) - Math.min(...gaps)).toBeGreaterThan(0.1);
  const left: number[] = [];
  run(green, green + 20, (clock) => {
    life.movers.forEach((m, i) => {
      if (left[i] === undefined && m.x - rest[i]! > 0.3 * pm) left[i] = clock - green;
    });
  });
  expect(left[0]).toBeGreaterThan(greenReaction(life.movers[0]!) - 0.11);
  for (let i = 1; i < 6; i++) {
    expect(left[i]! - left[i - 1]!).toBeGreaterThan(0.3);
    expect(left[i]! - left[i - 1]!).toBeLessThan(3);
  }
});

it('builds acceleration in from a standstill', () => {
  const life = driveRoad(),
    m = driveMover(life);
  m.v = 0;
  const gained: number[] = [];
  for (let i = 0; i < 20; i++) {
    const before = m.v;
    driveStep(life);
    gained.push((m.v - before) / pm / 0.1);
  }
  expect(gained[0]).toBeLessThan(gained[8]! * 0.75);
  expect(Math.max(...gained)).toBeLessThanOrEqual(kinematicsOf('car').accel * 1.08 + 1e-6);
  expect(gained[0]).toBeGreaterThan(kinematicsOf('car').accel * DRIVER.launch.from * 0.7);
});
