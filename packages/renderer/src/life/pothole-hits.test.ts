import { describe, expect, it } from 'vitest';
import { metersPerUnit, tileToLngLat } from '../raster/geometry';
import { LifeBuilder, LifeLine } from './geometry';
import { HITS, PotholeHits } from './pothole-hits';
import { POTHOLE_MOODS, PotholeMoods } from './pothole-moods';
import type { Hole } from './potholes';
import {
  LifeWorld,
  type Gatherer,
  type Mover,
  type TileLife,
  type VisibleAgent,
  type Walker,
} from './simulate';
import { SOAKED } from './soaked';
import { continuityMover, left, right } from './testing/continuity';
import { VEHICLES, type CraftType } from './vehicles';

const pm = 1 / metersPerUnit(left);
/** Everything is laid out around the middle of the tile, or of its east edge, in meters. */
const [ROAD, PATH] = [0, 1];
/** How wide the street is, and how far from its middle those beside it walk. */
const WIDTH = 7;
const BESIDE = 4.3;
const DT = 0.05;
const member = (figure: Walker['figure'] = 'adult', umbrella = 0.1): Walker => ({
  ...{ figure, shirt: 0, umbrella, canopy: 0, lateral: 0, back: 0, step: 0 },
});

/**
 * A street from west to east with a path south of it, over two tiles, and one hole in it where the
 * right wheels of whoever drives east go: `at` m from the middle.
 */
function street({
  level = 1,
  off = 2.5,
  edge = false,
  ...more
}: Partial<Hole> & { off?: number; edge?: boolean } = {}) {
  // prettier-ignore
  const middle = edge ? 4096 : 2048;
  const m = (value: number) => middle + value * pm;
  const y = (value: number) => 2048 + value * pm;
  const lines = () => {
    const b = new LifeBuilder();
    for (const [at, kind, width] of [
      [0, LifeLine.roadMinor, WIDTH],
      [BESIDE, LifeLine.path, 2],
    ] as const)
      b.line(
        [
          { x: -100, y: y(at) },
          { x: 4196, y: y(at) },
        ],
        kind,
        width,
        at + 1,
      );
    return b.finish();
  };
  const world = new LifeWorld(undefined, undefined, { enabled: false }, false);
  world.enableTaps();
  world.sync([
    { key: 'west', tile: left, life: lines() },
    { key: 'east', tile: right, life: lines() },
  ]);
  const [life, east] = [world.resident('west')!, world.resident('east')!];
  for (const { movers, gatherers, flocks, parked, stalls } of [life, east])
    for (const all of [movers, gatherers, flocks, parked, stalls]) all.length = 0;
  const at = tileToLngLat(left, { x: m(0), y: y(0) });
  world.setEmojiView([19, 1, at]);
  const hole = {
    ...{ id: 'hole', seed: 1, x: m(0), y: y(off), hx: 1, hy: 0, line: ROAD, side: 1 },
    ...{ length: 1, width: 0.9, depth: 0.9, level, shut: false },
    ...more,
  } as Hole;
  const hits = new PotholeHits(world.holed);
  let agents: VisibleAgent[] = [];
  const see = () => (agents = world.visible(19, 1, at));
  see();
  const f = {
    ...{ world, life, east, hole, m, y },
    /** Time goes by; `each` step. */
    run(seconds: number, each?: () => void) {
      for (let t = 0; t < seconds; t += DT) {
        world.step(DT, undefined, 19, undefined, undefined, { rain: 0, minutes: 720 }, 1, 1.8, 1);
        hits.step(DT, [[life, [hole]]]);
        see();
        each?.();
      }
    },
    /** What is drawn of somebody. */
    show: (owner: object) =>
      agents[world.tapSources!.latest().findIndex((target) => target?.owner === owner)],
    vehicle(x: number, speed: number, over: Partial<Mover> = {}) {
      const car = continuityMover(life, m(x));
      const dir = over.dir ?? 1;
      const v = speed * pm;
      Object.assign(
        car,
        { line: ROAD, y: y(0), hx: dir, from: dir === 1 ? 0 : 1, speed: v, v },
        over,
      );
      if (dir === -1) car.d = 4196 - car.x;
      life.movers.push(car);
      return car;
    },
    walker(x: number, over: Partial<Mover> = {}, tile = life) {
      const person = continuityMover(tile, tile === life ? m(x) : m(x) - 4096, 'person');
      const speed = 1.2 * pm;
      const from = life.geo.starts[PATH]!;
      const own = { line: PATH, from, y: y(BESIDE), speed, v: speed, group: [member()] };
      Object.assign(person, own, over);
      tile.movers.push(person);
      return person;
    },
    stander(x: number, over: Partial<Gatherer> = {}) {
      const g: Gatherer = {
        ...{ place: 'monument', behavior: 'gather', cx: m(x), cy: y(BESIDE + 20) },
        ...{ inner: 2 * pm, outer: 25 * pm, x: m(x), y: y(BESIDE), hx: 1, hy: 0 },
        ...{ tx: m(x), ty: y(BESIDE), speed: 0.8 * pm, pause: 1000, walked: 0, rank: 0 },
        ...{ walker: member(), rx: 0, ry: 0, sign: 1, ...over },
      };
      life.gatherers.push(g);
      return g;
    },
    /** Something has just gone through it at 8 m/s: whom that gets. */
    splash() {
      const hit = { at: 0, speed: 8, way: 1, full: 1, reach: 2.4 } as const;
      return world.holed.soaked.splash(world.holed, life, hole, hit);
    },
  };
  return f;
}
/** All hits in so many seconds, by when they were. */
function watch(f: ReturnType<typeof street>, seconds: number) {
  const all: NonNullable<Hole['hit']>[] = [];
  f.run(seconds, () => {
    if (f.hole.hit && f.hole.hit !== all.at(-1)) all.push(f.hole.hit);
  });
  return all;
}

/** However much of it shows. */
const WET = expect.any(Number) as number;

describe('a wheel in a pothole', () => {
  it('hits it once on its way through, and the water flies as far as it goes fast', () => {
    const f = street();
    f.vehicle(-20, 8);
    const [hit, ...more] = watch(f, 6);
    expect(more).toEqual([]);
    expect(hit).toMatchObject({ way: 1, full: 1 });
    expect(hit!.speed).toBeGreaterThan(5);
    const { least, perSpeed } = HITS.reach;
    expect(hit!.reach).toBeCloseTo(f.hole.width / 2 + least + perSpeed * hit!.speed, 1);
    // The car is over it, all but on one side, and lets it out on both.
    const [l, r] = hit!.sides!;
    expect(l + r).toBeCloseTo(VEHICLES.car.width, 5);
    expect(Math.min(l, r)).toBeLessThan(0.5);
    // It threw out a little.
    expect(f.hole.level).toBeGreaterThan(1 - HITS.throws[1] - 0.001);
    expect(f.hole.level).toBeLessThan(1 - HITS.throws[0]);
  });
  it('tells when the wheel came in, between two steps', () => {
    const f = street();
    const car = f.vehicle(-20, 8);
    const [hit] = watch(f, 6);
    // Its front axle was at the rim then.
    const since = f.world.holed.clock() - hit!.at;
    expect(since).toBeGreaterThan(2);
    expect(car.v! / pm).toBeGreaterThan(5);
    const g = street();
    const other = g.vehicle(-20, 8);
    let was = 0;
    g.run(6, () => {
      if (g.hole.hit && !was) was = other.x + other.v! * (g.hole.hit.at - g.world.holed.clock());
    });
    expect((was - g.m(0)) / pm + 4.4 * HITS.axle).toBeCloseTo(-0.5, 0);
  });
  it('is hit by whatever has a wheel there, and not by one that steers round it', () => {
    const hit = (vehicle: CraftType, off: number) => {
      const f = street({ off });
      f.vehicle(-20, 8, { vehicle });
      return watch(f, 6).length;
    };
    // In the middle of its lane, a car has it between its wheels.
    expect(hit('car', 1.8)).toBe(0);
    expect(hit('motorcycle', 1.8)).toBe(1);
    expect(hit('car', 1)).toBe(1);
    expect(hit('car', -1.8)).toBe(0);
    expect(hit('jeepney', 2.6)).toBe(1);
    expect(hit('bicycle', 2.9)).toBe(0);
  });
  it('is only rippled by one that goes slowly, and never by one that crawls in', () => {
    for (const speed of [1, 2.5, 3.5]) {
      const f = street();
      const car = f.vehicle(-8, speed);
      const walker = f.walker(-2);
      car.speed = speed * pm;
      expect(watch(f, 12)).toEqual([]);
      expect(car.x).toBeGreaterThan(f.m(2));
      expect(f.show(walker)).not.toHaveProperty('soaked');
      expect(f.hole.level).toBe(1);
    }
  });
  it('splashes nobody where it is dry, or nobody drives', () => {
    const dry = street({ level: 0.2 });
    dry.vehicle(-20, 8);
    const walker = dry.walker(-1, { v: 0, pause: 60 });
    expect(watch(dry, 5)).toMatchObject([{ reach: 0, full: 0.2 }]);
    expect(dry.show(walker)).not.toHaveProperty('soaked');
    expect(dry.hole.level).toBe(0.2);

    const shut = street({ shut: true });
    shut.vehicle(-20, 8);
    expect(watch(shut, 5)).toEqual([]);
  });
  it('comes from the other side too, and from the tile next to it', () => {
    const f = street({ off: -2.5, edge: true });
    // It drives west on the other lane, and comes over the edge of the tile.
    const car = f.vehicle(0, 8, { dir: -1 });
    f.life.movers.length = 0;
    Object.assign(car, { x: 20 * pm, from: 1, d: 4196 - 20 * pm });
    f.east.movers.push(car);
    expect(watch(f, 6)).toMatchObject([{ way: -1 }]);
    expect(f.life.movers).toContain(car);
  });
});

describe('whoever is beside it', () => {
  it('puts up their arms, drips, and hurries on, and nobody jumps', () => {
    const f = street();
    const [near, off] = [f.walker(-0.4), f.walker(9)];
    f.run(DT);
    expect(f.splash().map(({ owner }) => owner)).toEqual([near]);
    const seen: { x: number; soaked: number; brace: boolean }[] = [];
    let x = near.x;
    f.run(12, () => {
      const agent = f.show(near)!;
      seen.push({
        x: (near.x - x) / pm / DT,
        soaked: agent.soaked ?? 0,
        brace: !!agent.brace,
      });
      x = near.x;
    });
    // The water takes a moment to get there, and then they stop, soon.
    expect(seen[0]).toMatchObject({ soaked: 0, brace: false });
    const from = seen.findIndex(({ brace }) => brace);
    const until = from + seen.filter(({ brace }) => brace).length - 1;
    expect(from * DT).toBeGreaterThan(SOAKED.notice);
    expect(from * DT).toBeLessThan(0.6);
    expect((until - from) * DT).toBeCloseTo(SOAKED.flinch, 0);
    expect(seen[until]!.x).toBeLessThan(0.05);
    // Never from one pace to another at once.
    for (const [i, { x }] of seen.entries())
      if (i) expect(Math.abs(x - seen[i - 1]!.x)).toBeLessThan(0.45);
    const drips = seen.filter(({ soaked }) => soaked > 0).length * DT;
    expect(drips).toBeGreaterThanOrEqual(SOAKED.drips[0] - 0.2);
    expect(drips).toBeLessThanOrEqual(SOAKED.drips[1] + 0.2);
    expect(Math.max(...seen.map(({ soaked }) => soaked))).toBeGreaterThan(0.9);
    expect(f.show(off)).not.toHaveProperty('soaked');
  });
  it('is out of reach a few meters further, before it and behind it', () => {
    const f = street();
    const all = [-3, 0, 1.5, 3.5].map((x) => f.walker(x));
    const across = f.walker(0, { y: f.y(6), line: PATH });
    f.run(0);
    expect(f.splash().map(({ owner }) => owner)).toEqual([all[1], all[2]]);
    expect(across.y).toBeGreaterThan(f.y(BESIDE));
  });
  it('is splashed once, and then not again for a while', () => {
    const f = street();
    const g = f.stander(0);
    f.run(DT);
    expect(f.splash()).toHaveLength(1);
    f.run(3);
    [g.x, g.y] = [f.m(0), f.y(BESIDE)];
    expect(f.splash()).toHaveLength(0);
    f.run(SOAKED.again);
    [g.x, g.y] = [f.m(0), f.y(BESIDE)];
    expect(f.splash()).toHaveLength(1);
  });
  it('is found in the tile next to it', () => {
    const f = street({ edge: true });
    const person = f.walker(0.8, {}, f.east);
    f.run(DT);
    expect(f.splash()).toMatchObject([{ life: { tile: right }, owner: person }]);
    f.run(1);
    expect(f.show(person)).toMatchObject({ soaked: WET });
  });
  it('is left alone where a hand is on them, or they are at something', () => {
    const f = street();
    const [held, busy, crossing] = [f.walker(0), f.walker(0.5), f.walker(1)];
    f.life.engaged = (person) => person === busy;
    const { holed } = f.world;
    const free = holed.free.bind(holed);
    Object.assign(holed, {
      free: (...[life, owner]: Parameters<typeof free>) => owner !== held && free(life, owner),
    });
    Object.assign(crossing, { crossingWait: { commitments: [{}] } });
    expect(f.splash()).toEqual([]);
  });
  it('steps aside where they stood about, or not, by who they are', () => {
    const moved = [0, 0.2, 0.4, 0.6, 0.8].map((rank) => {
      const f = street();
      const g = f.stander(0, { rank });
      f.run(DT);
      expect(f.splash()).toHaveLength(1);
      f.run(0.5);
      expect(f.show(g)).toMatchObject({ brace: true, soaked: WET });
      expect(g).toMatchObject({ x: f.m(0), y: f.y(BESIDE) });
      let [x, most] = [g.x, 0];
      f.run(3, () => {
        most = Math.max(most, Math.abs(g.x - x) / pm / DT);
        x = g.x;
      });
      expect(most).toBeLessThan(2);
      return Math.hypot(g.x - f.m(0), g.y - f.y(BESIDE)) / pm;
    });
    expect(moved.filter((far) => far > 1.5).length).toBeGreaterThan(1);
    expect(moved.filter((far) => far === 0).length).toBeGreaterThan(0);
  });
  it('is a vendor, who stays with the cart', () => {
    const f = street();
    const of = { hx: 1, hy: 0, paint: 0, shirt: 0, side: 1, rank: 0 } as const;
    const stall = { ...of, x: f.m(1), y: f.y(BESIDE) };
    f.life.stalls.push(stall);
    expect(f.splash()).toHaveLength(1);
    f.run(0.6);
    expect(f.show(stall)).toMatchObject({ brace: true, soaked: WET });
    f.run(1);
    expect(f.show(stall)).toMatchObject({ soaked: WET });
    expect(f.show(stall)).not.toHaveProperty('brace');
  });
  it('shakes itself or runs, as an animal does', () => {
    const f = street();
    const [dog, cat] = (['dog', 'cat'] as const).map((kind) =>
      f.walker(kind === 'dog' ? 0 : 0.6, { kind, group: undefined, vehicle: undefined }),
    ) as [Mover, Mover];
    f.run(DT);
    expect(f.splash()).toHaveLength(2);
    f.run(0.6);
    expect(f.show(dog)).toMatchObject({ shakes: true, soaked: WET });
    expect(f.life.fleeing(cat)).toBe(true);
    f.run(SOAKED.shake);
    expect(f.show(dog)).not.toHaveProperty('shakes');
  });
  it('gets splashed from the street itself, and says so', () => {
    const f = street();
    f.vehicle(-20, 8);
    const g = f.stander(0.3, { rank: 0.35 });
    const moods = new Set<string | undefined>();
    let soaked = false;
    f.run(6, () => {
      moods.add(f.show(g)?.emoji?.mood);
      soaked ||= !!f.show(g)?.soaked;
    });
    expect(soaked).toBe(true);
    expect([...moods]).toContain('soaked');
  });
});

describe('what is said about it', () => {
  type Ask = readonly [subject: string, mood: string, clock: number];
  const talk = () => {
    const asked: Ask[] = [];
    const life = {
      requestEmoji: (_: object, subject: string, mood: string, clock: number) =>
        asked.push([subject, mood, clock]),
    } as unknown as TileLife;
    return { moods: new PotholeMoods(), life, asked };
  };
  const rank = (i: number) => (i + 0.5) / 400;
  const driver = (i: number, vehicle: CraftType = 'jeepney') =>
    ({ kind: 'vehicle', vehicle, rank: rank(i) }) as Mover;

  it('is a word from most of those it got, and now and then from the driver', () => {
    const { moods, life, asked } = talk();
    for (let i = 0; i < 400; i++) {
      const owner = { rank: rank(i), group: [member()], kind: 'person' } as unknown as Mover;
      moods.splashed([{ life, owner, far: 1 }], { life, driver: driver(i) }, 0);
    }
    const of = (subject: string) => asked.filter(([who]) => who === subject);
    expect(of('person').length / 400).toBeCloseTo(POTHOLE_MOODS.soaked, 1);
    expect(new Set(of('person').map(([, mood]) => mood))).toEqual(new Set(['soaked', 'angry']));
    expect(of('driver').length / 400).toBeCloseTo(POTHOLE_MOODS.sorry, 1);
    expect(new Set(of('driver').map(([, mood]) => mood))).toEqual(new Set(['sorry']));
  });
  it('is said about deep holes only, and not at each of them by the same ride', () => {
    const { moods, life, asked } = talk();
    for (let i = 0; i < 400; i++) moods.jolted(life, driver(i), 0.4, 0);
    expect(asked).toEqual([]);
    for (let i = 0; i < 400; i++) moods.jolted(life, driver(i), 0.9, 0);
    expect(asked.length / 400).toBeCloseTo(POTHOLE_MOODS.shaken.jeepney!, 1);
    asked.length = 0;
    const one = driver(7);
    for (let clock = 0; clock < 600; clock += 2) moods.jolted(life, one, 0.9, clock);
    expect(asked.length).toBeGreaterThan(5);
    for (const [i, [, , clock]] of asked.entries())
      if (i) expect(clock - asked[i - 1]![2]).toBeGreaterThanOrEqual(POTHOLE_MOODS.every);
  });
});

it('changes nothing for whoever drives through, wet or dry', () => {
  const ways = [1, 0.1].map((level) => {
    const f = street({ level });
    const cars = [f.vehicle(-20, 8), f.vehicle(-60, 10, { vehicle: 'jeepney', rank: 0.4 })];
    f.run(8);
    return cars.map(({ x, y, v }) => [x, y, v]);
  });
  expect(ways[0]).toEqual(ways[1]);
});
