import { describe, expect, it } from 'vitest';
import { HAILING, kinematicsOf } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { Curbs, isFull, type Hailing } from './hailing';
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
function street() {
  const b = new LifeBuilder();
  const line = (y: number) => [
    { x: 0, y },
    { x: 400, y },
  ];
  b.line(line(30), LifeLine.path);
  b.line(line(24), LifeLine.roadMinor, 6);
  const scene = new LocalScenes(b.finish(), 1, 8, []);
  scene.curbside = () => true;
  // Everyone who may wave does, and every wait, ride and stop is as short as they come.
  Object.assign((scene as unknown as { hailing: Hailing }).hailing, {
    rng: () => 0,
    wants: () => true,
  });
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
/** Lets a ride come by, so people know there are some, and sends it off the map. */
function serve(scene: LocalScenes) {
  const seen = vehicle(20, 'tricycle', rankOf(true));
  drive(scene, [seen], 1.5);
  scene.release(seen);
}
const curbs = (scene: LocalScenes) => scene.sites.filter((site) => site.kind === 'curb');

describe('waving down a ride', () => {
  it('puts an arm out only while a ride comes along, whether or not it has a seat', () => {
    const scene = street();
    serve(scene);
    const p = person(100),
      v = vehicle(0, 'jeepney', rankOf(true));
    drive(scene, [p], 6, () => scene.visits.get(p)?.state === 'wait');
    drive(scene, [p], 1);
    expect(scene.waving(p)).toBe(false);
    const waved: number[] = [];
    drive(scene, [p, v], 40, () => {
      if (scene.waving(p)) waved.push(p.x - v.x);
      return v.x > p.x + 40;
    });
    expect(waved.length).toBeGreaterThan(10);
    expect(Math.max(...waved)).toBeLessThanOrEqual(HAILING.wave.reach + 1);
    expect(scene.waving(p)).toBe(false);
  });

  it('waits at the curb facing the traffic, rides along and gets off farther on', () => {
    const scene = street();
    serve(scene);
    const p = person(),
      v = vehicle();
    drive(scene, [p], 6, () => scene.visits.get(p)?.state === 'wait');
    expect(scene.visits.get(p)?.state).toBe('wait');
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

  it('gives up after a while and walks on from beside the curb', () => {
    const scene = street();
    serve(scene);
    const p = person();
    let waited = 0;
    drive(scene, [p], 60, () => {
      if (scene.visits.get(p)?.state === 'wait') waited += 0.1;
      return waited > 0 && !scene.visits.has(p);
    });
    expect(waited).toBeGreaterThan(HAILING.patience[0] - 0.2);
    expect(waited).toBeLessThan(HAILING.patience[0] + 0.2);
    // On ahead of where they left the sidewalk, not back at it.
    expect([p.x, p.y]).toEqual([40 + HAILING.lead[0], 30]);
    expect(curbs(scene)).toEqual([]);
    drive(scene, [p], 20);
    expect(scene.visits.has(p)).toBe(false);
  });

  it('only waves where rides come by, and only down the ones that stop anywhere', () => {
    const scene = street();
    const p = person();
    drive(scene, [p, vehicle(5, 'bus'), vehicle(30, 'car')], 5);
    expect(scene.visits.has(p)).toBe(false);
    serve(scene);
    drive(scene, [p], 6);
    expect(scene.visits.get(p)?.state).toBe('wait');
    for (const passing of [vehicle(5, 'bus'), vehicle(5, 'jeepney', rankOf(true))]) {
      drive(scene, [p, passing], 8, () => {
        expect(scene.services.size).toBe(0);
      });
      expect(passing.x).toBeGreaterThan(p.x);
      scene.release(passing);
    }
  });

  it('never stops with traffic pressing behind it', () => {
    const scene = street();
    serve(scene);
    const p = person(60);
    drive(scene, [p], 6);
    expect(scene.visits.get(p)?.state).toBe('wait');
    const queue = [vehicle(25), vehicle(15, 'car'), vehicle(6, 'car')];
    drive(scene, [p, ...queue], 8, () => {
      expect(scene.services.size).toBe(0);
    });
    // The last of them has the road behind it to itself.
    drive(scene, [p, vehicle(20)], 5);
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
    const curbs = new Curbs(b.finish(), 1);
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
    serve(scene);
    scene.curbside = () => false;
    const p = person();
    drive(scene, [p], 5);
    expect(scene.visits.has(p)).toBe(false);
    scene.curbside = () => true;
    const others = [person(40), person(60), person(100)];
    drive(scene, others, 5);
    const [a, b] = curbs(scene);
    expect(curbs(scene)).toHaveLength(2);
    expect(Math.hypot(a!.x - b!.x, a!.y - b!.y)).toBeGreaterThanOrEqual(HAILING.spacing);
  });
});

describe('riders', () => {
  /** Someone who has just left on a jeepney. */
  function aboard() {
    const scene = street();
    serve(scene);
    const p = person(),
      v = vehicle();
    drive(scene, [p], 6);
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
    const most = { hidden: 0, standing: 0, dwell: 0, yaw: 0, side: 0, step: 0 };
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
    expect(most.side).toBeLessThanOrEqual(4.5);
    expect(most.step).toBeLessThan(0.45);
  });
});
