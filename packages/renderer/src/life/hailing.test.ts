import { TRANSIT_BITS } from '@atlas/shared';
import { describe, expect, it, vi } from 'vitest';
import { HAILING, kinematicsOf } from './config';
import { complete } from './cooperate';
import { LifeBuilder, LifeLine } from './geometry';
import { isFull, Landings, type Hailing } from './hailing';
import { LocalScenes, type Visit } from './interactions';
import { nextSpeed } from './motion';
import type { Mover, Walker } from './simulate';
import { makeTown, townPm } from './testing/town';
import { VEHICLES } from './vehicles';

const walker: Walker = {
  figure: 'adult',
  shirt: 0,
  umbrella: 1,
  canopy: 0,
  lateral: 0,
  back: 0,
  step: 0,
};
/** A rank whose driver has, or hasn't, a seat left. */
const rankOf = (full: boolean) =>
  Array.from({ length: 100 }, (_, i) => i / 100).find(
    (rank) => isFull({ rank } as Mover) === full,
  )!;

const person = (x = 40): Mover => ({
  kind: 'person',
  line: 0,
  from: 0,
  dir: 1,
  d: x,
  speed: 1.4,
  paint: 0,
  lane: 0,
  pause: 0,
  rank: 0,
  group: [{ ...walker }],
  x,
  y: 30,
  hx: 1,
  hy: 0,
});
const vehicle = (x = 5, craft: Mover['vehicle'] = 'jeepney', rank = rankOf(false)): Mover => ({
  ...person(x),
  kind: 'vehicle',
  vehicle: craft,
  group: undefined,
  line: 1,
  from: 2,
  speed: 6,
  v: 6,
  rank,
  y: 24,
});

/** One metre to the unit: a sidewalk 3 m off the edge of a 6 m road, and no mapped stop. */
function street(extra?: (b: LifeBuilder) => void) {
  const b = new LifeBuilder();
  const line = (y: number) => [
    { x: 0, y },
    { x: 400, y },
  ];
  b.line(line(30), LifeLine.path);
  b.line(line(24), LifeLine.roadMinor, 6);
  extra?.(b);
  const geo = b.finish(),
    scene = new LocalScenes(geo, 1, 8, [], undefined, undefined, true);
  scene.curbside = () => true;
  // The street is all there is to drive along.
  scene.roadsAhead = (m) => [{ code: 2, along: m.x, at: 0, route: [] }];
  complete(scene.prepare(geo, []));
  // Every wait, ride and stop is as short as they come.
  Object.assign((scene as unknown as { hailing: Hailing }).hailing, { rng: () => 0 });
  return scene;
}
/** Drives the vehicles as the tile would: to a stop, and on when the scene lets them. */
function drive(
  scene: LocalScenes,
  movers: readonly Mover[],
  seconds: number,
  each: () => boolean | void = () => {},
  near?: (x: number, y: number) => boolean,
) {
  const dt = 0.1;
  for (let t = 0; t < seconds; t += dt) {
    scene.step(dt, movers, { rain: 0 }, near);
    for (const m of movers) {
      if (m.kind !== 'vehicle') continue;
      const kinematics = kinematicsOf(m.vehicle);
      const limit = { target: m.speed, cap: Infinity };
      scene.limit(m, dt, kinematics.brake, limit);
      m.v = scene.held(m) ? 0 : nextSpeed(m.v!, limit.target, limit.cap, kinematics, 1, dt);
      m.d = m.x += m.v * dt;
    }
    if (each()) return;
  }
}
/** Someone at the curb for a ride that is still on its way. */
function waiting(scene: LocalScenes, p = person(100), v = vehicle()) {
  drive(scene, [p, v], 12, () => scene.visits.get(p)?.state === 'wait');
  expect(scene.visits.get(p)?.state).toBe('wait');
  expect(v.x).toBeLessThan(p.x - 25);
  return { p, v };
}
/** Someone at the curb whose ride has gone another way. */
function stranded(scene: LocalScenes, p?: Mover) {
  const called = waiting(scene, p);
  scene.release(called.v);
  return called.p;
}
const curbs = (scene: LocalScenes) => scene.sites.filter((site) => site.kind === 'curb');

describe('waving down a ride', () => {
  it('puts an arm out only while a ride comes along, whether or not it has a seat', () => {
    const scene = street();
    const p = stranded(scene),
      v = vehicle(0, 'jeepney', rankOf(true));
    drive(scene, [p], HAILING.wave.seconds);
    expect(scene.waving(p)).toBe(false);
    const waved: number[] = [];
    drive(scene, [p, v], 40, () => {
      if (scene.waving(p)) waved.push(Math.hypot(p.x - v.x, 3.75) - 3.75);
      return v.x > p.x + 40;
    });
    expect(waved.length).toBeGreaterThan(10);
    expect(Math.max(...waved)).toBeLessThanOrEqual(HAILING.wave.reach + 1);
    expect(scene.waving(p)).toBe(false);
  });

  it('waits at the curb facing the traffic, rides along and gets off farther on', () => {
    const scene = street();
    const { p, v } = waiting(scene);
    // Off the carriageway, nearer to it than the sidewalk, looking back up the road and into it.
    expect(p.y).toBeGreaterThan(27.5);
    expect(p.y).toBeLessThan(28.5);
    expect(p.hx).toBeLessThan(0);
    expect(p.hy).toBeLessThan(0);
    const curb = p.x;

    const states: Visit['state'][] = [];
    let stood = 0,
      boardedAt = 0,
      offAt = 0,
      last: Mover | undefined;
    drive(scene, [p, v], 120, () => {
      const state = scene.visits.get(p)?.state;
      if (state && state !== states.at(-1)) {
        states.push(state);
        if (state === 'aboard') boardedAt = v.x;
        if (state === 'return') offAt = p.x;
      }
      if (scene.held(v)) stood += 0.1;
      expect(scene.hidden(p)).toBe(state === 'aboard');
      if (last && !scene.hidden(p) && states.at(-1) !== 'return')
        expect(Math.hypot(p.x - last.x, p.y - last.y)).toBeLessThan(0.2);
      last = scene.hidden(p) ? undefined : { ...p };
      return states.includes('return') && !scene.visits.has(p);
    });
    expect(states).toEqual(['wait', 'board', 'aboard', 'return']);
    expect(Math.abs(boardedAt - curb)).toBeLessThan(1);
    expect(offAt - boardedAt).toBeGreaterThan(HAILING.ride[0] * 2);
    // Both stops are short, and nothing of either is left over.
    drive(scene, [p, v], HAILING.dwell[0]);
    expect(stood).toBeLessThan(2 * HAILING.dwell[0] + 1);
    expect(curbs(scene)).toEqual([]);
    expect(scene.services.size).toBe(0);
    // Back on the sidewalk, as an ordinary walker.
    expect(p.y).toBeCloseTo(30);
    expect(p.line).toBe(0);
    expect(Math.abs(p.x - offAt)).toBeLessThan(1);
    expect(Math.abs(p.dir === 1 ? p.d - p.x : 400 - p.d - p.x)).toBeLessThan(1e-6);
  });

  it('gets on a pedicab as well, which passes the mapped stops', () => {
    const scene = street((b) => b.site({ x: 60, y: 28 }, 0, TRANSIT_BITS.tricycle, false));
    const v = Object.assign(vehicle(5, 'pedicab'), { speed: 3, v: 3 }),
      p = person(100);
    let first = 0;
    drive(scene, [p, v], 60, () => {
      if (!first && scene.held(v)) first = v.x;
      return scene.hidden(p);
    });
    expect(scene.hidden(p)).toBe(true);
    expect(first).toBeGreaterThan(80);
  });

  it('gives up after a while and walks on from beside the curb', () => {
    const scene = street();
    const p = stranded(scene),
      curb = p.x;
    let waited = 0;
    drive(scene, [p], 60, () => {
      if (scene.visits.get(p)?.state === 'wait') waited += 0.1;
      return waited > 0 && !scene.visits.has(p);
    });
    expect(waited).toBeGreaterThan(HAILING.patience[0] - 0.2);
    expect(waited).toBeLessThan(HAILING.patience[0] + 0.2);
    // On ahead of where they left the sidewalk, not back at it.
    expect([p.x, p.y]).toEqual([curb, 30]);
    expect(curbs(scene)).toEqual([]);
    drive(scene, [p], 20);
    expect(scene.visits.has(p)).toBe(false);
  });

  it('only waves for a ride with room on its way, and only down the ones that stop anywhere', () => {
    const scene = street();
    const others = [vehicle(5, 'bus'), vehicle(30, 'car'), vehicle(50, 'jeepney', rankOf(true))];
    const walking = person(100);
    drive(scene, [walking, ...others], 15);
    expect(scene.visits.has(walking)).toBe(false);
    const p = stranded(scene);
    for (const passing of [vehicle(50, 'bus'), vehicle(50, 'jeepney', rankOf(true))]) {
      drive(scene, [p, passing], 10, () => {
        expect(scene.services.size).toBe(0);
      });
      expect(passing.x).toBeGreaterThan(p.x);
      scene.release(passing);
    }
  });

  it('never stops with traffic pressing behind it', () => {
    const scene = street();
    const p = stranded(scene);
    const queue = [vehicle(65), vehicle(55, 'car'), vehicle(46, 'car')];
    drive(scene, [p, ...queue], 8, () => {
      expect(scene.services.size).toBe(0);
    });
    // The last of them has the road behind it to itself.
    drive(scene, [p, vehicle(60)], 5);
    expect(scene.services.size).toBe(1);
  });

  it('is round a corner or bend before it pulls over', () => {
    const b = new LifeBuilder();
    const road = (...points: [number, number][]) =>
      b.line(
        points.map(([x, y]) => ({ x, y })),
        LifeLine.roadMinor,
        6,
      );
    road([0, 0], [100, 0], [200, 0], [200, 100]);
    road([100, 80], [100, 0]);
    const curbs = new Landings(b.finish(), 1);
    const at = (from: number, d: number, hx: number, came?: number) =>
      curbs.turning({ ...vehicle(), line: 0, from, d, hx, hy: 1 - hx, came });
    const late = HAILING.turned + 1;
    // Out of the side road, which ends halfway along this one; past it; and straight on.
    expect([at(1, 2, 1, 3), at(1, late, 1, 3), at(1, 2, 1)]).toEqual([true, false, false]);
    // Round this road's own bend, and past it.
    expect([at(2, 2, 0), at(2, late, 0)]).toEqual([true, false]);
  });

  it('keeps the curb legal: the tile and the stops around it have a say', () => {
    const scene = street();
    scene.curbside = () => false;
    const p = person(100);
    drive(scene, [p, vehicle()], 5);
    expect(scene.visits.has(p)).toBe(false);
    scene.curbside = () => true;
    const others = [person(90), person(110), person(150)];
    drive(scene, [...others, vehicle(5), vehicle(20)], 9);
    const [a, b] = curbs(scene);
    expect(curbs(scene)).toHaveLength(2);
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(HAILING.spacing);
  });

  it('asks once at a curb that two ways lead to', () => {
    const scene = street();
    scene.roadsAhead = (m) => [
      { code: 2, along: m.x, at: 0, route: [] },
      { code: 2, along: 0, at: 10, route: [2] },
    ];
    // Nobody may stand there, so the first try fails and the second finds no one left to ask.
    const curbside = vi.fn(() => false);
    scene.curbside = curbside;
    const p = person(100);
    drive(scene, [p, vehicle()], 12);
    expect(curbside).toHaveBeenCalled();
    expect(scene.visits.has(p)).toBe(false);
    scene.curbside = () => true;
    waiting(scene);
  });
});

describe('pulling over', () => {
  const shift = 1.5;
  /** The most a vehicle ever moves sideways beyond what it can steer, m a frame. */
  function sidestep(scene: LocalScenes, movers: Mover[], v: Mover, seconds: number) {
    let was = { x: v.x, off: 0 },
      worst = 0,
      most = 0;
    drive(scene, movers, seconds, () => {
      const off = scene.offset(v, 0, shift);
      worst = Math.max(worst, Math.abs(off - was.off) - Math.tan(Math.PI / 12) * (v.x - was.x));
      most = Math.max(most, off);
      was = { x: v.x, off };
    });
    expect(most).toBeGreaterThan(0.1);
    return worst;
  }

  it('steers to a let-off and back from where it is', () => {
    const scene = street();
    scene.curbShift = () => shift;
    const { p, v } = waiting(scene);
    expect(sidestep(scene, [p, v], v, 45)).toBeLessThan(0.001);
    expect(scene.visits.has(p)).toBe(false);
  });

  it('comes back from one curb before it goes over to the next', () => {
    // A mapped stop, too close to the curb to be out of its way in between.
    const scene = street((b) => b.site({ x: 122, y: 28 }, 0, TRANSIT_BITS.jeepney, false));
    scene.curbShift = () => shift;
    const { p, v } = waiting(scene, person(85));
    expect(sidestep(scene, [p, v], v, 60)).toBeLessThan(0.001);
    expect(v.x).toBeGreaterThan(150);
  });

  it('gives up a stop halfway over without a jump', () => {
    const scene = street();
    scene.curbShift = () => shift;
    const { p, v } = waiting(scene);
    // They step up late, so there is less road left than it would take.
    const visit = scene.visits.get(p)!;
    visit.state = 'inside';
    drive(scene, [p, v], 20, () => p.x - v.x < 17);
    visit.state = 'wait';
    drive(scene, [p, v], 5, () => p.x - v.x < 9);
    expect(scene.services.get(v)?.from).toBeLessThan(16);
    const before = scene.offset(v, 0, shift);
    scene.release(p);
    scene.step(0, [v], { rain: 0 });
    expect(scene.services.has(v)).toBe(false);
    expect(before).toBeGreaterThan(0.1);
    expect(scene.offset(v, 0, shift)).toBeCloseTo(before);
  });
});

describe('going over to the curb', () => {
  /** A wall along the sidewalk, with gaps that one person fits through. */
  const wall = (b: LifeBuilder) => {
    for (let x = 3; x < 400; x += 12)
      b.obstacle(
        [
          { x: x + 0.7, y: 29 },
          { x: x + 11.3, y: 29 },
        ],
        false,
      );
  };
  const pair = (x: number): Mover => ({
    ...person(x),
    group: [
      { ...walker, lateral: -0.5 },
      { ...walker, lateral: 0.5 },
    ],
  });

  it('only takes a company where all of it fits', () => {
    const alone = street(wall);
    waiting(alone);
    const scene = street(wall);
    const two = pair(100);
    drive(scene, [two, vehicle()], 15, () => {
      expect(scene.visits.has(two)).toBe(false);
    });
  });

  it('leaves alone whoever is busy with something else', () => {
    for (const busy of [{ pause: 60 }, { waiting: 1 }]) {
      const scene = street();
      const p = { ...person(100), ...busy };
      drive(scene, [p, vehicle()], 12);
      expect(scene.visits.has(p)).toBe(false);
    }
  });

  it('waits where drivers in coarse cells can still come up', () => {
    for (const p of [person(100), pair(100)]) {
      const scene = street();
      scene.cell = () => 2.9;
      waiting(scene, p);
      const reach = Math.max(...p.group!.map((w) => Math.abs(w.lateral)));
      expect(p.y - 27).toBeGreaterThan(reach + 2.9 * Math.SQRT1_2);
    }
  });
});

describe('riders', () => {
  /** Someone who has just left on a jeepney. */
  function aboard() {
    const scene = street();
    const { p, v } = waiting(scene);
    drive(scene, [p, v], 20, () => scene.hidden(p) && !scene.services.has(v));
    expect(scene.hidden(p)).toBe(true);
    expect(scene.transferable(v)).toBe(true);
    return { scene, p, v };
  }

  it('get off another ride once their own has left the area', () => {
    const { scene, p, v } = aboard();
    scene.release(v);
    const other = vehicle(5, 'tricycle', rankOf(true));
    drive(scene, [p], HAILING.ride[0]);
    expect(scene.hidden(p)).toBe(true);
    drive(scene, [p, other], 30, () => !scene.hidden(p));
    expect(scene.hidden(p)).toBe(false);
    expect(Math.abs(p.x - other.x)).toBeLessThan(1);
  });

  it('stay with their own ride while it is about', () => {
    const { scene, p, v } = aboard();
    const other = vehicle(5);
    v.x = v.d = 300;
    v.v = v.speed = 0;
    drive(scene, [p, v, other], HAILING.ride[0] + 5);
    expect(scene.services.has(other)).toBe(false);
    expect(scene.hidden(p)).toBe(true);
  });

  it('are back at their own corner once it is out of sight', () => {
    const { scene, p } = aboard();
    const x = p.x;
    drive(scene, [p], 0.1, undefined, (at) => at > 200);
    expect(scene.hidden(p)).toBe(false);
    expect(p.x).toBe(x);
    // Unseen, nobody moves; seen again, they walk on from there.
    drive(scene, [p], 5, undefined, (at) => at > 200);
    expect(p.x).toBe(x);
    drive(scene, [p], 5);
    expect(scene.visits.has(p)).toBe(false);
    expect(p.y).toBe(30);
  });

  it('stay aboard while someone else stands at their corner', () => {
    const { scene, p } = aboard();
    const away = (x: number) => x > 200;
    const step = (free: boolean) =>
      scene.step(0.1, [p], { rain: 0 }, away, undefined, (m) => m !== p || free);
    step(false);
    expect(scene.hidden(p)).toBe(true);
    step(true);
    expect(scene.hidden(p)).toBe(false);
  });

  it('start afresh where they get off', () => {
    const { scene, p, v } = aboard();
    const moved: Mover[] = [];
    scene.relocated = (m) => moved.push(m);
    Object.assign(p, { avoid: 0.4, v: 1 });
    drive(scene, [p, v], 60, () => !scene.hidden(p));
    expect(moved).toEqual([p]);
    expect([p.avoid, p.v]).toEqual([0, 0]);
  });

  it('leave nothing behind when they are gone themselves', () => {
    const { scene, p, v } = aboard();
    drive(scene, [p, v], 60, () => scene.services.has(v));
    expect(scene.services.get(v)?.arriving).toBe(true);
    scene.release(p);
    drive(scene, [v], 0.1);
    expect(scene.services.size).toBe(0);
    expect(scene.visits.size).toBe(0);
    expect(scene.hidden(p)).toBe(false);
  });
});

describe('hailing in a town', () => {
  it('has forgotten what held up someone who is somewhere else now', () => {
    const { life } = makeTown(1, 1, { person: 1, vehicle: 0 });
    const m = life.movers.find((m) => m.kind === 'person')!;
    const held = life as unknown as Record<
      'blockedProgress' | 'walkerRecoveryProgress' | 'recoverySearchRetry',
      WeakMap<Mover, unknown>
    >;
    const maps = [held.blockedProgress, held.walkerRecoveryProgress, held.recoverySearchRetry];
    m.waiting = 3;
    for (const map of maps) map.set(m, 1);
    life.scenes.relocated(m);
    expect(m.waiting).toBe(0);
    expect(maps.some((map) => map.has(m))).toBe(false);
  });

  it('has a driver take the way to whoever called', () => {
    /** A vehicle on its own, coming up to a street it can take either way. */
    const driver = () => {
      const { life, step } = makeTown(2, 2, { person: 0 });
      step();
      const ahead = (m: Mover) =>
        life.scenes.roadsAhead(m, 1000).filter((road) => road.route.length === 1);
      const m = life.movers.find((m) => m.kind === 'vehicle' && ahead(m).length > 1)!;
      life.movers.splice(0, life.movers.length, m);
      return { life, step, m, ways: ahead(m) };
    };
    const { ways } = driver();
    for (const way of ways) {
      const { life, step, m } = driver();
      life.scenes.takeRoad(m, way);
      const line = m.line;
      for (let i = 0; i < 900 && m.line === line; i++) step();
      expect(m.line * 2 + (m.dir === 1 ? 0 : 1)).toBe(way.code);
    }
  });

  it('pulls over clear of corners and road ends', () => {
    const { life } = makeTown(1, 1, { person: 0, vehicle: 0 });
    const legal = (metres: number) =>
      life.scenes.curbside({
        ...{ x: 0, y: 0, hx: 1, hy: 0, road: 0, direction: 1, roadWidth: 9, roadGap: 5 },
        along: metres * townPm,
      });
    expect(legal(80)).toBe(true);
    expect(legal(HAILING.clear - 1)).toBe(false);
    expect(legal(160 - HAILING.clear + 1)).toBe(false);
  });

  it('keeps everyone on the map while people come and go with the traffic', () => {
    const { life, step } = makeTown(
      4,
      1,
      { person: 16, vehicle: 8 },
      { road_mid: { jeepney: 1, tricycle: 1 } },
    );
    const everyone = new Set(life.movers);
    const rode = new Set<Mover>(),
      off = new Set<Mover>();
    const at = new Map<Mover, { x: number; y: number }>();
    const sites = new Set<string>();
    // The worst of the whole run, as an assertion per agent and frame would take most of its time.
    const most = { hidden: 0, standing: 0, dwell: 0, yaw: 0, side: 0, step: 0, sidestep: 0 };
    const lanes = new Map<Mover, { x: number; y: number; line: number; off: number }>();
    const worst = (key: keyof typeof most, value: number) => {
      most[key] = Math.max(most[key], value);
    };
    for (let i = 0; i < 600; i++) {
      step();
      let hidden = 0,
        standing = 0;
      for (const m of life.movers) {
        if (m.kind === 'vehicle') {
          const service = life.scenes.services.get(m);
          const off = life.offsetOf(m),
            was = lanes.get(m);
          if (was && was.line === m.line && life.scenes.curbSite(m)) {
            const on = Math.hypot(m.x - was.x, m.y - was.y) / townPm;
            worst('sidestep', Math.abs(off - was.off) - Math.tan(Math.PI / 12) * on);
          }
          lanes.set(m, { x: m.x, y: m.y, line: m.line, off });
          if (!service) continue;
          sites.add(service.site.kind);
          standing++;
          worst('dwell', service.time);
          const pose = life.pose(m);
          worst('yaw', Math.acos(Math.min(1, pose.hx * m.hx + pose.hy * m.hy)));
          worst('side', life.offsetOf(m) + VEHICLES[m.vehicle!].width / 2);
          continue;
        }
        if (life.scenes.hidden(m)) {
          hidden++;
          rode.add(m);
          at.delete(m);
          continue;
        }
        if (rode.has(m)) off.add(m);
        const lane = life.offsetOf(m) * life.perMeter;
        const now = { x: m.x - m.hy * lane, y: m.y + m.hx * lane },
          was = at.get(m);
        if (was) worst('step', Math.hypot(now.x - was.x, now.y - was.y) / townPm);
        at.set(m, now);
      }
      worst('hidden', hidden);
      worst('standing', standing);
    }
    expect(new Set(life.movers)).toEqual(everyone);
    expect(rode.size).toBeGreaterThan(1);
    expect(off.size).toBeGreaterThan(0);
    expect([...sites]).toEqual(['curb']);
    expect(most.hidden).toBeLessThanOrEqual(HAILING.riders);
    expect(most.standing).toBeLessThanOrEqual(HAILING.stops);
    expect(most.dwell).toBeLessThanOrEqual(HAILING.dwell[1]);
    // Never sideways, wholly on its own side of the road, and nobody seen jumping.
    expect(most.yaw).toBeLessThan(Math.PI / 12);
    expect(most.sidestep).toBeLessThan(0.01);
    expect(most.side).toBeLessThanOrEqual(4.5);
    expect(most.step).toBeLessThan(0.45);
  });
});
