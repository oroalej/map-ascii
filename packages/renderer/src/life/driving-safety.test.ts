import { expect, it, vi } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import { LifeWorld, TileLife } from './simulate';
import { activityLevels, FOLLOW } from './config';
import { signalState } from './signals';
import { VEHICLES } from './vehicles';
import { bodiesOverlap } from './occupancy';
import { tileToLngLat } from '../raster/geometry';
import {
  driveMover,
  drivePm,
  driveRoad,
  driveStep,
  driveStreams,
  driveTile,
} from './testing/driving';
import { pedestrianWorld, pedestrianEntry, seedPedestrians } from './testing/pedestrians';
import { createLifeWorkerApi, runLifeFrame, type FrameInput } from './worker-api';
import { completeScenarioState } from './testing/scenarios';
import { continuityMover, continuityTile, left } from './testing/continuity';
import { worldTiles } from './testing/scenarios';
import type { JunctionTable } from './junctions';
import { deliver } from './testing/worker-reply';

type ExistingRandomStreams = Record<'rng' | 'routeRng' | 'walkerRng' | 'runRng', () => number>;
const existingRandomStreams = (life: TileLife) => life as unknown as ExistingRandomStreams;

it('still follows a slower leader during a forced burst', () => {
  const life = driveRoad(),
    follower = driveMover(life, 500),
    leader = driveMover(life, 650, 2);
  follower.rush = 12;
  driveStreams(life).rushRng = () => 1;
  for (let frame = 0; frame < 100; frame++) {
    driveStep(life);
    // The gap is owed for as long as the two share a lane; it may then draw level to pass.
    const beside = Math.abs(life.offsetOf(leader) - life.offsetOf(follower)) > 3;
    if (frame < 40) expect(beside).toBe(false);
    expect(
      beside || (leader.x - follower.x) / drivePm - VEHICLES.car.length >= FOLLOW.minGap - 1e-7,
    ).toBe(true);
    expect(bodiesOverlap(life.groundBodies(leader)[0]!, life.groundBodies(follower)[0]!)).toBe(
      false,
    );
  }
  expect(follower.v).toBeLessThan(follower.speed);
});

it.each([0, 1])('clears a tight junction exit and releases cross traffic with rain %s', (rain) => {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 0, y: 2000 },
      { x: 2000, y: 2000 },
      { x: 4000, y: 2000 },
    ],
    LifeLine.roadMajor,
    14,
  );
  b.line(
    [
      { x: 2000, y: 0 },
      { x: 2000, y: 2000 },
      { x: 2000, y: 4000 },
    ],
    LifeLine.roadMinor,
    6,
  );
  const life = new TileLife(driveTile, b.finish(), 1);
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.scenes.sites.length = 0;
  driveStreams(life).rushRng = () => 1;
  const pm = life.perMeter,
    junction = life.junctionIndex.junctions[0]!,
    length = VEHICLES.car.length,
    follower = driveMover(life, 2000 - 30 * pm),
    leader = driveMover(life, 2000 + junction.radius + (length + 1.6 + length / 2) * pm);
  follower.v = 2 * pm;
  leader.from = 1;
  leader.d = leader.x - 2000;
  leader.v = 0;
  const table = (life as unknown as { localJunctions: JunctionTable }).localJunctions;
  let granted = false;
  for (let frame = 0; frame < 400; frame++) {
    life.step(0.1, undefined, undefined, undefined, {
      rain,
      inspecting: leader,
      clock: frame / 10,
    });
    granted ||= table.granted(follower);
  }
  expect(granted).toBe(true);
  expect((follower.x - 2000 - junction.radius) / pm - length / 2).toBeGreaterThan(0);
  expect([...table.holds(follower)].some((hold) => hold.inside)).toBe(false);

  const cross = driveMover(life, 2000);
  Object.assign(cross, {
    line: 1,
    from: life.geo.starts[1],
    d: 2000 - 30 * pm,
    y: 2000 - 30 * pm,
    hx: 0,
    hy: 1,
    v: 2 * pm,
  });
  let crossGrant = false;
  for (let frame = 400; frame < 600; frame++) {
    life.step(0.1, undefined, undefined, undefined, {
      rain,
      inspecting: leader,
      clock: frame / 10,
    });
    crossGrant ||= table.granted(cross);
  }
  expect(crossGrant).toBe(true);
  expect(cross.y).toBeGreaterThan(2000 + junction.radius);
});

it('cancels a burst on a service approach and does not admit one during dwell', () => {
  const life = driveRoad(),
    m = driveMover(life, 1000);
  m.vehicle = 'jeepney';
  m.rush = 5;
  const site = {
    kind: 'stop' as const,
    x: m.x + 40 * drivePm,
    y: m.y + 8 * drivePm,
    modes: 7,
    covered: true,
    queue: [],
    capacity: 6,
    hx: 1,
    hy: 0,
    road: 0,
    roadWidth: 14,
    direction: 1,
  };
  life.scenes.sites.push(site);
  life.scenes.services.set(m, { site, time: 10, boarded: 0, arriving: true });
  driveStreams(life).rushRng = () => 0;
  driveStep(life);
  expect(m.rush).toBe(0);
  life.scenes.services.set(m, { site, time: 10, boarded: 0, arriving: false });
  driveStep(life);
  expect(m.rush).toBe(0);
  expect(m.v).toBe(0);
});

it('stops a forced speeder at a red signal without admitting another burst', () => {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 0, y: 2000 },
      { x: 2048, y: 2000 },
      { x: 4095, y: 2000 },
    ],
    LifeLine.roadMajor,
    14,
  );
  b.line(
    [
      { x: 2048, y: 0 },
      { x: 2048, y: 2000 },
      { x: 2048, y: 4095 },
    ],
    LifeLine.roadMinor,
    6,
  );
  b.signal({ x: 2048, y: 2000 }, 8, 90, 0, true);
  const geo = b.finish(),
    life = new TileLife(driveTile, geo, 1);
  life.movers.length = life.scenes.sites.length = 0;
  const m = driveMover(life, 2048 - 50 * drivePm);
  m.rush = 12;
  driveStreams(life).rushRng = () => 1;
  const red = Array.from({ length: 100 }, (_, t) => t).find(
    (t) => signalState(life.signals.signals[0]!.seed, t).a === 'red',
  )!;
  for (let frame = 0; frame < 100; frame++) driveStep(life, 0, { clock: red });
  expect(m.x).toBeLessThan(2048);
  expect(m.v).toBe(0);
  expect(m.waiting ?? 0).toBe(0);
  m.rush = 0;
  const rng = vi.fn(() => 0);
  driveStreams(life).rushRng = rng;
  driveStep(life, 0, { clock: red });
  expect(m.rush).toBe(0);
  expect(rng).not.toHaveBeenCalled();
});

it('a forced speeder still brakes for a complete pedestrian footprint', () => {
  const f = pedestrianWorld(3);
  f.car.rush = 10;
  driveStreams(f.life).rushRng = () => 1;
  for (let frame = 0; frame < 50; frame++) {
    f.world.step(0.1, undefined, 18, undefined, undefined, { rain: 0 });
    expect(bodiesOverlap(f.life.groundBodies(f.car)[0]!, f.life.groundBodies(f.human)[0]!)).toBe(
      false,
    );
  }
  expect(f.car.x).toBeLessThan(f.human.x);
  expect(f.car.v).toBeLessThan(f.car.speed);
});

it('keeps forced bursts and rain transitions identical through worker and inline frames', () => {
  const entry = pedestrianEntry(),
    direct = new LifeWorld(),
    remote = new LifeWorld();
  direct.sync([entry]);
  const api = createLifeWorkerApi(undefined, () => remote);
  api.init({ processions: [] });
  api.sync([structuredClone(entry)]);
  for (const world of [direct, remote]) {
    const { life, car } = seedPedestrians(world);
    life.movers.splice(1); // isolate the driven car, keeping production world clearance
    car.x = car.d = 1000;
    car.rush = 10;
    driveStreams(life).rushRng = () => 1;
  }
  const center = tileToLngLat(driveTile, { x: 2000, y: 2000 });
  for (let frame = 0; frame < 30; frame++) {
    const input: FrameInput = {
      gust: {
        camera: { lng: center[0], lat: center[1], zoom: 18 },
        size: { width: 800, height: 600 },
        cssCell: { w: 5, h: 7.5 },
        time: frame / 10,
        wind: { dir: [1, 0], strength: 0 },
      },
      step: {
        dt: 0.1,
        zoom: 18,
        bounds: undefined,
        wind: undefined,
        weather: { rain: frame < 15 ? 0 : 1 },
        cellMeters: 0.9,
      },
      visible: [18, activityLevels(1), center],
    };
    expect(deliver(api.frame(input)).agents).toEqual(runLifeFrame(direct, input).agents);
  }
  expect(completeScenarioState(remote)).toEqual(completeScenarioState(direct));
});

it('does not perturb the existing route and population random streams', () => {
  const a = driveRoad(),
    b = driveRoad();
  driveMover(a);
  driveMover(b);
  const states = [a, b].map(existingRandomStreams);
  const tick = a as unknown as {
    rushTick(m: (typeof a.movers)[number], dt: number, room: boolean): void;
  };
  driveStreams(a).rushRng = vi.fn(() => 0);
  tick.rushTick(a.movers[0]!, 0.1, true);
  for (const key of ['rng', 'routeRng', 'walkerRng', 'runRng'] as const)
    expect(states[0]![key]()).toBe(states[1]![key]());
});

it('keeps the production burst stream independent of every existing random stream', () => {
  const a = driveRoad(),
    b = driveRoad(),
    states = [a, b].map(existingRandomStreams);
  for (let draw = 0; draw < 8; draw++) driveStreams(a).rushRng();
  for (const key of ['rng', 'routeRng', 'walkerRng', 'runRng'] as const)
    expect(states[0]![key]()).toBe(states[1]![key]());
});

it('holds a forced speeder before a denied junction', () => {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 0, y: 2000 },
      { x: 2000, y: 2000 },
      { x: 4000, y: 2000 },
    ],
    LifeLine.roadMajor,
    14,
  );
  b.line(
    [
      { x: 2000, y: 0 },
      { x: 2000, y: 2000 },
      { x: 2000, y: 4000 },
    ],
    LifeLine.roadMinor,
    6,
  );
  const life = new TileLife(driveTile, b.finish(), 1);
  life.movers.length = life.parked.length = life.scenes.sites.length = 0;
  const car = driveMover(life, 2000 - 40 * drivePm);
  car.rush = 10;
  driveStreams(life).rushRng = () => 1;
  const table = (life as unknown as { localJunctions: JunctionTable }).localJunctions;
  const denied = vi.spyOn(table, 'canEnter').mockReturnValue(false);
  try {
    for (let i = 0; i < 80; i++) driveStep(life);
    expect(denied).toHaveBeenCalled();
    expect(car.x).toBeLessThan(2000);
    expect(car.v).toBe(0);
  } finally {
    denied.mockRestore();
  }
});

it('keeps a forced speeder inside a tile while the destination seam is unavailable', () => {
  const entry = continuityTile(left),
    world = new LifeWorld();
  world.sync([entry]);
  const life = worldTiles(world).get(entry.key)!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.pending.length = life.scenes.sites.length = 0;
  const car = continuityMover(life, 4096 - 12 * life.perMeter);
  car.rush = 10;
  car.v = car.speed;
  life.movers.push(car);
  driveStreams(life).rushRng = () => 1;
  for (let i = 0; i < 20; i++) {
    world.step(0.1, undefined, 18, undefined, undefined, { rain: 0 });
    expect(life.pose(car).x).toBeLessThan(4096);
  }
  expect(life.movers).toContain(car);
  expect(car.v).toBeLessThan(car.speed);
});
