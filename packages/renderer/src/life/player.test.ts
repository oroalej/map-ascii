import { describe, expect, it, vi } from 'vitest';
import type { PlayerPresence } from '../play/types';
import { metersPerUnit, tileToLngLat } from '../raster/geometry';
import { EMOJI } from './emoji';
import { LifeBuilder, LifeLine } from './geometry';
import { BODY_KIND, bodiesOverlap } from './occupancy';
import { Player, PLAYER } from './player';
import { LifeWorld, type Mover, type TileLife } from './simulate';
import { birdFixture, birdLngLat, birdPoint } from './testing/bird-fixture';
import { completeScenarioState, worldTiles } from './testing/scenarios';
import { VEHICLES } from './vehicles';

const tile = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(tile);
/** A place in metres from the middle of the road, x along it and y south. */
const point = (x: number, y: number) => ({ x: 2000 + x * pm, y: 2000 + y * pm });
const place = (x: number, y: number) => tileToLngLat(tile, point(x, y));

const presence = (x: number, y: number, more: Partial<PlayerPresence> = {}): PlayerPresence => ({
  kind: 'person',
  at: place(x, y),
  heading: [1, 0],
  speed: 0,
  calls: 0,
  ...more,
});

/** A straight road with a sidewalk 8 m south of it and rails 60 m south, and nobody on them. */
function street() {
  const b = new LifeBuilder();
  const end = 4096 / pm;
  b.line([point(-2000 / pm, 0), point(end - 2000 / pm, 0)], LifeLine.roadMid, 9);
  b.line([point(-2000 / pm, 8), point(end - 2000 / pm, 8)], LifeLine.path, 2.5);
  b.line([point(-2000 / pm, 60), point(end - 2000 / pm, 60)], LifeLine.rail);
  const entry = { key: 'street', tile, life: b.finish() };
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([entry]);
  world.enableTaps();
  const life = worldTiles(world).get('street')!;
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = 0;
  /** Someone on a line, `from` its first point. */
  const add = (line: number, x: number, y: number, speed: number, more = {}) => {
    const mover = {
      line,
      from: 2 * line,
      dir: 1,
      d: point(x, y).x,
      ...point(x, y),
      hx: 1,
      hy: 0,
      speed: speed * pm,
      paint: 0,
      lane: 0,
      pause: 0,
      rank: 0,
      ...more,
    } as Mover;
    life.movers.push(mover);
    return mover;
  };
  const step = (player?: PlayerPresence, dt = 0.05) => {
    world.setEmojiView([19, 1, place(0, 0)]);
    world.step(
      dt,
      undefined,
      19,
      undefined,
      undefined,
      { rain: 0, minutes: 600 },
      0.3,
      1.8,
      0.3,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      player,
    );
  };
  return {
    world,
    life,
    entry,
    step,
    car: (x: number) => add(0, x, 0, 8, { kind: 'vehicle', vehicle: 'car', v: 8 * pm }),
    train: (x: number) =>
      add(2, x, 60, 12, {
        kind: 'train',
        train: {
          cars: ['locomotive'],
          trail: [point(x - 20, 60).x, point(x, 60).y],
          edge: false,
          reverse: false,
          stopX: NaN,
          stopY: NaN,
        },
      }),
    walker: (x: number, more = {}) =>
      add(1, x, 8, 1.2, {
        kind: 'person',
        group: [
          { figure: 'adult', shirt: 3, umbrella: 0, canopy: 0, lateral: 0, back: 0, step: 0 },
        ],
        ...more,
      }),
  };
}
type Street = ReturnType<typeof street>;

/** The middle of the lane a car on the road drives in, m from the road's. */
const laneOf = (life: TileLife, car: Mover) => (life.pose(car).y - point(0, 0).y) / pm;
const metresAlong = (m: Mover) => (m.x - point(0, 0).x) / pm;

/** Step on, and hold that nobody jumps, brakes like a wall or runs into the visitor. */
function drive(f: Street, player: PlayerPresence | undefined, seconds: number, dt = 0.05) {
  const { tile: id, perMeter } = f.life;
  const body = player && new Player(player).body({ tile: id, perMeter });
  const before = new Map(f.life.movers.map((m) => [m, { ...f.life.pose(m), v: m.v ?? 0 }]));
  for (let t = 0; t < seconds; t += dt) {
    f.step(player, dt);
    for (const m of f.life.movers) {
      const was = before.get(m)!,
        now = { ...f.life.pose(m), v: m.v ?? 0 };
      expect(Math.hypot(now.x - was.x, now.y - was.y) / pm).toBeLessThan(1);
      if (m.kind === 'vehicle') expect((was.v - now.v) / pm / dt).toBeLessThan(8);
      if (body) for (const b of f.life.groundBodies(m)) expect(bodiesOverlap(b, body)).toBe(false);
      before.set(m, now);
    }
  }
}

describe('the room the visitor takes', () => {
  const life = { tile, perMeter: pm };

  it('is a person or a car, a little longer the faster they go', () => {
    const person = new Player(presence(10, 4)).body(life);
    expect(person.x).toBeCloseTo(point(10, 4).x / pm);
    expect(person.y).toBeCloseTo(point(10, 4).y / pm);
    expect(person).toMatchObject({ ...PLAYER.person, kind: BODY_KIND.human });
    const { length, width } = VEHICLES.car;
    const car = new Player(presence(10, 4, { kind: 'car', heading: [0, 1], speed: 10 })).body(life);
    expect(car).toMatchObject({ hx: 0, hy: 1, width });
    expect(car.length).toBeCloseTo(length + 10 * PLAYER.aheadS);
    // Its tail stays where it is.
    expect(car.y - car.length / 2).toBeCloseTo(point(10, 4).y / pm - length / 2);
    const back = new Player(presence(10, 4, { kind: 'car', speed: -2 })).body(life);
    expect(back.x + back.length / 2).toBeCloseTo(point(10, 4).x / pm + length / 2);
  });

  it('becomes fixed ground once they have stayed, until they move on', () => {
    const player = new Player(presence(0, 0));
    for (let t = 0; t < PLAYER.patienceS; t++) player.update(presence(0.1 * (t % 2), 0), 1);
    expect(player.settled).toBe(true);
    expect(player.body(life).kind).toBe(BODY_KIND.fixed);
    player.update(presence(2, 0), 1);
    expect(player.settled).toBe(false);
    expect(player.body(life).kind).toBe(BODY_KIND.human);
  });

  it('is none for a bird', () => {
    const f = street();
    const car = f.car(-30);
    drive(f, undefined, 0.1);
    const lane = laneOf(f.life, car);
    const bird = presence(0, lane, { kind: 'bird', calls: 0 });
    for (let t = 0; t < 6; t += 0.05) f.step({ ...bird, calls: Math.floor(t) });
    expect(metresAlong(car)).toBeGreaterThan(10);
  });
});

describe('traffic and the visitor', () => {
  it.each(['person', 'car'] as const)('stops short of a %s and goes on once they leave', (kind) => {
    const f = street();
    const car = f.car(-60);
    drive(f, undefined, 0.1);
    const player = presence(0, laneOf(f.life, car), { kind });
    // It would have been there within 7 s; the visitor walks about, so nobody goes round them.
    for (let t = 0; t < 12; t += 2)
      drive(f, { ...player, at: place(t % 4 ? 1.2 : 0, laneOf(f.life, car)) }, 2);
    expect(car.v).toBeLessThan(0.5 * pm);
    expect(metresAlong(car)).toBeGreaterThan(-25);
    expect(metresAlong(car)).toBeLessThan(-5);
    drive(f, undefined, 8);
    expect(metresAlong(car)).toBeGreaterThan(20);
  });

  it.each(['person', 'car'] as const)('goes round a %s who stays in the lane', (kind) => {
    const f = street();
    const cars = [-60, -72, -84].map(f.car);
    drive(f, undefined, 0.1);
    const lane = laneOf(f.life, cars[0]!);
    const player = presence(0, lane, { kind });
    drive(f, player, 40);
    for (const car of cars) {
      expect(metresAlong(car)).toBeGreaterThan(20);
      expect(laneOf(f.life, car)).toBeCloseTo(lane, 0);
    }
  });

  it('frees whoever the visitor walked into', () => {
    const f = street();
    const car = f.car(-1),
      walker = f.walker(-1);
    drive(f, undefined, 0.1);
    const on = (m: Mover) => place(metresAlong(m), (f.life.pose(m).y - point(0, 0).y) / pm);
    const player = presence(0, 0, { kind: 'car' });
    for (const [mover, at] of [
      [car, on(car)],
      [walker, on(walker)],
    ] as const) {
      const from = metresAlong(mover);
      for (let t = 0; t < 12; t += 0.05) f.step({ ...player, at });
      expect(metresAlong(mover) - from).toBeGreaterThan(4);
    }
  });

  it.each([
    ['person', 8],
    ['person', 8.6],
    ['car', 8],
  ] as const)('lets people walk past a %s on a narrow sidewalk (%d m)', (kind, y) => {
    const f = street();
    const walkers = [-8, -12].map((x) => f.walker(x));
    drive(f, presence(0, y, { kind }), 18, 0.1);
    for (const walker of walkers) expect(metresAlong(walker)).toBeGreaterThan(3);
  });

  it('rolls on over rails, and off the map', () => {
    const f = street();
    const train = f.train(-60);
    const car = f.car(-60);
    const at: [number, number] = [0, 0];
    for (let t = 0; t < 8; t += 0.05) f.step(presence(0, 60, { kind: 'car' }));
    expect(metresAlong(train)).toBeGreaterThan(20);
    f.step({ ...presence(0, 0), at });
    f.world.sync([]);
    f.step({ ...presence(0, 0), at, calls: 1 });
    f.world.sync([f.entry]);
    f.step({ ...presence(0, 0), calls: 2 });
    expect(metresAlong(car)).toBeGreaterThan(-20);
  });
});

describe('a wave and a horn', () => {
  const seen = (f: Street) => f.world.visible(19, 1, place(0, 0));
  const armsUp = (f: Street) =>
    seen(f).filter((a) => a.people?.some(({ pose }) => pose === 'hail'));
  const mood = (f: Street, m: object) => f.world.emojiMemory.cue(m)?.mood;

  it('counts from the first presence, and again after a restart', () => {
    const player = new Player(presence(0, 0, { calls: 5 }));
    const calls = [5, 6, 6, 0, 1, 2].map((n) => player.update(presence(0, 0, { calls: n }), 0.1));
    expect(calls).toEqual([false, true, false, false, true, true]);
  });

  it('makes the nearest few people stop and wave back, one after the other', () => {
    const f = street();
    const near = [1, 3, 5, 7, 9].map((x) => f.walker(x, { pause: 20, idle: 'stand' }));
    const far = f.walker(14, { pause: 20 });
    f.step(presence(0, 8));
    seen(f);
    const waves = new Map<Mover, number>();
    for (let t = 0; t < 2; t += 0.05) {
      f.step(presence(0, 8, { calls: 1 }));
      for (const m of [...near, far]) if (mood(f, m) === 'wave' && !waves.has(m)) waves.set(m, t);
      if (t > 1.5) expect(armsUp(f)).toHaveLength(PLAYER.wave.people);
    }
    expect([...waves.keys()]).toEqual(near.slice(0, PLAYER.wave.people));
    expect(new Set(waves.values()).size).toBe(PLAYER.wave.people);
    for (let t = 0; t < 3; t += 0.05) f.step(presence(0, 8, { calls: 1 }));
    expect(armsUp(f)).toHaveLength(0);
  });

  it('hurries only the people ahead of a horn', () => {
    const f = street();
    const ahead = Array.from({ length: 10 }, (_, i) => f.walker(4 + i * 2.2, { pause: 20 }));
    const behind = f.walker(-4, { pause: 20 }),
      far = f.walker(30, { pause: 20 });
    const car = presence(0, 7, { kind: 'car' });
    f.step(car);
    seen(f);
    f.step({ ...car, calls: 1 });
    f.step({ ...car, calls: 1 });
    const hurried = f.life.movers.filter((m) => m.pause === 0);
    expect(hurried).toEqual(ahead.slice(0, PLAYER.horn.people));
    // Only so many emoji show at once (emoji.ts).
    expect(ahead.map((m) => mood(f, m)).filter((m) => m === 'rushing')).toHaveLength(
      EMOJI.capacity,
    );
    for (const m of [behind, far]) expect(m.pause).toBeGreaterThan(15);
  });

  it.each([
    ['car', 10, false],
    ['car', 14, true],
    ['person', 10, true],
  ] as const)('of a %s %d m from a perched flock leaves it there: %s', (kind, metres, stays) => {
    const f = birdFixture();
    Object.assign(f.flock, birdPoint(50, 0), { perched: true, perch: 0 });
    const player = { kind, at: birdLngLat(50 - metres, 0), heading: [1, 0], speed: 0 } as const;
    const step = (calls: number) =>
      f.world.step(0.05, undefined, 19, undefined, undefined, { rain: 0 }, 0.3, 1.8, 0.3, ...none, {
        ...player,
        calls,
      });
    const none = [undefined, undefined, undefined, undefined, undefined] as const;
    step(3);
    expect(f.flock.perched).toBe(true);
    step(4);
    expect(f.flock.perched).toBe(stays);
  });
});

it('changes nothing while nobody plays', () => {
  const run = (...last: [player?: undefined]) => {
    const f = street();
    const step = vi.spyOn(f.world, 'step');
    f.car(-20);
    f.walker(3);
    for (let i = 0; i < 40; i++)
      f.world.step(
        0.05,
        undefined,
        19,
        undefined,
        undefined,
        { rain: 0 },
        0.3,
        1.8,
        0.3,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        ...last,
      );
    expect(step.mock.calls[0]).toHaveLength(14 + last.length);
    return completeScenarioState(f.world);
  };
  expect(run(undefined)).toEqual(run());
});
