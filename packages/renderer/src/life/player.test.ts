import type { VehicleType } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { PlayerPresence } from '../play/types';
import { EXTENT, metersPerUnit, tileToLngLat } from '../raster/geometry';
import { EMOJI } from './emoji';
import { LifeBuilder, LifeLine } from './geometry';
import { BODY_KIND, bodiesOverlap } from './occupancy';
import { Player, PLAYER } from './player';
import { LifeWorld, type Mover, type TileLife } from './simulate';
import { birdFixture, birdLngLat, birdPoint } from './testing/bird-fixture';
import { worldTiles } from './testing/scenarios';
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

/** Take everybody off a tile. */
function empty(life: TileLife) {
  life.movers.length = life.parked.length = life.stalls.length = life.gatherers.length = 0;
  life.flocks.length = 0;
  return life;
}

/** The world a step on, with the visitor in it; `cell` metres to a cell. */
function stepWorld(world: LifeWorld, player?: PlayerPresence, dt = 0.05, zoom = 19, cell = 0.3) {
  world.setEmojiView([zoom, 1, place(0, 0)]);
  world.step(
    dt,
    undefined,
    zoom,
    undefined,
    undefined,
    { rain: 0, minutes: 600 },
    cell,
    1.8,
    cell,
    // As the session does: nobody minds a bird.
    player?.kind === 'bird' ? undefined : player?.at,
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    player,
  );
}

/**
 * A straight road with a sidewalk 8 m south of it and rails 60 m south, and nobody on them. The
 * road can `bend` to the north in the middle, by so many degrees, and be `split` in two lines there.
 */
function street({
  width = 9,
  bend = 0,
  oneway = 0,
  split = false,
}: { width?: number; bend?: number; oneway?: 0 | 1; split?: boolean } = {}) {
  const b = new LifeBuilder();
  const far = (4096 - 2000) / pm;
  const slope = -Math.tan((bend * Math.PI) / 180);
  const road = [point(-2000 / pm, 0), point(0, 0), point(far, far * slope)];
  if (!bend) road.splice(1, 1);
  b.line(split ? road.slice(0, 2) : road, LifeLine.roadMid, width, undefined, oneway);
  b.line([point(-2000 / pm, 8), point(far, 8)], LifeLine.path, 2.5);
  b.line([point(-2000 / pm, 60), point(far, 60)], LifeLine.rail);
  if (split) b.line(road.slice(1), LifeLine.roadMid, width);
  const entry = { key: 'street', tile, life: b.finish() };
  const world = new LifeWorld(undefined, undefined, { enabled: false });
  world.sync([entry]);
  world.enableTaps();
  const life = empty(worldTiles(world).get('street')!);
  /** Someone on a line, `from` its first point. */
  const add = (line: number, x: number, y: number, speed: number, more = {}) => {
    const mover = {
      line,
      from: life.geo.starts[line]!,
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
  return {
    world,
    life,
    entry,
    step: (player?: PlayerPresence, dt?: number) => stepWorld(world, player, dt),
    car: (x: number) => add(0, x, 0, 8, { kind: 'vehicle', vehicle: 'car', v: 8 * pm }),
    /** From the east, `metres` before the middle of the road. */
    oncoming: (metres: number) => {
      const line = split ? 3 : 0,
        length = Math.hypot(1, slope);
      const x = metres / length,
        y = x * slope;
      return add(line, x, y, 8, {
        kind: 'vehicle',
        vehicle: 'car',
        v: 8 * pm,
        from: life.geo.starts[line + 1]! - 1,
        dir: -1,
        d: (far * length - metres) * pm,
        hx: -1 / length,
        hy: -slope / length,
      });
    },
    animal: (kind: 'dog' | 'cat', x: number, more = {}) => add(1, x, 8, 1, { kind, ...more }),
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

  it.each([
    ['person', 0],
    ['person', 1],
    ['car', 0],
    ['car', 1],
  ] as const)('goes round a %s just past a bend (one-way: %d)', (kind, oneway) => {
    const f = street({ bend: 5, oneway });
    const cars = [-60, -74, -88].map(f.car);
    drive(f, undefined, 0.1);
    const lane = laneOf(f.life, cars[0]!);
    const c = Math.cos(Math.PI / 36),
      s = -Math.sin(Math.PI / 36);
    const past = 15;
    drive(f, presence(past * c - lane * s, past * s + lane * c, { kind, heading: [c, s] }), 32);
    for (const car of cars) expect(metresAlong(car)).toBeGreaterThan(past + 8);
  });

  it('goes round a visitor just past the border of a tile', () => {
    // The lines of a tile run on a little into the next one.
    const road = () => {
      const b = new LifeBuilder();
      b.line(
        [-80, EXTENT + 80].map((x) => ({ x, y: 2000 })),
        LifeLine.roadMid,
        9,
      );
      return b.finish();
    };
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([
      { key: 'west', tile, life: road() },
      { key: 'east', tile: { ...tile, x: tile.x + 1 }, life: road() },
    ]);
    const [west, east] = ['west', 'east'].map((key) => empty(worldTiles(world).get(key)!));
    const cars = [60, 74, 88].map((before) => {
      const x = EXTENT - before * pm;
      const car = { ...street().car(0), x, d: x + 80 };
      west!.movers.push(car);
      return car;
    });
    stepWorld(world);
    const at = tileToLngLat(tile, { x: EXTENT + 12 * pm, y: west!.pose(cars[0]!).y });
    for (let t = 0; t < 30; t += 0.05) stepWorld(world, presence(0, 0, { at }));
    for (const car of cars) {
      expect(east!.movers).toContain(car);
      expect(car.x / pm).toBeGreaterThan(20);
    }
  });

  it('lets oncoming traffic by before it goes round them', () => {
    const f = street({ width: 7 });
    const cars = [-40, -52].map(f.car),
      others = [100, 112].map(f.oncoming);
    drive(f, undefined, 0.1);
    drive(f, presence(0, laneOf(f.life, cars[0]!), { kind: 'car' }), 40);
    // Nobody has turned back.
    for (const car of cars) expect(metresAlong(car)).toBeGreaterThan(20);
    for (const other of others) expect(metresAlong(other)).toBeLessThan(-20);
  });

  it('gives the road back to whoever it meets on it all the same', () => {
    // Round a bend and on another line: it doesn't see them come.
    const f = street({ width: 7, bend: 30, split: true });
    const cars = [-60, -72].map(f.car);
    for (const metres of [84, 96]) f.oncoming(metres);
    drive(f, undefined, 0.1);
    const player = presence(-20, laneOf(f.life, cars[0]!), { kind: 'car' });
    const stood = new Map<Mover, number>();
    for (let t = 0; t < 45; t += 0.05) {
      f.step(player);
      for (const m of f.life.movers) stood.set(m, m.v ? 0 : (stood.get(m) ?? 0) + 0.05);
      expect(Math.max(...stood.values())).toBeLessThan(20);
    }
  });

  /** A narrow road from the west that ends at one from north to south, and a vehicle on it. */
  function sideRoad(metres: number, vehicle: VehicleType) {
    const b = new LifeBuilder();
    b.line([point(-280, 0), point(0, 0)], LifeLine.roadMid, 6);
    b.line([point(0, -250), point(0, 0), point(0, 250)], LifeLine.roadMid, 6);
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'street', tile, life: b.finish() }]);
    const life = empty(worldTiles(world).get('street')!);
    const car = { ...street().car(0), vehicle, ...point(-metres, 0), d: (280 - metres) * pm };
    life.movers.push(car);
    return { world, life, car };
  }

  it('is about back in its lane where the road ends behind them', () => {
    // Still out on the wrong side, it would stand nose to nose with whoever turns in.
    const { world, life, car } = sideRoad(60, 'car');
    stepWorld(world);
    const player = presence(-30, laneOf(life, car));
    let out = 0,
      most = 0;
    for (let t = 0; t < 30 && car.line === 0; t += 0.05) {
      out = Math.abs(car.roadShift ?? 0);
      most = Math.max(most, out);
      stepWorld(world, player);
    }
    expect(car.line).toBe(1);
    expect(most).toBeGreaterThan(1.2);
    expect(out).toBeLessThan(0.6);
  });

  it('gets round a corner right behind them, though others wait there', () => {
    // It has no way back to its lane before the corner, and those it meets there have to back up.
    const { world, life, car } = sideRoad(40, 'jeepney');
    for (const y of [30, 44, 58, 72, 86])
      life.movers.push({
        ...car,
        vehicle: 'car',
        ...point(0, y),
        line: 1,
        from: life.geo.starts[1]! + 2,
        dir: -1,
        d: (250 - y) * pm,
        hx: 0,
        hy: -1,
      });
    stepWorld(world);
    const player = presence(-10, laneOf(life, car));
    const gone = () => (car.line === 1 ? Math.abs(car.y - point(0, 0).y) / pm : 0);
    let t = 0,
      met = 0;
    for (; t < 60 && gone() < 14; t += 0.05) {
      stepWorld(world, player);
      if (car.line === 1) met = Math.max(met, Math.abs(car.roadShift ?? 0));
    }
    expect(met).toBeGreaterThan(1);
    expect(t).toBeLessThan(45);
  });

  it.each([
    ['on the street there', false],
    ['round the bend', true],
  ])('turns the corner behind them though others drive away %s', (_, bend) => {
    const b = new LifeBuilder();
    if (bend) b.line([point(-280, 0), point(0, 0), point(0, 250)], LifeLine.roadMid, 6);
    else {
      b.line([point(-280, 0), point(0, 0)], LifeLine.roadMid, 6);
      b.line([point(0, -250), point(0, 0), point(0, 250)], LifeLine.roadMid, 6);
    }
    const world = new LifeWorld(undefined, undefined, { enabled: false });
    world.sync([{ key: 'street', tile, life: b.finish() }]);
    const life = empty(worldTiles(world).get('street')!);
    const car = { ...street().car(0), ...point(-60, 0), d: 220 * pm };
    // However far they are, seen from the corner they are right beside it.
    const away = [1, ...(bend ? [] : [-1])].flatMap((side) =>
      [15, 45, 75, 105, 135].map((y) => ({
        ...car,
        ...point(0, side * y),
        line: bend ? 0 : 1,
        from: life.geo.starts[bend ? 0 : 1]! + 1,
        dir: side as 1 | -1,
        d: y * pm,
        hx: 0,
        hy: side,
      })),
    );
    life.movers.push(car, ...away);
    stepWorld(world);
    const player = presence(-16, laneOf(life, car));
    let t = 0;
    for (; t < 60 && Math.abs(car.y - point(0, 0).y) < 10 * pm; t += 0.05) {
      // They never get to the end of the street.
      for (const one of away)
        if (one.d > 170 * pm) Object.assign(one, point(0, one.hy * 60), { d: 60 * pm });
      stepWorld(world, player);
    }
    expect(t).toBeLessThan(25);
  });

  it('comes back to its lane without a jump when they leave', () => {
    const f = street({ width: 7 });
    const car = f.car(-60);
    drive(f, undefined, 0.1);
    const lane = laneOf(f.life, car);
    const pullsOut = () => !!car.roadSteering && Math.abs(car.roadShift ?? 0) > 1.2;
    for (let t = 0; t < 30 && !pullsOut(); t += 0.05) f.step(presence(0, lane, { kind: 'car' }));
    let was = laneOf(f.life, car);
    expect(lane - was).toBeGreaterThan(1);
    for (let t = 0; t < 8; t += 0.05) {
      f.step();
      const now = laneOf(f.life, car);
      expect(Math.abs(now - was)).toBeLessThan(0.1);
      was = now;
    }
    expect(was).toBeCloseTo(lane, 0);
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

describe('dogs and cats', () => {
  // As close as someone plays, a cell is this small.
  const near = (f: Street, player: PlayerPresence) =>
    stepWorld(f.world, player, undefined, 20.2, 0.19);

  it('has a dog walk along, and sit down by them when they stop', () => {
    const f = street();
    const dog = f.animal('dog', 1.5);
    let x = 0;
    for (let t = 0; t < 8; t += 0.05) {
      const walking = t < 5;
      if (walking) x += 3 * 0.05;
      near(f, presence(x, 8.6, { speed: walking ? 3 : 0 }));
      expect(dog.pointerDog).toBeDefined();
    }
    expect(dog.pointerDog).toBe('sit');
    expect(Math.abs(metresAlong(dog) - x)).toBeLessThan(1.1);
  });

  it('has no dog wait at the bumper of their car', () => {
    const f = street();
    const dog = f.animal('dog', -4);
    for (let t = 0; t < 12; t += 0.05) near(f, presence(0, 6, { kind: 'car' }));
    expect(metresAlong(dog)).toBeGreaterThan(4);
  });

  it('has a cat run before their car reaches it', () => {
    const f = street();
    const { length } = VEHICLES.car;
    const cat = f.animal('cat', length / 2 + 1, { pause: 60 });
    for (let t = 0; t < 2; t += 0.05) near(f, presence(0, 8, { kind: 'car' }));
    expect(metresAlong(cat)).toBeGreaterThan(length / 2 + 4);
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

  it('keeps their arms up when the visitor waves again and again', () => {
    const f = street();
    for (const x of [1, 3, 5, 7]) f.walker(x, { pause: 60, idle: 'stand' });
    f.step(presence(0, 8));
    seen(f);
    let most = 0;
    for (let t = 0; t < 2; t += 0.05) {
      f.step(presence(0, 8, { calls: 1 + Math.floor(t / 0.4) }));
      const up = armsUp(f).length;
      expect(up).toBeGreaterThanOrEqual(most);
      most = up;
    }
    expect(most).toBe(PLAYER.wave.people);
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
    expect(hurried).toEqual(ahead.slice(0, 8));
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
    const none = [undefined, undefined, undefined, undefined, undefined, undefined] as const;
    step(3);
    expect(f.flock.perched).toBe(true);
    step(4);
    expect(f.flock.perched).toBe(stays);
  });
});
