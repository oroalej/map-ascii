import { expect, it, vi } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import { LifeWorld, TileLife, type Mover, type Walker, type WorldGroundGuard } from './simulate';
import { expectCruising } from './testing/driving';
import { worldTiles } from './testing/scenarios';
import { tileToLngLat, metersPerUnit } from '../raster/geometry';
import { JunctionTable } from './junctions';
import { packLife } from './draw';
import { themes } from '../theme';
import {
  FOLLOW,
  WALK_RECOVERY,
  ROAD_AVOID,
  PEDESTRIAN,
  RECOVERY,
  TURN_AROUND,
  activityLevels,
} from './config';
import { VEHICLES } from './vehicles';
import { snapshotMover, restoreMover } from './mover-pose';
import { bodiesOverlap, PolygonIndex } from './occupancy';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
/** Exercise checked reactive recovery with the world guard, before proactive lane planning. */
function reactiveRoadRecovery(world: LifeWorld) {
  vi.spyOn(
    world as unknown as { laneTerrain(life: TileLife): undefined },
    'laneTerrain',
  ).mockReturnValue(undefined);
  for (const life of worldTiles(world).values()) life.setLaneTerrain(undefined);
}
function fixture(
  kind: LifeLine,
  width: number,
  besideRoad = false,
  terrain?: (b: LifeBuilder) => void,
  oneway: 0 | 1 | -1 = 0,
  angle = 0,
) {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 1000, y: 2048 },
      { x: 1000 + 220 * pm * Math.cos(angle), y: 2048 + 220 * pm * Math.sin(angle) },
    ],
    kind,
    width,
    0,
    oneway,
  );
  if (besideRoad)
    b.line(
      [
        { x: 1000, y: 2048 - 5.5 * pm },
        { x: 1000 + 220 * pm, y: 2048 - 5.5 * pm },
      ],
      LifeLine.roadMajor,
      8,
    );
  terrain?.(b);
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'stuck', tile, life: b.finish() }]);
  const life = worldTiles(world).get('stuck')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.scenes.sites.length = 0;
  // Isolate clearance/recovery from intentional pauses and ordinary random turns.
  (life as unknown as { walkerRng: () => number }).walkerRng = () => 1;
  return { world, life };
}
const walker = (lateral = 0): Walker => ({
  figure: 'adult',
  shirt: 1,
  canopy: 0,
  umbrella: 1,
  lateral,
  back: 0,
  step: 0,
});
function mover(kind: 'person' | 'vehicle', metres: number, dir: 1 | -1): Mover {
  return {
    kind,
    line: 0,
    from: dir === 1 ? 0 : 1,
    dir,
    d: (dir === 1 ? metres : 220 - metres) * pm,
    x: 1000 + metres * pm,
    y: 2048,
    hx: dir,
    hy: 0,
    speed: (kind === 'person' ? 1.2 : 5) * pm,
    vehicle: kind === 'vehicle' ? 'car' : undefined,
    v: kind === 'vehicle' ? 5 * pm : undefined,
    group: kind === 'person' ? [walker()] : undefined,
    paint: 1,
    lane: 0,
    pause: 0,
    rank: 0,
  };
}

it('retains physical yaw through accepted vehicle retreat and refused retries', () => {
  const { life } = fixture(LifeLine.roadMajor, 8);
  const car = mover('vehicle', 70, 1);
  car.roadYaw = 0.3;
  car.roadShift = 0.5;
  car.roadSteering = -1;
  life.movers.push(car);
  const start = car.x;
  let retreats = 0;
  for (let frame = 0; frame < 12; frame++) {
    life.step(1 / 30, undefined, undefined, undefined, undefined, (next, before, _, reject) => {
      const fits = !!before && next.x < before.x - 1e-8;
      if (!fits) reject?.('terrain');
      if (fits) {
        retreats++;
        expect((before.x - next.x) / pm).toBeLessThanOrEqual(car.speed / pm / 30);
        expect('roadYaw' in next && next.roadYaw).toBe(0.3);
      }
      return fits;
    });
    expect(car.roadYaw).toBe(0.3);
  }
  expect(retreats).toBe(12);
  expect(car.x).toBeLessThan(start);
  const pose = life.pose(car);
  life.step(1 / 30, undefined, undefined, undefined, undefined, () => false);
  expect(life.pose(car)).toEqual(pose);
  expect(car.roadYaw).toBe(0.3);
});

it('clears transient blockage after a mapped dead-end turn without a false recovery', () => {
  const { life } = fixture(LifeLine.roadMajor, 8);
  const car = mover('vehicle', 219.9, 1);
  life.movers.push(car);
  life.step(1 / 30, undefined, undefined, undefined, undefined, () => false);
  const age = car.waiting!;
  expect(age).toBeGreaterThan(0);
  let turned = false;
  let anchor = car.x;
  for (let frame = 0; frame < 32 * 30; frame++) {
    life.step(1 / 30, undefined, undefined, undefined, undefined, () => true);
    if (car.dir === -1 && !turned) {
      turned = true;
      anchor = car.x;
      expect(car.waiting).toBeGreaterThanOrEqual(age);
    }
    if (turned) expect(car.dir).toBe(-1);
    if (turned && (anchor - car.x) / pm > 1) expect(car.waiting).toBe(0);
  }
  expect(turned).toBe(true);
  expect((anchor - car.x) / pm).toBeGreaterThan(100);
  expectCruising(car.v!, 5 * pm);
});

it('walks away from a returned scene before reconciling a refused final facing', () => {
  const { world, life } = fixture(LifeLine.path, 4);
  const p = mover('person', 70, 1),
    blocker = mover('person', 70, 1),
    start = { x: p.x, y: p.y },
    group = p.group,
    member = group![0];
  blocker.y += 1.125 * pm;
  blocker.pause = Infinity;
  p.avoid = 0.4;
  p.hx = 0;
  p.hy = 1;
  p.y -= 0.2 * pm;
  life.scenes.visits.set(p, {
    site: {
      ...start,
      kind: 'vendor',
      modes: 0,
      covered: false,
      queue: [],
      capacity: 4,
      hx: 1,
      hy: 0,
      road: -1,
      roadWidth: 0,
      direction: 1,
    },
    state: 'return',
    path: [{ x: p.x, y: p.y }, start],
    trail: [start],
    next: 1,
    time: 0,
    seat: 0,
    sheltering: false,
    blocked: 0,
  });
  life.movers.push(p, blocker);
  let returned = false;
  for (let frame = 0; frame < 300; frame++) {
    const before = life.pose(p);
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 0);
    const after = life.pose(p);
    expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThan(0.2);
    expect(
      life
        .groundBodies(p)
        .some((a) => life.groundBodies(blocker).some((b) => bodiesOverlap(a, b, 0))),
    ).toBe(false);
    if (!life.scenes.visits.has(p)) returned = true;
    expect(p.group).toBe(group);
    expect(p.group![0]).toBe(member);
  }
  expect(returned).toBe(true);
  expect((p.x - start.x) / pm).toBeGreaterThan(3);
  expect(p.momentFacing).toBeUndefined();
});

it('departs a finished scene through decreasing inherited clearance without spending a second step', () => {
  const angle = Math.atan2(0.287, 0.958);
  const { world, life } = fixture(LifeLine.path, 4, false, undefined, 0, angle);
  const p = mover('person', 70, 1),
    blocker = mover('person', 70, 1),
    group = p.group,
    member = group![0];
  p.hx = Math.cos(angle);
  p.hy = Math.sin(angle);
  p.x = 1000 + 70 * pm * p.hx;
  p.y = 2048 + 70 * pm * p.hy;
  const start = { x: p.x, y: p.y };
  p.momentFacing = { hx: -p.hx, hy: -p.hy };
  p.avoid = 0.5;
  blocker.x = p.x - 0.477 * pm;
  blocker.y = p.y - 0.791 * pm;
  blocker.hx = -0.298;
  blocker.hy = Math.sqrt(1 - blocker.hx ** 2);
  blocker.speed = 0;
  blocker.waiting = 0;
  blocker.pause = Infinity;
  life.scenes.visits.set(p, {
    site: {
      ...start,
      kind: 'vendor',
      modes: 0,
      covered: false,
      queue: [p],
      capacity: 4,
      hx: 1,
      hy: 0,
      road: -1,
      roadWidth: 0,
      direction: 1,
    },
    state: 'return',
    path: [start, start],
    trail: [start],
    next: 2,
    time: 0,
    seat: 0,
    sheltering: false,
    blocked: 20,
    handoffBlocked: true,
  });
  life.movers.push(p, blocker);
  const fixed = structuredClone(blocker);
  const held = structuredClone(p),
    guard = guardFor(world, 2.9);
  life.scenes.step(
    1 / 30,
    [p],
    {},
    undefined,
    undefined,
    (next, before, reserve) => guard(life, next, before, undefined, reserve),
    undefined,
    () => 0,
  );
  expect(life.scenes.visits.has(p)).toBe(true);
  expect(p).toEqual(held);
  let released = false;
  for (let frame = 0; frame < 90; frame++) {
    const returning = life.scenes.visits.has(p);
    const before = life.pose(p);
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
    const after = life.pose(p);
    if (returning)
      expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThanOrEqual(
        p.speed / 30 + 1e-7,
      );
    expect(p.group).toBe(group);
    expect(p.group![0]).toBe(member);
    expect(blocker).toEqual(fixed);
    released ||= !life.scenes.visits.has(p);
  }
  expect(released).toBe(true);
  expect((p.x - start.x) / pm).toBeGreaterThan(0.5);
});

it.each([0, 2.9])('backs away from a blocked group scene return at minimum %s', (minimum) => {
  const angle = Math.atan2(0.8385267812337976, -0.5448603831750726);
  const { world, life } = fixture(LifeLine.path, 4, false, undefined, 0, angle);
  const p = mover('person', 70, 1),
    blocker = mover('person', 70, 1);
  p.hx = Math.cos(angle);
  p.hy = Math.sin(angle);
  p.x = 1000 + p.d * p.hx;
  p.y = 2048 + p.d * p.hy;
  p.group!.push(walker(-1));
  p.avoid = 1.5805003;
  p.momentFacing = { hx: -p.hx, hy: -p.hy };
  blocker.x = p.x + 0.114908 * pm;
  blocker.y = p.y + 0.878862 * pm;
  blocker.hx = p.hx;
  blocker.hy = p.hy;
  blocker.avoid = 0;
  blocker.waiting = 0;
  blocker.group!.push(walker(1), { ...walker(), figure: 'child', back: 1 });
  blocker.pause = Infinity;
  blocker.speed = 0;
  const start = { x: p.x, y: p.y };
  const group = p.group,
    members = [...group!],
    fixed = structuredClone(blocker);
  life.scenes.visits.set(p, {
    site: {
      ...start,
      kind: 'vendor',
      modes: 0,
      covered: false,
      queue: [p],
      capacity: 4,
      hx: 1,
      hy: 0,
      road: -1,
      roadWidth: 0,
      direction: 1,
    },
    state: 'return',
    path: [start, start],
    trail: [start],
    next: 2,
    time: 0,
    seat: 0,
    sheltering: false,
    blocked: 20,
    handoffBlocked: true,
  });
  life.movers.push(p, blocker);
  const held = structuredClone(p),
    guard = guardFor(world, minimum);
  life.scenes.step(
    1 / 30,
    [p],
    {},
    undefined,
    undefined,
    (next, before, reserve) => guard(life, next, before, undefined, reserve),
    undefined,
    () => 0,
  );
  expect(p).toEqual(held);
  expect(life.scenes.visits.has(p)).toBe(true);
  let released = false;
  for (let frame = 0; frame < 240; frame++) {
    const returning = life.scenes.visits.has(p);
    const before = life.pose(p);
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, minimum);
    const after = life.pose(p);
    if (returning)
      expect(
        Math.hypot(after.x - before.x, after.y - before.y),
        `frame ${frame}`,
      ).toBeLessThanOrEqual(p.speed / 30 + 1e-7);
    expect(blocker).toEqual(fixed);
    expect(p.group).toBe(group);
    p.group!.forEach((member, i) => expect(member).toBe(members[i]));
    released ||= !life.scenes.visits.has(p);
  }
  expect(released).toBe(true);
  expect(Math.hypot(life.pose(p).x - start.x, life.pose(p).y - start.y) / pm).toBeGreaterThan(0.5);
  expect(
    life
      .groundBodies(p)
      .some((a) => life.groundBodies(blocker).some((b) => bodiesOverlap(a, b, 0))),
  ).toBe(false);
});

it.each([
  [0, false],
  [1, false],
  [0, true],
  [1, true],
] as const)(
  'tightens a blocked inside-corner curve through checked poses (one-way %s, prior corner %s)',
  (oneway, priorCorner) => {
    const b = new LifeBuilder(),
      corner = 1000 + 60 * pm;
    const obstacle = new PolygonIndex();
    obstacle.add(rectangle(corner / pm - 20, 2048 / pm + 3, corner / pm - 3, 2048 / pm + 20));
    b.line(
      [
        { x: 1000, y: 2048 },
        { x: corner, y: 2048 },
        { x: corner, y: 2048 + 100 * pm },
      ],
      LifeLine.roadMajor,
      6,
      0,
      oneway,
    );
    b.area('blocked', rectangle(corner - 20 * pm, 2048 + 3 * pm, corner - 3 * pm, 2048 + 20 * pm));
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'curve', tile, life: b.finish() }]);
    const life = worldTiles(world).get('curve')!;
    life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
    life.scenes.sites.length = 0;
    const m = mover('vehicle', 45, 1);
    if (priorCorner) {
      m.curveLengthM = 2;
      m.curveCorner = { x: 1000, y: 2048 };
    }
    life.movers.push(m);
    for (let frame = 0; frame < 600; frame++) {
      const before = life.pose(m);
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
      const after = life.pose(m);
      expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThan(0.2);
      expect(m.dir).toBe(1);
      expect(obstacle.hits(life.groundBodies(m))).toBe(false);
    }
    expect(
      m.from,
      JSON.stringify({
        curve: m.curveLengthM,
        shift: m.roadShift,
        d: m.d / pm,
        waiting: m.waiting,
      }),
    ).toBe(1);
    expect(m.y).toBeGreaterThan(2048 + 15 * pm);
  },
);

it('clears a blocked curve capped by a short mapped outgoing segment', () => {
  const b = new LifeBuilder(),
    x = 1000 + 60 * pm;
  b.line(
    [
      { x: 1000, y: 2048 },
      { x, y: 2048 },
      { x, y: 2048 + 10 * pm },
      { x, y: 2048 + 100 * pm },
    ],
    LifeLine.roadMajor,
    6,
  );
  b.area('blocked', rectangle(x - 20 * pm, 2048 + 3 * pm, x - 2.7 * pm, 2048 + 20 * pm));
  const blocked = new PolygonIndex();
  blocked.add(rectangle(x / pm - 20, 2048 / pm + 3, x / pm - 2.7, 2048 / pm + 20));
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'short', tile, life: b.finish() }]);
  const life = worldTiles(world).get('short')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.scenes.sites.length = 0;
  const m = mover('vehicle', 45, 1);
  life.movers.push(m);
  for (let frame = 0; frame < 300; frame++) {
    const before = life.pose(m);
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
    const after = life.pose(m);
    expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThan(0.2);
    expect(blocked.hits(life.groundBodies(m))).toBe(false);
    expect(m.dir).toBe(1);
  }
  expect(m.y).toBeGreaterThan(2048 + 15 * pm);
});

it.each([false, true])(
  'takes the legal shared interior road vertex (disconnected nearby road %s)',
  (disconnected) => {
    const b = new LifeBuilder(),
      x = 1000 + 60 * pm;
    b.line(
      [
        { x: 1000, y: 2048 },
        { x, y: 2048 },
      ],
      LifeLine.roadMinor,
      6,
      101,
      1,
    );
    b.line(
      [
        { x: x + Number(disconnected), y: 2048 - 100 * pm },
        { x: x + Number(disconnected), y: 2048 },
        { x: x + Number(disconnected), y: 2048 + 100 * pm },
      ],
      LifeLine.roadMajor,
      6,
      102,
      1,
    );
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'interior', tile, life: b.finish() }]);
    const life = worldTiles(world).get('interior')!;
    life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
    life.scenes.sites.length = 0;
    const m = mover('vehicle', 40, 1);
    m.speed = 3 * pm;
    m.v = 0;
    life.movers.push(m);
    const table = (world as unknown as { junctions: JunctionTable }).junctions;
    let granted = false;
    for (let frame = 0; frame < 600; frame++) {
      const before = life.pose(m);
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
      const after = life.pose(m);
      expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThan(0.16);
      expect(m.dir).toBe(1);
      granted ||= table.granted(m);
    }
    expect(m.line).toBe(disconnected ? 0 : 1);
    if (!disconnected) {
      expect(granted).toBe(true);
      expect(table.movement(m)).toBeUndefined();
      expect(m.from).toBe(3);
      expect(m.y - 2048).toBeGreaterThan(VEHICLES.car.length * pm);
      expect(m.routing?.turns).toBe(1);
    } else expect(m.x).toBeLessThan(x);
  },
);

it('continues an unblocked bicycle into an interior road without drawing from legacy routing', () => {
  const b = new LifeBuilder(),
    x = 1000 + 60 * pm;
  b.line(
    [
      { x: 1000, y: 2048 },
      { x, y: 2048 },
    ],
    LifeLine.roadMinor,
    6,
  );
  b.line(
    [
      { x, y: 2048 - 100 * pm },
      { x, y: 2048 },
      { x, y: 2048 + 100 * pm },
    ],
    LifeLine.roadMajor,
    6,
  );
  const life = new TileLife(tile, b.finish(), 17);
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.scenes.sites.length = 0;
  const m = mover('vehicle', 40, 1);
  m.vehicle = 'bicycle';
  m.speed = m.v = 3 * pm;
  const routeRng = vi.fn(() => 0);
  (life as unknown as { routeRng: () => number }).routeRng = routeRng;
  life.movers.push(m);
  for (let frame = 0; frame < 300 && m.line === 0; frame++) life.step(1 / 30);
  expect(m.line).toBe(1);
  expect(m.from).toBe(3);
  expect(routeRng).not.toHaveBeenCalled();
});

for (const minimum of [2.9, 1.45])
  it(`lets head-on walkers each travel 20 metres within 30 seconds at minimum ${minimum}`, () => {
    const { world, life } = fixture(LifeLine.path, 3, true);
    const a = mover('person', 70, 1),
      b = mover('person', 80, -1);
    life.movers.push(a, b);
    for (let frame = 0; frame < 900; frame++)
      world.step(
        1 / 30,
        undefined,
        minimum === 2.9 ? 17 : 18,
        undefined,
        undefined,
        undefined,
        minimum,
      );
    expect(a.walked ?? 0).toBeGreaterThanOrEqual(20);
    expect(b.walked ?? 0).toBeGreaterThanOrEqual(20);
  });

it.each([true, false])(
  'counts only traffic beyond an interior entry as outgoing leaders (behind %s)',
  (behind) => {
    const b = new LifeBuilder(),
      x = 1000 + 60 * pm;
    b.line(
      [
        { x: 1000, y: 2048 },
        { x, y: 2048 },
      ],
      LifeLine.roadMinor,
      6,
      101,
      1,
    );
    b.line(
      [
        { x, y: 2048 - 100 * pm },
        { x, y: 2048 },
        { x, y: 2048 + 100 * pm },
      ],
      LifeLine.roadMajor,
      6,
      102,
      1,
    );
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'interior-leader', tile, life: b.finish() }]);
    const life = worldTiles(world).get('interior-leader')!;
    life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
    life.scenes.sites.length = 0;
    const entrant = mover('vehicle', 40, 1),
      leader = mover('vehicle', 0, 1);
    entrant.speed = 3 * pm;
    entrant.v = 0;
    Object.assign(leader, {
      line: 1,
      from: behind ? 2 : 3,
      d: (behind ? 30 : 10) * pm,
      x,
      y: 2048 + (behind ? -70 : 10) * pm,
      hx: 0,
      hy: 1,
      speed: 0,
      v: 0,
    });
    life.movers.push(entrant, leader);
    leader.x = life.geo.coords[leader.from * 2]!;
    leader.y = life.geo.coords[leader.from * 2 + 1]! + leader.d;
    const stopped = structuredClone(leader);
    for (let frame = 0; frame < 600; frame++)
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
    expect([leader.x, leader.y, leader.dir, leader.d]).toEqual([
      stopped.x,
      stopped.y,
      stopped.dir,
      stopped.d,
    ]);
    if (behind) {
      expect(entrant.line).toBe(1);
      expect(entrant.y - 2048).toBeGreaterThan(VEHICLES.car.length * pm);
    } else {
      expect(entrant.line).toBe(0);
      expect(entrant.x).toBeLessThan(x);
      expect((world as unknown as { junctions: JunctionTable }).junctions.granted(entrant)).toBe(
        false,
      );
    }
  },
);

it.each([false, true])(
  'checks a blocked walker reversal and rolls all group slots back (social facing %s)',
  (social) => {
    const { life } = fixture(LifeLine.path, 3);
    const m = mover('person', 70, 1);
    m.group = [walker(-0.3), { ...walker(0.3), back: 1.2 }];
    m.waiting = 4;
    if (social) m.momentFacing = { hx: 0, hy: 1 };
    life.movers.push(m);
    const before = { ...m };
    const slots = m.group.map((w) => ({ ...w }));
    let reversed = false;
    life.step(1 / 30, undefined, undefined, undefined, { rain: 0 }, (owner, previous) => {
      if (owner.hx === -1) {
        reversed = true;
        const shift = (owner.x - before.x) / pm;
        expect(shift).toBeLessThanOrEqual(1e-8);
        expect(shift).toBeGreaterThanOrEqual(-0.5 - 1e-8);
        expect(owner.y).toBeCloseTo(before.y);
        const now = life.groundBodies(owner).map((b) => [b.x, b.y]);
        const then = life.groundBodies(previous!).map((b) => [b.x, b.y]);
        now.forEach((point, index) => {
          expect(point[0]).toBeCloseTo(then[index]![0]! + shift);
          expect(point[1]).toBeCloseTo(then[index]![1]!);
        });
      }
      return false;
    });
    expect(reversed).toBe(true);
    // Only the wait, and the pace they set off with, have changed.
    expect(m).toEqual({ ...before, v: expect.any(Number) as number, waiting: 4 + 1 / 30 });
    expect(m.group).toEqual(slots);
    expect(m.group).toBe(before.group);
  },
);

it('leaves a social facing pose without moving rear members into a wall', () => {
  const { world, life } = fixture(LifeLine.path, 2, false, (b) =>
    b.area(
      'blocked',
      rectangle(1000 + 68.5 * pm, 2048 - 0.5 * pm, 1000 + 69 * pm, 2048 + 0.5 * pm),
    ),
  );
  const m = mover('person', 70, 1);
  m.group = [walker(), { ...walker(0.3), back: 1.2, figure: 'child' }];
  m.momentFacing = { hx: 0, hy: 1 };
  const group = m.group,
    before = life.groundBodies(m).map((b) => ({ x: b.x, y: b.y }));
  life.movers.push(m);
  for (let frame = 0; frame < 10; frame++)
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
  expect((m.x - 1000) / pm).toBeGreaterThan(70.3);
  expect(m.group).toBe(group);
  expect(m.momentFacing).toBeUndefined();
  const after = life.groundBodies(m),
    travel = (m.x - 1000) / pm - 70;
  after.forEach((b, i) => {
    expect(b.x - before[i]!.x).toBeCloseTo(travel);
    // The company moves as one: only by its leader's way across the path.
    expect(b.y - before[i]!.y).toBeCloseTo(m.avoid ?? 0);
  });
});

it('backs a blocked curbside group away before attempting a physical rotation', () => {
  const { world, life } = fixture(LifeLine.path, 2, false, (b) => {
    b.line(
      [
        { x: 1000, y: 2048 - 0.53 * pm },
        { x: 1000 + 220 * pm, y: 2048 - 0.53 * pm },
      ],
      LifeLine.roadMajor,
      0.02,
    );
    b.area('blocked', rectangle(1000 + 70.6 * pm, 2048 - 2 * pm, 1000 + 72 * pm, 2048 + 2 * pm));
    b.area('blocked', rectangle(1000 + 65 * pm, 2048 + 0.53 * pm, 1000 + 80 * pm, 2048 + 5 * pm));
  });
  const m = mover('person', 70, 1);
  m.group = [walker(), { ...walker(0.1), figure: 'child', back: 1 }];
  life.movers.push(m);
  const bodies = life.groundBodies(m).map((b) => ({ x: b.x, y: b.y }));
  const group = m.group;
  for (let frame = 0; frame < 8 * 30; frame++) {
    const before = life.groundBodies(m);
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
    const after = life.groundBodies(m);
    after.forEach((body, i) =>
      expect(Math.hypot(body.x - before[i]!.x, body.y - before[i]!.y)).toBeLessThan(0.06),
    );
  }
  expect(m.dir).toBe(-1);
  expect(m.group).toBe(group);
  const after = life.groundBodies(m);
  after.forEach((body, i) => expect(bodies[i]!.x - body.x).toBeGreaterThan(2));
});

it.each([false, true])(
  'checks an ordinary group turn coherently and preserves rear slots (accept %s)',
  (accept) => {
    const { life } = fixture(LifeLine.path, 2);
    const m = mover('person', 70, 1);
    m.group = [walker(-0.3), { ...walker(0.3), back: 1.2 }];
    m.avoid = 0.2;
    life.movers.push(m);
    const before = snapshotMover(m),
      group = m.group;
    let calls = 0;
    (life as unknown as { walkerRng: () => number }).walkerRng = () => (calls++ === 1 ? 0 : 1);
    let checkedTurn = false;
    life.step(1 / 30, undefined, undefined, undefined, { rain: 0 }, (owner, previous) => {
      if (!checkedTurn) {
        checkedTurn = true;
        expect(owner.hx).toBe(-1);
        expect(life.groundBodies(owner).map((b) => [b.x, b.y])).toEqual(
          life.groundBodies(previous!).map((b) => [b.x, b.y]),
        );
      }
      return accept;
    });
    expect(checkedTurn).toBe(true);
    expect(m.group).toBe(group);
    expect(m.dir).toBe(accept ? -1 : 1);
    if (!accept) expect(m.group).toEqual(before.group);
  },
);

it('retains physical member centres while applying the raster clearance preference', () => {
  const { life } = fixture(LifeLine.path, 3);
  const m = mover('person', 70, 1);
  m.group = [walker(-0.3), { ...walker(0.3), figure: 'child' }];
  const physical = life.groundBodies(m),
    inflated = life.groundBodies(m, 7);
  expect(physical.map((b) => [b.length, b.width])).toEqual([
    [0.9, 1],
    [0.5, 0.5],
  ]);
  expect(inflated.map((b) => [b.length, b.width])).toEqual([
    [7, 7],
    [7, 7],
  ]);
  expect(inflated.map((b) => [b.x, b.y])).toEqual(physical.map((b) => [b.x, b.y]));
});

it('uses a visiting walker identity when checking its rollback snapshot', () => {
  const { world, life } = fixture(LifeLine.path, 3);
  const m = mover('person', 70, 1);
  m.avoid = 1;
  const start = { x: m.x, y: m.y };
  const target = { x: m.x + 5 * pm, y: m.y };
  life.scenes.visits.set(m, {
    site: {
      ...target,
      kind: 'vendor',
      modes: 0,
      covered: false,
      queue: [],
      capacity: 4,
      hx: 1,
      hy: 0,
      road: -1,
      roadWidth: 0,
      direction: 1,
    },
    state: 'return',
    path: [start, target],
    trail: [target],
    next: 1,
    time: 0,
    seat: 0,
    sheltering: false,
    blocked: 0,
  });
  life.movers.push(m);
  const snapshot = { ...m };
  expect(life.groundBodies(snapshot, 2.9, [], m)).toEqual(life.groundBodies(m, 2.9));
  expect(life.groundBodies(snapshot, 2.9)[0]!.y).not.toBe(life.groundBodies(m, 2.9)[0]!.y);
  world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
  expect(m.x).toBeGreaterThan(start.x);
  expect(m.y).toBe(start.y);
  expect(life.scenes.visits.get(m)?.blocked).toBe(0);
});

it('releases a short-path yield after the complete priority footprint passes the original anchor', () => {
  const { world, life } = fixture(LifeLine.path, 3);
  const priority = mover('person', 70, 1),
    yielding = mover('person', 71.06, -1);
  priority.waiting = 5;
  yielding.waiting = 4;
  life.movers.push(priority, yielding);
  const guard = guardFor(world, 2.9);
  priority.x += 0.02 * pm;
  guard.contact(life, priority);
  priority.x -= 0.02 * pm;
  yielding.x -= 0.02 * pm;
  guard.contact(life, yielding);
  yielding.x += 0.02 * pm;
  expect(guard.yielding(yielding)).toBe(priority);
  priority.x += 1.5 * pm;
  // Its rear still occupies the original anchor: return must keep waiting.
  expect(guard.yielding(yielding)).toBe(priority);
  priority.x += 0.8 * pm;
  // This actual clearance fits a short path, unlike twice the bounding radii.
  expect(guard.yielding(yielding)).toBeUndefined();
});

it.each([3, 12])('rejects a holding spot on a later bend beyond %s metres', (distance) => {
  const { world, life } = fixture(LifeLine.path, 3);
  const priority = mover('person', 70, 1),
    yielding = mover('person', 71.06, -1);
  const start = { x: priority.x, y: priority.y },
    end = { x: start.x + pm, y: start.y - distance * pm };
  life.scenes.visits.set(priority, {
    site: {
      ...end,
      kind: 'vendor',
      modes: 0,
      covered: false,
      queue: [],
      capacity: 4,
      hx: 1,
      hy: 0,
      road: -1,
      roadWidth: 0,
      direction: 1,
    },
    state: 'return',
    path: [start, { x: end.x, y: start.y }, end],
    trail: [end],
    next: 1,
    time: 0,
    seat: 0,
    sheltering: false,
    blocked: 5,
  });
  yielding.waiting = 4;
  life.movers.push(priority, yielding);
  const guard = guardFor(world, 2.9);
  guard.contact(life, priority, { ...priority, x: priority.x + 0.02 * pm });
  guard.contact(life, yielding, { ...yielding, x: yielding.x - 0.02 * pm });
  expect(guard.yielding(yielding)).toBe(priority);
  yielding.x = end.x;
  yielding.y = start.y - (distance - 1.4) * pm;
  expect(guard.holding(life, yielding)).toBe(false);
  yielding.x = start.x - 0.5 * pm;
  expect(guard.holding(life, yielding)).toBe(true);
});

it('takes a checked diagonal holding corridor when both axis approaches meet walls', () => {
  const x = 1000 + 70 * pm,
    y = 2048;
  const rectangle = (b: LifeBuilder, x0: number, y0: number, x1: number, y1: number) =>
    b.area('blocked', [
      [
        { x: x + x0 * pm, y: y + y0 * pm },
        { x: x + x1 * pm, y: y + y0 * pm },
        { x: x + x1 * pm, y: y + y1 * pm },
        { x: x + x0 * pm, y: y + y1 * pm },
        { x: x + x0 * pm, y: y + y0 * pm },
      ],
    ]);
  const { world, life } = fixture(LifeLine.path, 3, false, (b) => {
    rectangle(b, -1.3, -1, -0.5, -0.5);
    rectangle(b, 0, 1, 1, 3);
    rectangle(b, -0.4, -3, 1, -1);
  });
  const yielding = mover('person', 70, 1),
    priority = mover('person', 71.06, -1);
  yielding.waiting = 4;
  priority.waiting = 5;
  life.movers.push(priority, yielding);
  const guard = guardFor(world, 2.9);
  guard.contact(life, priority, { ...priority, x: priority.x - 0.02 * pm });
  guard.contact(life, yielding, { ...yielding, x: yielding.x + 0.02 * pm });
  expect(guard.yielding(yielding)).toBe(priority);
  const start = { x: yielding.x, y: yielding.y };
  for (let frame = 0; frame < 150; frame++) {
    const before = snapshotMover(yielding);
    life.scenes.yieldStep(
      yielding,
      1 / 30,
      Object.assign(
        (next: Mover, old: Mover, reserve = true) =>
          guard(life, next, old, undefined, reserve, yielding),
        {
          yielding: (m: Mover) => guard.yielding(m),
          holding: (m: Mover) => guard.holding(life, m),
          holdingCorridor: (m: Mover, before: Mover) => guard.holdingCorridor(life, m, before),
          cancelYield: (m: Mover) => guard.cancelYield(m),
        },
      ),
    );
    expect(Math.hypot(yielding.x - before.x, yielding.y - before.y)).toBeLessThanOrEqual(
      yielding.speed / 30 + 1e-8,
    );
    expect(guard(life, yielding, yielding, undefined, false)).toBe(true);
    expect(
      life
        .groundBodies(yielding)
        .some((a) => life.groundBodies(priority).some((b) => bodiesOverlap(a, b, 0))),
    ).toBe(false);
  }
  expect(yielding.x).toBeLessThan(start.x - pm);
  expect(yielding.y).toBeGreaterThan(start.y + pm);
});

it('clears a committed turning jeepney past a curbside group with retained physical facing', () => {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 466, y: 378 },
      { x: 500, y: 263 },
      { x: 518, y: 208 },
    ],
    LifeLine.roadMid,
    8,
    101,
    1,
  );
  b.line(
    [
      { x: 518, y: 208 },
      { x: 181, y: 40 },
    ],
    LifeLine.roadMid,
    8,
    102,
    1,
  );
  b.line(
    [
      { x: 518, y: 208 },
      { x: 713, y: 273 },
    ],
    LifeLine.roadMid,
    8,
    103,
    0,
  );
  b.line(
    [
      // Leave enough mapped pavement beyond both curbs for the entire group
      // to clear main's crossing admission zone, including its rear child.
      { x: 566.1178, y: 282.4596 },
      { x: 433.8822, y: 243.5404 },
    ],
    LifeLine.path,
    3,
  );
  b.area('crossing', [
    // Cover both road shoulders at this oblique bend and leave enough width
    // for the actual formation. A shorter stripe strands its rear child on
    // forbidden carriageway, so main's whole-crossing gate can never clear.
    [
      [6, 2.5],
      [6, -2.5],
      [-6, -2.5],
      [-6, 2.5],
    ].map(([along, side]) => ({
      x: 500 + (0.95931394 * along! - 0.28234156 * side!) * pm,
      y: 263 + (0.28234156 * along! + 0.95931394 * side!) * pm,
    })),
  ]);
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'curb', tile, life: b.finish() }]);
  const life = worldTiles(world).get('curb')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.scenes.sites.length = 0;
  (life as unknown as { walkerRng: () => number }).walkerRng = () => 1;
  const car = mover('vehicle', 0, 1),
    person = mover('person', 0, 1);
  Object.assign(car, {
    line: 0,
    from: 0,
    d: 92.919449,
    x: 492.344563,
    y: 288.893389,
    hx: 0.28352044,
    hy: -0.95896619,
    vehicle: 'jeepney',
    lane: 0.244205,
    speed: 5.7 * pm,
    v: 0,
    roadShift: -4.8,
    curveLengthM: 2,
    curveCorner: { x: 500, y: 263 },
    routing: { seed: 3544413152, turns: 1 },
    waiting: 5,
  });
  Object.assign(person, {
    line: 3,
    from: 7,
    dir: 1,
    d: 49.060868 + Math.hypot(33.0589, 9.7298),
    x: 485.994124,
    y: 258.877845,
    hx: -0.95931394,
    hy: -0.28234156,
    momentFacing: { hx: 0.95931394, hy: 0.28234156 },
    avoid: 0.985248,
    waiting: 4,
    group: [walker(), { ...walker(1), figure: 'child' }, { ...walker(), back: 1, figure: 'child' }],
  });
  // This regression starts with an admitted vehicle. Obtain its grant at the
  // actual upstream gate before restoring the committed curve pose.
  const table = (world as unknown as { junctions: JunctionTable }).junctions;
  const committed = snapshotMover(car);
  life.movers.push(car);
  car.d = Math.max(0, car.d - 12 * pm);
  (
    life as unknown as { advance: (m: Mover, distance: number, junctions: boolean) => number }
  ).advance(car, 0, false);
  life.prepareTraffic(() => true);
  table.begin(new Set([life]));
  life.requestJunctions(table, () => true, 0);
  table.resolve(0);
  expect(table.granted(car)).toBe(true);
  restoreMover(car, committed);
  life.movers.push(person);
  const group = person.group,
    start = life.pose(car);
  const access = (
    life as unknown as {
      roadTerrain: {
        access: { allows: (bodies: ReturnType<typeof life.groundBodies>) => boolean };
      };
    }
  ).roadTerrain.access;
  expect(access.allows(life.groundBodies(person))).toBe(true);
  // Main's courtesy controller can spend its full hold before the original
  // 25-second physical-progress window starts.
  for (let frame = 0; frame < (25 + PEDESTRIAN.holdMax) * 30; frame++) {
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
    expect(access.allows(life.groundBodies(person))).toBe(true);
    expect(
      life
        .groundBodies(car)
        .some((a) => life.groundBodies(person).some((b) => bodiesOverlap(a, b, 0))),
    ).toBe(false);
  }
  expect(Math.hypot(life.pose(car).x - start.x, life.pose(car).y - start.y) / pm).toBeGreaterThan(
    VEHICLES.jeepney.length,
  );
  expect(person.group).toBe(group);
  expect(person.walked).toBeGreaterThan(0.5);
});

it.each([
  [-8, false],
  [-8, true],
  [-6, false],
  [-6, true],
] as const)(
  'steers away from a curb obstruction with an inherited saturated lane shift (%s m, reactive %s)',
  (shift, reactive) => {
    const { world, life } = fixture(
      LifeLine.roadMajor,
      6,
      false,
      (b) =>
        b.area(
          'blocked',
          rectangle(1000 + 75 * pm, 2048 - 5 * pm, 1000 + 80 * pm, 2048 - 1.5 * pm),
        ),
      1,
    );
    const m = mover('vehicle', 70, 1);
    // -8 m can be retained after a wide one-way road enters this narrow piece.
    if (reactive) reactiveRoadRecovery(world);
    // Both stored values have exactly the same valid physical starting lane.
    m.lane = 1;
    m.roadShift = shift;
    const blocked = new PolygonIndex();
    blocked.add(rectangle(1000 / pm + 75, 2048 / pm - 5, 1000 / pm + 80, 2048 / pm - 1.5));
    life.movers.push(m);
    expect(blocked.hits(life.groundBodies(m))).toBe(false);
    expect(life.offsetOf(m)).toBeCloseTo(-(3 - VEHICLES.car.width / 2 + ROAD_AVOID.shoulder));
    // It reverses clear of the obstruction before it can steer past, then restores its lane.
    for (let frame = 0; frame < 900; frame++) {
      const before = life.pose(m);
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
      const after = life.pose(m);
      expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThanOrEqual(
        5 / 30 + 1e-8,
      );
      expect(Math.abs(after.y - before.y) / pm).toBeLessThanOrEqual(0.6 / 30 + 1e-8);
      expect(blocked.hits(life.groundBodies(m))).toBe(false);
      expect(m.dir).toBe(1);
      expect(m.v).toBeGreaterThanOrEqual(0);
      expect(Math.abs(life.offsetOf(m))).toBeLessThanOrEqual(
        3 - VEHICLES.car.width / 2 + ROAD_AVOID.shoulder + 1e-8,
      );
    }
    expect((m.x - 1000) / pm).toBeGreaterThan(85);
  },
);

it('retains both tangent offsets while a saturated shift is still on an active curve', () => {
  const b = new LifeBuilder(),
    corner = 1000 + 100 * pm;
  b.line(
    [
      { x: 1000, y: 2048 },
      { x: corner, y: 2048 },
    ],
    LifeLine.roadMajor,
    14,
    1,
    1,
  );
  b.line(
    [
      { x: corner, y: 2048 },
      { x: corner, y: 2048 + 100 * pm },
    ],
    LifeLine.roadMajor,
    6,
    2,
    1,
  );
  const life = new TileLife(tile, b.finish(), 1);
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.scenes.sites.length = 0;
  const m = mover('vehicle', 0, 1);
  Object.assign(m, {
    line: 1,
    from: 2,
    d: 3 * pm,
    x: corner,
    y: 2048 + 3 * pm,
    hx: 0,
    hy: 1,
    lane: 1,
    came: 1,
    roadShift: -8,
  });
  life.movers.push(m);
  const before = life.pose(m);
  let trials = 0;
  life.step(0.05, undefined, undefined, undefined, undefined, () => {
    trials++;
    const after = life.pose(m);
    expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThanOrEqual(
      5 * 0.05 + 1e-8,
    );
    return false;
  });
  expect(trials).toBeGreaterThan(0);
  expect(m.roadShift).toBe(-8);
  expect(life.pose(m)).toEqual(before);
});

it('uses only the ordinary guard on accepted lane-restoration steps', () => {
  const { life } = fixture(LifeLine.roadMajor, 8),
    m = mover('vehicle', 70, 1);
  m.roadShift = 0.5;
  life.movers.push(m);
  let probes = 0,
    accepted = 0;
  const guard = (_owner: unknown, _before: unknown, reserve = true) => {
    if (reserve) accepted++;
    else probes++;
    return true;
  };
  for (let i = 0; i < 10; i++) life.step(1 / 30, undefined, undefined, undefined, undefined, guard);
  expect(probes).toBe(0);
  expect(accepted).toBe(10);
  expect(m.roadShift).toBeLessThan(0.5);
});

it.each([false, true])(
  'retains a safe steering direction after crossing the original offset sign (reactive %s)',
  (reactive) => {
    const { world, life } = fixture(LifeLine.roadMajor, 8, false, (b) =>
      b.area('blocked', rectangle(1000 + 75 * pm, 2048 - 5 * pm, 1000 + 80 * pm, 2048 + 1.5 * pm)),
    );
    const m = mover('vehicle', 70, 1);
    if (reactive) reactiveRoadRecovery(world);
    m.roadShift = -0.4;
    const blocked = new PolygonIndex();
    blocked.add(rectangle(1000 / pm + 75, 2048 / pm - 5, 1000 / pm + 80, 2048 / pm + 1.5));
    life.movers.push(m);
    // Measure the accepted detour before main restores the original seeded lane.
    let farthestShift = -Infinity;
    for (let frame = 0; frame < 900; frame++) {
      const before = life.pose(m);
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
      const after = life.pose(m);
      expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThanOrEqual(
        5 / 30 + 1e-8,
      );
      expect(blocked.hits(life.groundBodies(m))).toBe(false);
      expect(m.dir).toBe(1);
      expect(life.offsetOf(m)).toBeGreaterThanOrEqual(0.975);
      farthestShift = Math.max(farthestShift, m.roadShift ?? 0);
    }
    expect((m.x - 1000) / pm).toBeGreaterThan(85);
    if (reactive) expect(farthestShift).toBeGreaterThan(0.4);
  },
);

it.each([
  [false, 2],
  [true, 2],
  [false, 1.2],
  [true, 1.2],
] as const)(
  'lets opposed returning visitors pass without jumping (rear members %s, path width %s)',
  (rear, width) => {
    const { world, life } = fixture(LifeLine.path, width, true);
    const people = [mover('person', 70, 1), mover('person', 95, -1)];
    for (const [i, m] of people.entries()) {
      if (rear) m.group = [walker(), { ...walker(0.35), back: 1.2, figure: 'child' }];
      const start = { x: m.x, y: m.y };
      m.x = 1000 + (i === 0 ? 85 : 80) * pm;
      life.scenes.visits.set(m, {
        site: {
          ...start,
          kind: 'vendor',
          modes: 0,
          covered: false,
          queue: [],
          capacity: 4,
          hx: 1,
          hy: 0,
          road: -1,
          roadWidth: 0,
          direction: 1,
        },
        state: 'return',
        path: [{ x: m.x, y: m.y }, start],
        trail: [start],
        next: 1,
        time: 0,
        seat: 0,
        sheltering: false,
        blocked: 0,
      });
    }
    life.movers.push(...people);
    const groups = people.map((m) => m.group);
    const trails = people.map((m) => life.scenes.visits.get(m)!.trail);
    const anchors = structuredClone(trails);
    const returned = new Set<Mover>();
    for (let frame = 0; frame < 900; frame++) {
      const before = people.map((m) => ({ x: m.x, y: m.y }));
      const visiting = people.map((m) => life.scenes.visits.has(m));
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
      const physical = people.map((m) => life.groundBodies(m));
      expect(physical[0]!.some((a) => physical[1]!.some((b) => bodiesOverlap(a, b, 0)))).toBe(
        false,
      );
      for (const [i, m] of people.entries()) {
        if (visiting[i])
          expect(Math.hypot(m.x - before[i]!.x, m.y - before[i]!.y) / pm).toBeLessThan(0.2);
        if (!life.scenes.visits.has(m)) returned.add(m);
      }
      if (returned.size === 2) break;
    }
    expect(returned.size).toBe(2);
    expect(people.every((m) => (m.walked ?? 0) > 10)).toBe(true);
    expect(trails).toEqual(anchors);
    people.forEach((m, i) => expect(m.group).toBe(groups[i]));
  },
);

it('keeps a servicing vehicle snapshot at its previous curb blend', () => {
  const { life } = fixture(LifeLine.roadMajor, 8);
  const car = mover('vehicle', 70, 1);
  life.scenes.services.set(car, {
    site: {
      x: car.x,
      y: car.y,
      kind: 'stop',
      modes: 7,
      covered: false,
      queue: [],
      capacity: 4,
      hx: 1,
      hy: 0,
      road: 0,
      roadWidth: 8,
      direction: 1,
    },
    time: 10,
    boarded: 0,
    arriving: true,
  });
  const before = { ...car },
    body = life.groundBodies(car).map((b) => ({ ...b }));
  car.x += 10 * pm;
  car.d += 10 * pm;
  expect(life.groundBodies(before, 0, [], car)).toEqual(body);
  expect(life.groundBodies(before)[0]!.y).not.toBe(body[0]!.y);
});

it('rejects a predicted seam reservation with an inherited future collision', () => {
  const { world, life } = fixture(LifeLine.roadMajor, 8);
  const follower = mover('vehicle', 50, 1),
    leader = mover('vehicle', 74, 1);
  life.movers.push(follower, leader);
  const guard = (
    world as unknown as { groundGuard(minimum: number): WorldGroundGuard }
  ).groundGuard(2.9);
  const future = { ...follower, x: 1000 + 70 * pm, d: 70 * pm };
  const preview = { ...future, x: future.x - 0.1 * pm, d: future.d - 0.1 * pm };
  const before = structuredClone(life.movers);
  expect(guard(life, preview, future, undefined, false, follower)).toBe(true);
  expect(guard.clearSeam(life, preview, follower)).toBe(false);
  expect(guard(life, preview, follower, undefined, false, follower)).toBe(false);
  expect(life.movers).toEqual(before);
});

it.each([30, 60])(
  'backs away before reversing beside a physical wall with bounded steps at %s Hz',
  (rate) => {
    const { world, life } = fixture(LifeLine.path, 3, false, (b) => {
      // A millimetre nearer than the slowest pace's half step at 60 Hz.
      b.area(
        'blocked',
        rectangle(1000 + 70.459 * pm, 2048 - 5 * pm, 1000 + 73 * pm, 2048 + 5 * pm),
      );
    });
    const m = mover('person', 70, 1);
    m.waiting = 4;
    (
      life as unknown as {
        blockedProgress: WeakMap<Mover, { x: number; y: number; hx: number; hy: number }>;
      }
    ).blockedProgress.set(m, { x: m.x, y: m.y, hx: m.hx, hy: m.hy });
    life.movers.push(m);
    const before = life.groundBodies(m);
    world.step(1 / rate, undefined, 17, undefined, undefined, undefined, 2.9);
    expect(m.hx).toBe(-1);
    expect((m.x - 1000) / pm).toBeLessThan(70);
    expect(m.waiting).toBeGreaterThanOrEqual(WALK_RECOVERY.blockedTurnSeconds);
    const after = life.groundBodies(m);
    for (let i = 0; i < before.length; i++)
      expect(
        Math.hypot(after[i]!.x - before[i]!.x, after[i]!.y - before[i]!.y),
      ).toBeLessThanOrEqual(m.speed / pm / rate + 1e-8);
    // Once clear of the wall they turn where they stand, and then walk off.
    for (let frame = 0; frame < (5 + TURN_AROUND.seconds) * rate; frame++)
      world.step(1 / rate, undefined, 17, undefined, undefined, undefined, 2.9);
    expect(m.waiting).toBe(0);
    expect((m.x - 1000) / pm).toBeLessThan(65);
  },
);

it.each([0, WALK_RECOVERY.blockedTurnSeconds - 0.1])(
  'retains blockage until checked progress after an ordinary reversal at waiting %s',
  (waiting) => {
    const { life } = fixture(LifeLine.path, 4),
      p = mover('person', 70, 1);
    p.speed = pm;
    p.waiting = waiting;
    life.movers.push(p);
    life.step(1 / 30, undefined, undefined, undefined, undefined, () => false);
    const age = p.waiting;
    let calls = 0;
    (life as unknown as { walkerRng: () => number }).walkerRng = () => (++calls === 2 ? 0 : 1);
    life.step(1 / 30, undefined, undefined, undefined, undefined, () => true);
    expect(p.dir).toBe(-1);
    expect(p.waiting).toBeGreaterThan(age);
    for (let i = 0; i < 200; i++) {
      life.step(1 / 30, undefined, undefined, undefined, undefined, () => true);
      expect(p.dir).toBe(-1);
    }
    expect(p.waiting).toBe(0);
    expect((p.x - 1000) / pm).toBeLessThan(69.5);
  },
);

it('lets a car clear a zoom-hidden crossing walker within 15 seconds at minimum 7', () => {
  const { world, life } = fixture(LifeLine.roadMajor, 8);
  const car = mover('vehicle', 50, 1),
    person = mover('person', 65, 1);
  const pose = life.pose(car);
  person.y = pose.y;
  life.movers.push(car, person);
  for (let frame = 0; frame < 450; frame++)
    world.step(1 / 30, undefined, 16, undefined, undefined, undefined, 7);
  expect(car.x / pm).toBeGreaterThan((1000 + 75 * pm) / pm);
});

it.each([
  [false, 2.6],
  [true, 2.6],
  [true, 1.5],
] as const)(
  'steers within the road past a curb obstruction without reversing (one-way %s, wall %s m)',
  (oneway, wall) => {
    const { world, life } = fixture(
      LifeLine.roadMajor,
      8,
      false,
      (b) =>
        b.area(
          'blocked',
          rectangle(1000 + 75 * pm, 2048 + wall * pm, 1000 + 80 * pm, 2048 + 5 * pm),
        ),
      oneway ? 1 : 0,
    );
    const m = mover('vehicle', 70, 1);
    life.movers.push(m);
    let closestLane = Infinity;
    for (let frame = 0; frame < 240; frame++) {
      const before = life.pose(m);
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
      const after = life.pose(m);
      expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThanOrEqual(
        5 / 30 + 1e-8,
      );
      expect(m.dir).toBe(1);
      closestLane = Math.min(closestLane, life.offsetOf(m));
    }
    expect((m.x - 1000) / pm).toBeGreaterThan(85);
    if (oneway) expect(closestLane).toBeLessThan(wall - 0.9);
    else expect(life.offsetOf(m)).toBeGreaterThanOrEqual(0.975);
  },
);

it('lets both head-on cars accept forward travel after recovery within 35 seconds', () => {
  const { world, life } = fixture(LifeLine.roadMajor, 3.2);
  const cars = [mover('vehicle', 70, 1), mover('vehicle', 82, -1)];
  life.movers.push(...cars);
  const resumed = new Set<Mover>();
  for (let frame = 0; frame < 35 * 30; frame++) {
    const before = cars.map((m) => ({ ...m }));
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
    if (frame > 30 * 30)
      for (const [i, m] of cars.entries())
        if (Math.hypot(m.x - before[i]!.x, m.y - before[i]!.y) > 0.001 * pm && (m.v ?? 0) > 0)
          resumed.add(m);
  }
  expect(resumed.size).toBe(2);
});

it.each([false, true])(
  'backs away from an oblique curb obstruction before steering, keeping its route and facing (reactive %s)',
  (reactive) => {
    const { world, life } = fixture(
      LifeLine.roadMajor,
      8,
      false,
      (b) =>
        b.area('blocked', [
          [
            { x: 1000 + 75 * pm, y: 2048 },
            { x: 1000 + 76 * pm, y: 2048 + 5 * pm },
            { x: 1000 + 80 * pm, y: 2048 + 5 * pm },
            { x: 1000 + 80 * pm, y: 2048 },
            { x: 1000 + 75 * pm, y: 2048 },
          ],
        ]),
      1,
    );
    const m = mover('vehicle', 70, 1);
    m.lane = 0.75;
    if (reactive) reactiveRoadRecovery(world);
    life.movers.push(m);
    let backward = false;
    let closestShift = Infinity;
    // Backing off and steering out adds a manoeuvre while keeping the same physical pace.
    for (let frame = 0; frame < 40 * 30; frame++) {
      const before = life.pose(m),
        x = m.x;
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
      const after = life.pose(m);
      backward ||= m.x < x - 1e-8;
      closestShift = Math.min(closestShift, m.roadShift ?? 0);
      expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThanOrEqual(
        5 / 30 + 1e-8,
      );
      expect(m.dir).toBe(1);
      expect(m.line).toBe(0);
      expect(m.hx).toBe(1);
      expect(m.v).toBeGreaterThanOrEqual(0);
    }
    if (reactive) {
      expect(backward).toBe(true);
      expect(closestShift).toBeLessThan(-1.5);
    }
    expect((m.x - 1000) / pm).toBeGreaterThan(85);
  },
);

it('clears mixed-width head-on traffic on an oblique road without physical overlap', () => {
  const b = new LifeBuilder();
  const hx = 0.6,
    hy = 0.8;
  b.line(
    [
      { x: 1000, y: 1500 },
      { x: 1000 + hx * 220 * pm, y: 1500 + hy * 220 * pm },
    ],
    LifeLine.roadMajor,
    3.2,
  );
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'oblique', tile, life: b.finish() }]);
  const life = worldTiles(world).get('oblique')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.scenes.sites.length = 0;
  const cars = [mover('vehicle', 70, 1), mover('vehicle', 85, -1)];
  cars[0]!.vehicle = 'jeepney';
  cars[1]!.vehicle = 'motorcycle';
  for (const [i, m] of cars.entries()) {
    const progress = i ? 85 : 70;
    Object.assign(m, {
      x: 1000 + hx * progress * pm,
      y: 1500 + hy * progress * pm,
      hx: hx * m.dir,
      hy: hy * m.dir,
    });
  }
  life.movers.push(...cars);
  const resumed = [0, 0];
  for (let frame = 0; frame < 35 * 30; frame++) {
    const before = cars.map((m) => ({ ...m }));
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
    expect(bodiesOverlap(life.groundBodies(cars[0]!)[0]!, life.groundBodies(cars[1]!)[0]!, 0)).toBe(
      false,
    );
    if (frame > 30 * 30)
      for (const [i, m] of cars.entries()) {
        if ((m.v ?? 0) > 0) resumed[i]! += Math.hypot(m.x - before[i]!.x, m.y - before[i]!.y) / pm;
      }
  }
  expect(Math.min(...resumed)).toBeGreaterThan(1);
});

it('keeps a following vehicle in its queue when traffic requests no movement', () => {
  const { world, life } = fixture(LifeLine.roadMajor, 8);
  const leader = mover('vehicle', 80, 1),
    follower = mover('vehicle', 80 - 4.4 - FOLLOW.minGap, 1);
  leader.speed = leader.v = follower.v = 0;
  life.movers.push(leader, follower);
  const start = follower.x;
  for (let frame = 0; frame < 35 * 30; frame++)
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
  expect(follower.dir).toBe(1);
  expect(follower.x).toBeCloseTo(start);
  expect(follower.waiting).toBe(0);
});

it('requires accepted travel before rearming a vehicle recovery', () => {
  const { life } = fixture(LifeLine.roadMajor, 8);
  const m = mover('vehicle', 70, 1);
  life.movers.push(m);
  const table = new JunctionTable();
  expect(life.recoverVehicle(m, () => true, table, new Set(), undefined, 1 / 30)).toBe(true);
  const recovered = snapshotMover(m);
  expect(life.recoverVehicle(m, () => true, table, new Set(), undefined, 1 / 30)).toBe(false);
  expect(m).toEqual(recovered);
  for (let frame = 0; frame < 150; frame++)
    life.step(1 / 30, undefined, undefined, undefined, { rain: 0 }, () => true);
  expect(Math.abs(m.x - recovered.x) / pm).toBeGreaterThan(4.4);
  expect(life.recoverVehicle(m, () => true, table, new Set(), undefined, 1 / 30)).toBe(true);
});

it.each(['activity', 'near', 'inspection', 'removed'] as const)(
  'suspends an ineligible recovery leader without holding traffic (%s)',
  (reason) => {
    const { life } = fixture(LifeLine.roadMajor, 8);
    const leader = mover('vehicle', 70, 1),
      start = leader.x;
    life.movers.push(leader);
    const guard: Parameters<typeof life.recoverVehicle>[1] = (next) =>
      !('dir' in next) || next.dir !== -1 || next.x <= start - 0.5 * pm + 1e-8;
    expect(life.recoverVehicle(leader, guard, new JunctionTable(), new Set(), undefined, 0.1)).toBe(
      false,
    );
    const state = life as unknown as {
      recoveryLeaders: Map<number, Mover>;
      recoveryApproaches: WeakMap<Mover, unknown>;
    };
    const approach = state.recoveryApproaches.get(leader);
    expect(state.recoveryLeaders.get(leader.line)).toBe(leader);
    const oncoming = mover('vehicle', 75, -1);
    life.movers.push(oncoming);
    leader.rank = reason === 'activity' ? 0.9 : 0;
    if (reason === 'removed') life.movers.splice(0, 1);
    const initial = oncoming.x,
      leaderPose = snapshotMover(leader);
    const near = reason === 'near' ? (x: number) => x > start + pm : undefined;
    const env = {
      rain: 0,
      levels: { ...activityLevels(1), vehicle: 0.5 },
      inspecting: reason === 'inspection' ? leader : undefined,
    };
    life.step(0.1, undefined, undefined, near, env, () => true);
    expect(oncoming.x).toBeLessThan(initial);
    expect(state.recoveryLeaders.get(leader.line)).not.toBe(leader);
    // Traffic may lazily initialize a routing seed even for an inspected actor.
    expect(leader).toMatchObject(leaderPose);
    expect(state.recoveryApproaches.get(leader)).toBe(approach);
    if (reason !== 'removed') {
      leader.rank = 0;
      life.step(0.1, undefined, undefined, undefined, undefined, guard);
      expect(state.recoveryLeaders.get(leader.line)).toBe(leader);
    }
  },
);

it.each(['inspection', 'activity', 'near'] as const)(
  'freezes active yielding time while its walker is ineligible (%s)',
  (reason) => {
    const { life } = fixture(LifeLine.path, 4);
    const m = mover('person', 70, 1),
      priority = mover('vehicle', 75, -1);
    life.movers.push(m);
    let active = true;
    const cancel = vi.fn(() => {
      active = false;
    });
    const guard = Object.assign(() => true, {
      yielding: () => (active ? priority : undefined),
      holding: () => true,
      cancelYield: cancel,
    });
    for (let frame = 0; frame < 10; frame++)
      life.step(0.1, undefined, undefined, undefined, undefined, guard);
    const frozen = snapshotMover(m);
    for (let frame = 0; frame < (RECOVERY.yieldSeconds + 1) * 10; frame++)
      life.step(
        0.1,
        undefined,
        undefined,
        reason === 'near' ? () => false : undefined,
        {
          rain: 0,
          inspecting: reason === 'inspection' ? m : undefined,
          levels: { ...activityLevels(1), person: reason === 'activity' ? 0 : 1 },
        },
        guard,
      );
    expect(m).toEqual(frozen);
    expect(cancel).not.toHaveBeenCalled();
    for (let frame = 0; frame < (RECOVERY.yieldSeconds - 1) * 10; frame++)
      life.step(0.1, undefined, undefined, undefined, undefined, guard);
    expect(cancel).toHaveBeenCalledTimes(1);
  },
);

it('keeps vehicle-only recovery fields absent on ordinary walking steps', () => {
  const { life } = fixture(LifeLine.path, 4);
  const m = mover('person', 70, 1);
  life.movers.push(m);
  expect(Object.hasOwn(m, 'roadSteering')).toBe(false);
  life.step(0.1, undefined, undefined, undefined, undefined, () => true);
  expect(m.x).toBeGreaterThan(1000 + 70 * pm);
  expect(Object.hasOwn(m, 'roadSteering')).toBe(false);
});

it('executes a selected recovery retreat in bounded steps before reversing', () => {
  const { life } = fixture(LifeLine.roadMajor, 8);
  const m = mover('vehicle', 70, 1),
    start = m.x;
  m.waiting = 30;
  life.movers.push(m);
  let rotations = 0;
  const guard: Parameters<typeof life.recoverVehicle>[1] = (next) => {
    if ('kind' in next && next.kind === 'vehicle' && next.dir === -1) {
      rotations++;
      return next.x <= start - 0.5 * pm + 1e-8;
    }
    return true;
  };
  let reversed = false;
  for (let frame = 0; frame < 30 && !reversed; frame++) {
    const before = m.x;
    reversed = life.recoverVehicle(m, guard, new JunctionTable(), new Set(), undefined, 1 / 30);
    if (!reversed) expect(Math.abs(m.x - before) / pm).toBeLessThanOrEqual(0.6 / 30 + 1e-8);
    if (frame < 20) expect(m.dir).toBe(1);
  }
  expect(rotations).toBeGreaterThan(0);
  expect(reversed).toBe(true);
  expect(m.waiting).toBe(30);
  expect((start - m.x) / pm).toBeCloseTo(0.5);
});

it('ignores a stale shortened curve at a later accepted left turn', () => {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 1000, y: 2048 },
      { x: 1000 + 30 * pm, y: 2048 },
      { x: 1000 + 40 * pm, y: 2048 },
      { x: 1000 + 40 * pm, y: 2048 - 10 * pm },
      { x: 1000 + 40 * pm, y: 2048 - 40 * pm },
    ],
    LifeLine.roadMajor,
    6,
  );
  const life = new TileLife(tile, b.finish(), 1);
  life.movers.length = 0;
  life.scenes.sites.length = 0;
  const m = { ...mover('vehicle', 35, 1), from: 1, d: 5 * pm, v: pm };
  const ordinary = life.pose(m);
  m.curveLengthM = 2;
  m.curveCorner = { x: 1000, y: 2048 };
  expect(life.pose(m)).toEqual(ordinary);
  life.movers.push(m);
  life.step(1 / 30, undefined, undefined, undefined, undefined, () => true);
  expect(m.curveLengthM).toBeUndefined();
  expect(m.curveCorner).toBeUndefined();
  expect(m.d).toBeGreaterThan(5 * pm);
});

it('retains a shortened fillet through both sides of an endpoint turn', () => {
  const b = new LifeBuilder();
  const x = 1000 + 100 * pm;
  b.line(
    [
      { x: 1000, y: 2048 },
      { x, y: 2048 },
    ],
    LifeLine.roadMajor,
    8,
  );
  b.line(
    [
      { x, y: 2048 },
      { x, y: 2048 + 100 * pm },
    ],
    LifeLine.roadMajor,
    8,
  );
  const life = new TileLife(tile, b.finish(), 1);
  life.movers.length = 0;
  life.scenes.sites.length = 0;
  const corner = { x: life.geo.coords[2]!, y: life.geo.coords[3]! };
  const m = {
    ...mover('vehicle', 96, 1),
    d: corner.x - 1000 - 4 * pm,
    x: corner.x - 4 * pm,
    speed: 3 * pm,
    v: 3 * pm,
    curveLengthM: 4,
    curveCorner: corner,
  };
  life.movers.push(m);
  let crossed = false;
  for (let frame = 0; frame < 240; frame++) {
    const before = life.pose(m);
    life.step(1 / 30, undefined, undefined, undefined, undefined, () => true);
    const after = life.pose(m);
    expect(Math.hypot(after.x - before.x, after.y - before.y) / pm).toBeLessThanOrEqual(
      3.6 / 30 + 1e-5,
    );
    if (m.line === 1 && !crossed) {
      crossed = true;
      expect(m.curveLengthM).toBe(4);
      expect(m.curveCorner).toEqual(corner);
    }
  }
  expect(crossed).toBe(true);
  expect(m.curveLengthM).toBeUndefined();
  expect(m.curveCorner).toBeUndefined();
});

it('expires a selected retreat invalidated by a stationary follower and releases its line', () => {
  const { world, life } = fixture(LifeLine.roadMajor, 8);
  const m = mover('vehicle', 70, 1);
  m.waiting = 30;
  life.movers.push(m);
  const start = m.x;
  life.recoverVehicle(
    m,
    (next) => !('dir' in next) || next.dir !== -1 || next.x <= start - 2 * pm + 1e-8,
    new JunctionTable(),
    new Set(),
    undefined,
    1 / 30,
  );
  const follower = mover('vehicle', 70 - VEHICLES.car.length - FOLLOW.minGap, 1);
  follower.speed = follower.v = 0;
  life.movers.push(follower);
  type RecoveryState = {
    recoveryApproaches: WeakMap<Mover, unknown>;
    recoveryLeaders: Map<number, Mover>;
  };
  const state = life as unknown as RecoveryState;
  expect(state.recoveryApproaches.has(m)).toBe(true);
  // The existing bumper gap permits part of the retreat before it is rejected.
  for (let i = 0; i < 450; i++) world.step(1 / 30, undefined, 17);
  expect(state.recoveryApproaches.has(m)).toBe(false);
  expect(state.recoveryLeaders.get(m.line)).not.toBe(m);
  expect(m.x).toBeGreaterThan(start);
});

it.each([false, true])(
  'retreats far enough to clear the complete rotation beside a narrowing building edge (reactive %s)',
  (reactive) => {
    const b = new LifeBuilder();
    b.line(
      [
        { x: 2230, y: 2356 },
        { x: 2398, y: 2099 },
        { x: 2550, y: 1854 },
      ],
      LifeLine.roadMinor,
      5,
    );
    b.area('blocked', [
      [
        { x: 2147, y: 2232 },
        { x: 2257, y: 2291 },
        { x: 2221, y: 2358 },
        { x: 2111, y: 2298 },
        { x: 2147, y: 2232 },
      ],
    ]);
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'narrow', tile, life: b.finish() }]);
    if (reactive) reactiveRoadRecovery(world);
    const life = worldTiles(world).get('narrow')!;
    life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
    life.scenes.sites.length = 0;
    const length = Math.hypot(168, 257),
      m = mover('vehicle', 0, -1);
    Object.assign(m, {
      line: 0,
      from: 1,
      d: length - 0.002,
      x: 2230 + (168 / length) * 0.002,
      y: 2356 - (257 / length) * 0.002,
      hx: -168 / length,
      hy: 257 / length,
      speed: 4 * pm,
      v: 0,
      vehicle: 'motorcycle',
      lane: 0.37211,
      roadShift: -0.78,
      waiting: 30,
      routing: { seed: 1415479920, turns: 0 },
    });
    life.movers.push(m);
    const start = life.pose(m);
    const blocked = new PolygonIndex();
    blocked.add(
      b.finish().areas![0]!.rings.map((r) => r.map((p) => ({ x: p.x / pm, y: p.y / pm }))),
    );
    let reversed = false;
    for (let frame = 0; frame < 18 * 30; frame++) {
      const previous = { x: m.x, y: m.y };
      world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
      expect(blocked.hits(life.groundBodies(m))).toBe(false);
      // Translation stays speed-bounded; the direction change itself is a full
      // swept rotation into the opposite lane, as in the other recovery controls.
      expect(Math.hypot(m.x - previous.x, m.y - previous.y) / pm).toBeLessThanOrEqual(
        4 / 30 + 1e-8,
      );
      reversed ||= m.dir === 1;
    }
    if (reactive) expect(reversed).toBe(true);
    expect(Math.hypot(life.pose(m).x - start.x, life.pose(m).y - start.y) / pm).toBeGreaterThan(10);
    expect(m.routing?.seed).toBe(1415479920);
    if (reactive) expect(m.routing?.turns).toBe(0);
  },
);

it('rejects recovery departure corridors that would enter an unreserved junction', () => {
  const b = new LifeBuilder(),
    x = 1000 + 60 * pm;
  b.line(
    [
      { x: 1000, y: 2048 },
      { x, y: 2048 },
      { x: 1000 + 220 * pm, y: 2048 },
    ],
    LifeLine.roadMajor,
    8,
    1,
  );
  b.line(
    [
      { x, y: 2048 - 30 * pm },
      { x, y: 2048 },
    ],
    LifeLine.roadMinor,
    6,
    2,
  );
  const life = new TileLife(tile, b.finish(), 1),
    m = mover('vehicle', 70, 1);
  m.from = 1;
  m.d = 10 * pm;
  m.waiting = 30;
  life.movers.length = 0;
  life.movers.push(m);
  const before = snapshotMover(m),
    lines = new Set<number>();
  expect(life.junctionIndex.junctions).toHaveLength(1);
  expect(life.recoverVehicle(m, () => true, new JunctionTable(), lines, undefined, 1 / 30)).toBe(
    false,
  );
  expect(m).toEqual(before);
  expect(lines.size).toBe(0);
});

it('rolls back rejected vehicle recoveries, retains routing identity, and admits one per line', () => {
  const { life } = fixture(LifeLine.roadMajor, 8);
  const m = mover('vehicle', 70, 1);
  m.routing = { seed: 12, turns: 3, indicating: true };
  m.next = 2;
  const before = { ...m };
  const table = new JunctionTable(),
    lines = new Set<number>();
  expect(life.recoverVehicle(m, () => false, table, lines, undefined, 1 / 30)).toBe(false);
  expect(m).toEqual(before);
  expect(m.routing).toBe(before.routing);
  expect(lines.size).toBe(0);
  expect(
    life.recoverVehicle(m, () => true, table, lines, undefined, RECOVERY.contactRetrySeconds),
  ).toBe(true);
  expect(m.hx).toBe(-1);
  expect(m.routing).toEqual({ seed: 12, turns: 3 });
  expect(Object.hasOwn(m, 'next')).toBe(false);
  expect(m.waiting).toBe(0);
  expect(m.v).toBe(0);
  expect(
    life.recoverVehicle(mover('vehicle', 90, 1), () => true, table, lines, undefined, 1 / 30),
  ).toBe(false);
  life.geo.oneway![0] = 1;
  expect(
    life.recoverVehicle(mover('vehicle', 90, 1), () => true, table, new Set(), undefined, 1 / 30),
  ).toBe(false);
});

it('spaces failed vehicle candidate searches without delaying a selected retreat', () => {
  const { life } = fixture(LifeLine.roadMajor, 8),
    m = mover('vehicle', 70, 1);
  const guard = vi.fn(() => false),
    table = new JunctionTable();
  expect(life.recoverVehicle(m, guard, table, new Set(), undefined, 0.1)).toBe(false);
  const calls = guard.mock.calls.length;
  expect(calls).toBeGreaterThan(0);
  for (let frame = 0; frame < 4; frame++) {
    expect(life.recoverVehicle(m, guard, table, new Set(), undefined, 0.1)).toBe(false);
    expect(guard).toHaveBeenCalledTimes(calls);
  }
  life.recoverVehicle(m, guard, table, new Set(), undefined, 0.1);
  expect(guard).toHaveBeenCalledTimes(calls * 2);
});

it('spaces failed walker rotations in eligible simulation time', () => {
  const { life } = fixture(LifeLine.path, 4),
    m = mover('person', 70, 1);
  m.waiting = WALK_RECOVERY.blockedTurnSeconds;
  life.movers.push(m);
  const turn = vi.spyOn(life as unknown as { turnBack(m: Mover): void }, 'turnBack');
  life.step(0.1, undefined, undefined, undefined, undefined, () => false);
  const calls = turn.mock.calls.length;
  expect(calls).toBeGreaterThan(0);
  for (let frame = 0; frame < 4; frame++)
    life.step(0.1, undefined, undefined, undefined, undefined, () => false);
  expect(turn).toHaveBeenCalledTimes(calls);
  life.step(0.1, undefined, undefined, undefined, undefined, () => false);
  expect(turn).toHaveBeenCalledTimes(calls * 2);
});

it('rejects a recovered lane pose outside the source even when its route cursor is inside', () => {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 0.05 * pm, y: 1000 },
      { x: 0.05 * pm, y: 1000 + 220 * pm },
    ],
    LifeLine.roadMajor,
    8,
  );
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([{ key: 'edge', tile, life: b.finish() }]);
  const life = worldTiles(world).get('edge')!;
  const m = { ...mover('vehicle', 70, -1), x: 0.05 * pm, y: 1000 + 70 * pm, hx: 0, hy: -1 };
  const before = { ...m };
  expect(life.pose(m).x).toBeGreaterThan(0);
  expect(
    life.recoverVehicle(m, () => true, new JunctionTable(), new Set(), undefined, 1 / 30),
  ).toBe(false);
  expect(m).toEqual(before);
});

it('keeps admitted ordinary packing priority stable when camera distance reverses', () => {
  const { world, life } = fixture(LifeLine.roadMajor, 8);
  const a = mover('vehicle', 70, 1),
    b = mover('vehicle', 71, 1),
    far = mover('vehicle', 150, 1);
  a.paint = 1;
  b.paint = 2;
  far.paint = 3;
  life.movers.push(a, b, far);
  const grid = {
    cols: 10,
    rows: 10,
    cellWidth: 10,
    cellHeight: 18,
    toCell: () => [5.5, 5.5] as [number, number],
  };
  const out: Uint8Array[] = [];
  for (const center of [tileToLngLat(tile, a), tileToLngLat(tile, b)]) {
    const agents = world.visible(18, 1, center, undefined, undefined, undefined, 2);
    expect(agents.map((agent) => agent.paint)).toEqual([1, 2]);
    const bytes = new Uint8Array(400);
    packLife(bytes, grid, agents, themes.dark, () => 1);
    out.push(bytes);
  }
  expect(out[0]).toEqual(out[1]);
});

it('keeps a two-person group moving after switching from minimum 1.45 to 2.9', () => {
  const { world, life } = fixture(LifeLine.path, 3, true);
  const m = mover('person', 70, 1);
  m.group = [walker(-0.3), walker(0.3)];
  life.movers.push(m);
  for (let frame = 0; frame < 30; frame++)
    world.step(1 / 30, undefined, 18, undefined, undefined, undefined, 1.45);
  const before = tileToLngLat(tile, life.pose(m));
  for (let frame = 0; frame < 150; frame++)
    world.step(1 / 30, undefined, 17, undefined, undefined, undefined, 2.9);
  const after = tileToLngLat(tile, life.pose(m));
  expect(after).not.toEqual(before);
  expect(m.walked).toBeGreaterThan(1.2);
});

it.each([0, 2.9])('retries a blocked reversed walker departure at minimum %s', (minimum) => {
  const { world, life } = fixture(LifeLine.path, 1);
  const walking = mover('person', 70, 1),
    gap = (VEHICLES.car.length / 2 + 0.65) * pm,
    front = { x: walking.x + gap, y: walking.y, hx: 1, hy: 0, vehicle: 'car' as const, paint: 0 },
    rear = { ...front, x: walking.x - gap };
  life.movers.push(walking);
  life.parked.push(front, rear);
  const group = walking.group,
    member = group![0];
  for (let frame = 0; frame < 450 && walking.dir === 1; frame++)
    world.step(1 / 30, undefined, 18, undefined, undefined, undefined, minimum);
  expect(walking.dir).toBe(-1);
  const at = walking.x;
  life.parked.splice(life.parked.indexOf(front), 1);
  for (let frame = 0; frame < 900; frame++) {
    const before = life.pose(walking);
    world.step(1 / 30, undefined, 18, undefined, undefined, undefined, minimum);
    const after = life.pose(walking);
    expect(Math.hypot(after.x - before.x, after.y - before.y)).toBeLessThanOrEqual(
      walking.speed / 30 + 1e-8,
    );
  }
  expect(walking.x - at).toBeGreaterThan(pm);
  expect(life.movers).toContain(walking);
  expect(life.parked).toContain(rear);
  expect(walking.group).toBe(group);
  expect(walking.group![0]).toBe(member);
});

const guardFor = (world: LifeWorld, minimum: number) =>
  (
    world as unknown as {
      groundGuard: (minimum: number) => WorldGroundGuard;
    }
  ).groundGuard(minimum);
const rectangle = (x0: number, y0: number, x1: number, y1: number) => [
  [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
    { x: x0, y: y0 },
  ],
];

it('keeps inflated vehicle clearance from crossing a physical vehicle-only curb', () => {
  const { world, life } = fixture(LifeLine.roadMinor, 8, false, (b) =>
    b.area('vehicle-blocked', rectangle(1000 + 70 * pm, 2048, 1000 + 70.5 * pm, 2048 + 4 * pm)),
  );
  reactiveRoadRecovery(world);
  const before = mover('vehicle', 66, 1),
    after = { ...before, x: before.x + 7 * pm, d: before.d + 7 * pm };
  expect(guardFor(world, 3)(life, after, before)).toBe(false);
});

it.each([false, true])(
  'lets an inflated body escape nearby terrain without crossing physical terrain (water %s)',
  (water) => {
    const { world, life } = fixture(LifeLine.path, 3, false, (b) => {
      b.area(
        'blocked',
        rectangle(1000 + 65 * pm, 2048 - 5 * pm, 1000 + 69 * pm, 2048 + 5 * pm),
        water,
      );
      b.area(
        'blocked',
        rectangle(1000 + 72 * pm, 2048 - 10 * pm, 1000 + 73 * pm, 2048 + 10 * pm),
        water,
      );
    });
    const before = mover('person', 70, 1);
    const next = { ...before, x: before.x + pm, d: before.d + pm };
    expect(guardFor(world, 2.9)(life, next, before)).toBe(true);
    expect(guardFor(world, 2.9)(life, { ...next, x: before.x + 5 * pm }, before)).toBe(false);
    // Initial admission still requires a legal inflated footprint.
    expect(guardFor(world, 2.9)(life, next)).toBe(false);
    const inside = { ...before, x: 1000 + 68 * pm };
    expect(guardFor(world, 2.9)(life, next, inside)).toBe(false);
  },
);

it('checks intermediate occupancy even during terrain inflation escape', () => {
  const { world, life } = fixture(LifeLine.path, 3, false, (b) =>
    b.area('blocked', rectangle(1000 + 65 * pm, 2048 - 5 * pm, 1000 + 69 * pm, 2048 + 5 * pm)),
  );
  const before = mover('person', 70, 1);
  life.movers.push(before);
  life.parked.push({ x: before.x + 10 * pm, y: before.y, hx: 1, hy: 0, vehicle: 'car', paint: 0 });
  const guard = guardFor(world, 2.9);
  const previous = { ...before };
  before.x += 20 * pm;
  expect(guard(life, before, previous)).toBe(false);
  life.parked.length = 0;
  expect(guardFor(world, 2.9)(life, before, previous)).toBe(true);
});

it('admits a physically safe turn with a new inflation-only terrain conflict', () => {
  const { world, life } = fixture(LifeLine.path, 2, false, (b) =>
    // The square raster footprint fits before rotation, but its diagonal meets
    // this wall during the turn. Every physical intermediate pose stays clear.
    b.area('blocked', rectangle(1000 + 65 * pm, 2048 + 1.55 * pm, 1000 + 75 * pm, 2048 + 3 * pm)),
  );
  const before = mover('person', 70, 1),
    next = { ...before, hx: -1, dir: -1 as const };
  expect(guardFor(world, 2.9)(life, before)).toBe(true);
  expect(guardFor(world, 2.9)(life, next, before)).toBe(true);
  expect(guardFor(world, 2.9)(life, { ...next, y: 2048 + 1.5 * pm }, before)).toBe(false);
});

it.each([false, true])(
  'checks physical intermediate collisions during an inflated turn (parked %s)',
  (parked) => {
    const { world, life } = fixture(LifeLine.path, 2);
    const m = mover('person', 70, 1);
    life.movers.push(m);
    if (parked)
      life.parked.push({ x: m.x, y: m.y + 1.3 * pm, hx: 1, hy: 0, vehicle: 'car', paint: 0 });
    else {
      const child = mover('person', 70, 1);
      child.y += 1.3 * pm;
      child.group = [{ ...walker(), figure: 'child' }];
      life.movers.push(child);
    }
    const before = snapshotMover(m);
    m.hx = -1;
    expect(guardFor(world, 2.9)(life, m, before)).toBe(!parked);
  },
);
