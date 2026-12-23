import { describe, expect, it } from 'vitest';
import { shopHours, shopOpen } from '@atlas/shared';
import { metersPerUnit, tileToLngLat } from '../raster/tile-space';
import { activityLevels, ERRANDS, RUN } from './config';
import { findDoorways } from './errands';
import { LifeBuilder, LifeLine, type LifeGeometry } from './geometry';
import { LocalScenes } from './interactions';
import { placeSeed } from './lights';
import { WalkingGraph } from './navigation';
import { bodyHitsPolygon, pointInside } from './occupancy';
import { LifeWorld, type Mover, type TileLife, type Walker } from './simulate';
import { valid } from './testing/scenario-checks';
import { worldTiles } from './testing/scenarios';
import { headingTurn } from './walking';

const box = (x: number, y: number, w: number, h: number) => [
  { x, y },
  { x: x + w, y },
  { x: x + w, y: y + h },
  { x, y: y + h },
];
/** A walk along y = 30 with a house below it and a shop above, one unit to a metre. */
const SHOP = { x: 157, y: 23 };
const HOUSE = box(100, 34, 10, 10);
const STORE = box(150, 18, 14, 8);
function street(build?: (b: LifeBuilder) => void): LifeGeometry {
  const b = new LifeBuilder();
  b.line(
    [
      { x: 10, y: 30 },
      { x: 290, y: 30 },
    ],
    LifeLine.path,
  );
  for (const ring of [HOUSE, STORE]) {
    b.area('blocked', [ring]);
    b.obstacle(ring, true);
  }
  b.shop(SHOP, 8);
  build?.(b);
  return b.finish();
}
const doorsOf = (geo: LifeGeometry) => {
  const work = findDoorways(geo, 1, new WalkingGraph(geo, 1));
  let step = work.next();
  while (!step.done) step = work.next();
  return step.value;
};
const adult: Walker = {
  figure: 'adult',
  shirt: 0,
  umbrella: 1,
  canopy: 0,
  lateral: 0,
  back: 0,
  step: 0,
};
const walker = (x: number, more: Partial<Mover> = {}): Mover => ({
  kind: 'person',
  line: 0,
  from: 0,
  dir: 1,
  d: x - 10,
  speed: 1.2,
  paint: 0,
  lane: 0,
  pause: 0,
  rank: 0.3,
  x,
  y: 30,
  hx: 1,
  hy: 0,
  group: [{ ...adult }],
  ...more,
});
/** People walking the street and back, whenever no visit has them. */
function stroll(scene: LocalScenes, people: readonly Mover[], dt: number) {
  for (const m of people) {
    if (scene.visits.has(m)) continue;
    m.d += m.speed * dt;
    if (m.d > 278) {
      m.dir = m.dir === 1 ? -1 : 1;
      m.from = m.dir === 1 ? 0 : 1;
      m.d = 2;
    }
    m.hx = m.dir;
    m.x = m.dir === 1 ? 10 + m.d : 290 - m.d;
    m.y = 30;
  }
}
const crowd = (count: number) =>
  Array.from({ length: count }, (_, i) =>
    walker(12 + (260 * i) / count, { rank: ((i + 1) * 0.618) % 1 }),
  );

describe('doorways', () => {
  it('opens homes and shops onto the walk they face, a step off the wall', () => {
    const doors = doorsOf(street());
    expect(doors).toHaveLength(2);
    expect(doors.find((d) => d.home)).toMatchObject({ x: 105, y: 33, hy: 1, line: 0, vertex: 0 });
    expect(doors.find((d) => !d.home)).toMatchObject({ y: 27, hy: -1, line: 0, along: 147 });
    for (const door of doors) expect(door.walk).toEqual({ x: door.x, y: 30 });
  });

  it('leaves out buildings out of reach, narrow or huge ones, water, graves and open-air shops', () => {
    const extra = (ring: ReturnType<typeof box>, water = false) =>
      doorsOf(
        street((b) => {
          b.area('blocked', [ring], water);
          b.obstacle(ring, true);
        }),
      ).length;
    expect(extra(box(200, 34, 10, 10))).toBe(3);
    expect(extra(box(200, 42, 10, 10))).toBe(2);
    expect(extra(box(200, 34, 12, 2.5))).toBe(2);
    expect(extra(box(200, 34, 30, 30))).toBe(2);
    expect(extra(box(200, 34, 10, 10), true)).toBe(2);
    expect(doorsOf(street((b) => b.shop({ x: 230, y: 33 }, 4)))).toHaveLength(2);
    expect(
      doorsOf(
        street((b) => {
          b.cemeteryArea('graves', [box(180, 32, 60, 40)]);
          b.area('blocked', [box(200, 34, 10, 10)]);
        }),
      ),
    ).toHaveLength(2);
  });

  it('needs a clear way in: no fence, and no door onto a carriageway', () => {
    const fenced = doorsOf(
      street((b) =>
        b.obstacle(
          [
            { x: 90, y: 32 },
            { x: 120, y: 32 },
          ],
          false,
        ),
      ),
    );
    expect(fenced.map((d) => d.home)).toEqual([false]);
    const road = doorsOf(
      street((b) =>
        b.line(
          [
            { x: 10, y: 25 },
            { x: 290, y: 25 },
          ],
          LifeLine.roadMinor,
          4,
        ),
      ),
    );
    expect(road.map((d) => d.home)).toEqual([true]);
  });
});

/** Others about, elsewhere in the tile: enough that one person's errand is a small share. */
const others = Array.from({ length: 9 }, () => walker(20, { line: 7, y: 500 }));

describe('errands', () => {
  it('takes a passer-by in at a door and lets them out onto their way again', () => {
    const scene = new LocalScenes(street(), 1, 8, []),
      people = crowd(10),
      dt = 0.1;
    const went = new Map<Mover, { door: object; from: number; dir: number; at: number }>();
    const stays = { shop: [] as number[], home: [] as number[] };
    let most = 0,
      fastest = 0,
      walls = 0;
    for (let t = 0; t < 1500; t += dt) {
      const before = people.map((m) => ({ x: m.x, y: m.y, hidden: scene.hidden(m) }));
      scene.step(dt, people, {});
      people.forEach((m, i) => {
        const was = before[i]!,
          visit = scene.visits.get(m);
        fastest = Math.max(fastest, Math.hypot(m.x - was.x, m.y - was.y) / dt);
        if (visit && [HOUSE, STORE].some((ring) => pointInside(m, [ring]))) walls++;
        if (!was.hidden && scene.hidden(m)) {
          const { site } = visit!;
          expect(m).toMatchObject({ x: site.x, y: site.y });
          went.set(m, { door: site, from: m.x, dir: m.dir, at: t });
        } else if (was.hidden && !scene.hidden(m)) {
          const errand = went.get(m)!;
          const { site } = visit!;
          expect(site).toBe(errand.door);
          stays[site.door!.home ? 'home' : 'shop'].push(t - errand.at);
        } else if (went.has(m) && !visit) {
          // Out on the walk again, no further back than the door, and still going the same way.
          const errand = went.get(m)!;
          expect(m.dir).toBe(errand.dir);
          expect((m.x - errand.from) * m.dir).toBeGreaterThanOrEqual(-1e-6);
          went.delete(m);
        }
      });
      stroll(scene, people, dt);
      most = Math.max(most, people.filter((m) => scene.hidden(m)).length);
    }
    // Nobody jumps, not even through the door.
    expect(fastest).toBeLessThanOrEqual(1.2 + 1e-6);
    expect(walls).toBe(0);
    expect(stays.shop.length).toBeGreaterThan(3);
    expect(stays.home.length).toBeGreaterThan(1);
    for (const s of stays.shop) {
      expect(s).toBeGreaterThanOrEqual(ERRANDS.stay.shop[0] - 0.2);
      expect(s).toBeLessThan(ERRANDS.stay.shop[1] + 15);
    }
    for (const s of stays.home) expect(s).toBeGreaterThanOrEqual(ERRANDS.stay.home[0] - 0.2);
    // A tenth of ten people: seldom more than one or two at a time.
    expect(most).toBeLessThanOrEqual(2);
  });

  const inside = (scene: LocalScenes, m: Mover, minutes?: number) => {
    for (let t = 0; t < 400 && !scene.hidden(m); t += 0.1) {
      scene.step(0.1, [m, ...others], { minutes });
      stroll(scene, [m], 0.1);
    }
    expect(scene.visits.get(m)?.state).toBe('inside');
    return scene.visits.get(m)!;
  };
  /** Only the shop, so there is only one place to go. */
  const shopStreet = () => {
    const geo = street();
    geo.areas = geo.areas!.filter((a) => a.rings[0]![0]!.y !== HOUSE[0]!.y);
    return geo;
  };

  it('keeps to the hours that light a shop, and clears it at closing', () => {
    const hours = shopHours(placeSeed(SHOP.x, SHOP.y));
    expect(hours.allNight).toBe(false);
    const scene = new LocalScenes(shopStreet(), 1, 8, []),
      m = walker(100);
    const shut = (hours.close + 60) % 1440;
    expect(shopOpen(hours, shut)).toBe(false);
    for (let t = 0; t < 300; t += 0.1) {
      scene.step(0.1, [m, ...others], { minutes: shut });
      expect(scene.visits.size).toBe(0);
      stroll(scene, [m], 0.1);
    }
    const visit = inside(scene, m, hours.close - 1);
    visit.time = 80;
    for (let t = 0; t < ERRANDS.closing + ERRANDS.look; t += 0.1)
      scene.step(0.1, [m, ...others], { minutes: hours.close });
    expect(scene.hidden(m)).toBe(false);
  });

  it('waits indoors until the doorway has room, and stays in after hours', () => {
    const scene = new LocalScenes(shopStreet(), 1, 8, []),
      m = walker(100),
      visit = inside(scene, m);
    const at = { x: m.x, y: m.y };
    visit.time = 0.5;
    let free = false;
    const guard = () => free;
    const step = (seconds: number, levels?: ReturnType<typeof activityLevels>) => {
      for (let t = 0; t < seconds; t += 0.1)
        scene.step(0.1, [m, ...others], { levels }, undefined, undefined, guard);
    };
    step(20);
    expect(scene.hidden(m)).toBe(true);
    expect(m).toMatchObject(at);
    free = true;
    step(20, { ...activityLevels(12), person: 0.1, districts: undefined });
    expect(scene.hidden(m)).toBe(true);
    step(ERRANDS.look + 0.2);
    expect(scene.hidden(m)).toBe(false);
  });

  it('gives a door shelter to those caught in the rain until it stops', () => {
    const scene = new LocalScenes(shopStreet(), 1, 8, []),
      m = walker(100);
    let t = 0;
    for (; t < 400 && !scene.hidden(m); t += 0.1) {
      const was = { x: m.x, y: m.y };
      scene.step(0.1, [m, ...others], { rain: 1 });
      if (scene.visits.has(m))
        expect(Math.hypot(m.x - was.x, m.y - was.y)).toBeLessThanOrEqual(RUN.dash[1] * 0.1 + 1e-9);
      stroll(scene, [m], 0.1);
    }
    for (let i = 0; i < 1500; i++) scene.step(0.1, [m, ...others], { rain: 1 });
    expect(scene.hidden(m)).toBe(true);
    for (let i = 0; i < 20; i++) scene.step(0.1, [m, ...others], { rain: 0 });
    expect(scene.hidden(m)).toBe(false);
  });

  it('keeps an errand with its tile, and frees the door when someone is released', () => {
    const scene = new LocalScenes(shopStreet(), 1, 8, []),
      m = walker(100),
      { site } = inside(scene, m);
    expect(scene.transferable(m)).toBe(false);
    expect(scene.still(m)).toBe(true);
    expect(site.queue).toEqual([m]);
    scene.release(m);
    expect(site.queue).toEqual([]);
    expect(scene.hidden(m)).toBe(false);
  });
});

describe('errands in a world', () => {
  const tile = { z: 16, x: 55192, y: 30266 },
    pm = 1 / metersPerUnit(tile);
  /** A walk past a row of houses, with a shop in every fifth. */
  const town = () => {
    const b = new LifeBuilder();
    const y = 1800;
    b.line(
      [
        { x: 100, y },
        { x: 3000, y },
      ],
      LifeLine.path,
      3,
    );
    for (let i = 0; i < 15; i++) {
      const ring = box(200 + i * 180, y + 4 * pm, 10 * pm, 9 * pm);
      b.area('blocked', [ring]);
      b.obstacle(ring, true);
      if (i % 5 === 0) b.shop({ x: ring[0]!.x + 5 * pm, y: ring[0]!.y + 4 * pm }, 5 * pm);
    }
    return b.finish();
  };
  const at = tileToLngLat(tile, { x: 2048, y: 1800 });
  const bounds: [number, number, number, number] = [
    at[0] - 0.01,
    at[1] - 0.01,
    at[0] + 0.01,
    at[1] + 0.01,
  ];
  function play(minutes: number, visit?: (world: LifeWorld, frame: number) => void) {
    const world = new LifeWorld();
    world.sync([{ key: 'errands', tile, life: town() }]);
    const levels = activityLevels(12);
    world.visible(18, levels, at, undefined, bounds);
    for (let frame = 0; frame < minutes * 600; frame++) {
      world.step(0.1, undefined, 18, bounds, undefined, { minutes: 720, rain: 0 }, 0.9);
      world.visible(18, levels, at, undefined, bounds);
      visit?.(world, frame);
    }
    return world;
  }
  const lifeOf = (world: LifeWorld) => [...worldTiles(world).values()][0]!;

  it('has some people indoors from the first frame, and others out and in', () => {
    let first = 0,
      samples = 0,
      total = 0,
      fastest = 0,
      sharpest = 0,
      hits = 0;
    const entered = new Set<Mover>(),
      left = new Set<Mover>();
    let was = new Set<Mover>();
    let last = new Map<Mover, ReturnType<TileLife['pose']>>();
    const walls = town().areas!.map((a) => [
      a.rings[0]!.map((p) => ({ x: p.x / pm, y: p.y / pm })),
    ]);
    play(2, (world, frame) => {
      const life = lifeOf(world);
      const people = life.movers.filter((m) => m.kind === 'person');
      const now = new Set(people.filter((m) => life.scenes.hidden(m)));
      if (frame === 0) first = now.size;
      else {
        for (const m of now) if (!was.has(m)) entered.add(m);
        for (const m of was) if (!now.has(m)) left.add(m);
      }
      const poses: typeof last = new Map();
      for (const m of people) {
        if (now.has(m)) continue;
        const pose = { ...life.pose(m) },
          before = last.get(m);
        poses.set(m, pose);
        if (before) {
          fastest = Math.max(fastest, Math.hypot(pose.x - before.x, pose.y - before.y) / pm);
          const { hx, hy } = before;
          sharpest = Math.max(sharpest, Math.abs(headingTurn(hx, hy, pose.hx, pose.hy)));
        }
        if (life.scenes.visits.get(m)?.site.door && frame % 5 === 0)
          for (const body of life.groundBodies(m))
            if (walls.some((wall) => bodyHitsPolygon(body, wall))) hits++;
      }
      last = poses;
      was = now;
      if (frame % 10 === 0) {
        samples++;
        total += now.size / people.length;
      }
      if (frame % 300 === 0) valid(world);
    });
    // At most a runner's stride per step, plus a sidestep; and no body in a wall.
    expect(fastest).toBeLessThan(RUN.speed[1] * 0.1 + 0.2);
    expect(hits).toBe(0);
    // Nobody flips round at a door, or on joining the walk again.
    expect(sharpest).toBeLessThan(1);
    expect(first).toBeGreaterThan(0);
    expect(entered.size).toBeGreaterThan(1);
    expect(left.size).toBeGreaterThan(1);
    expect(total / samples).toBeGreaterThan(0.04);
    expect(total / samples).toBeLessThan(0.14);
  });

  it('repeats exactly', () => {
    const state = () => {
      const life = lifeOf(play(0.5));
      return life.movers.map((m) => [m.x, m.y, life.scenes.visits.get(m)?.state]);
    };
    expect(state()).toEqual(state());
  });
});
