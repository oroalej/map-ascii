import { describe, expect, it } from 'vitest';
import { bodiesOverlap, pointInside, PolygonIndex, type Polygon } from '../life/occupancy';
import { VEHICLES } from '../life/vehicles';
import { bodyOf, createAvatar, isFree, perch, PLAY, settle, stepAvatar, takeOff } from './avatar';
import { NO_STEER, type Avatar, type PlayNeighbor, type PlaySteer, type PlayWorld } from './types';

const box = (x0: number, y0: number, x1: number, y1: number): Polygon => [
  [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
    { x: x0, y: y0 },
  ],
];

type Scene = {
  solid?: Polygon[];
  /** Water, and what crosses it. */
  water?: Polygon[];
  bridges?: Polygon[];
  /** Where not given, all of it is street. */
  streets?: Polygon[];
  neighbors?: PlayNeighbor[];
  bounds?: PlayWorld['bounds'];
  lanes?: ReturnType<PlayWorld['ground']['nearestLane']>[];
};
type Lane = NonNullable<ReturnType<PlayWorld['ground']['nearestLane']>>;

function worldOf(scene: Scene = {}): PlayWorld {
  const { solid = [], water = [], bridges = [], streets, neighbors = [], lanes = [] } = scene;
  const walls = new PolygonIndex();
  for (const polygon of solid) walls.add(polygon);
  const within = (x: number, y: number, polygons: Polygon[]) =>
    polygons.some((polygon) => pointInside({ x, y }, polygon));
  const sinks = ({ x, y }: { x: number; y: number }) =>
    within(x, y, water) && !within(x, y, bridges);
  return {
    ground: {
      ready: () => true,
      blocked: (body) => walls.hits([body]) || sinks(body),
      onStreet: ({ x, y }) => !streets || within(x, y, streets),
      nearestLane: (at, reach) =>
        lanes
          .filter((lane) => !!lane && Math.hypot(lane.x - at.x, lane.y - at.y) < reach)
          .sort(
            (a, b) => Math.hypot(a!.x - at.x, a!.y - at.y) - Math.hypot(b!.x - at.x, b!.y - at.y),
          )[0],
    },
    neighbors,
    bounds: scene.bounds ?? { x0: -1000, y0: -1000, x1: 1000, y1: 1000 },
  };
}

const someone = (
  kind: PlayNeighbor['kind'],
  x: number,
  y: number,
  size = kind === 'vehicle' ? { length: 4.4, width: 1.8 } : { length: 0.9, width: 1 },
): PlayNeighbor => ({ kind, body: { x, y, hx: 1, hy: 0, ...size } });

/** Streets of 8 m, as lines of places, with a lane each way; and maybe walls along their curbs. */
function streetsOf(lines: (readonly [number, number])[][], walled = false): PlayWorld {
  const strips = lines.flatMap((line) =>
    line.slice(1).map(([x1, y1], i) => {
      const [x, y] = line[i]!;
      const length = Math.hypot(x1 - x, y1 - y);
      return { x, y, hx: (x1 - x) / length, hy: (y1 - y) / length, length };
    }),
  );
  type At = { x: number; y: number };
  const nearest = ({ x, y, hx, hy, length }: (typeof strips)[number], at: At, right = 0) => {
    const [x0, y0] = [x - hy * right, y + hx * right];
    const along = Math.min(length, Math.max(0, (at.x - x0) * hx + (at.y - y0) * hy));
    return { x: x0 + hx * along, y: y0 + hy * along };
  };
  const apart = (a: At, b: At) => Math.hypot(a.x - b.x, a.y - b.y);
  const near = (at: At, within: number) =>
    strips.some((strip) => apart(nearest(strip, at), at) <= within);
  const world = worldOf();
  world.ground.onStreet = (at) => near(at, 4);
  world.ground.nearestLane = (at, within) => {
    let best: Lane | undefined;
    for (const strip of strips)
      for (const way of [1, -1]) {
        const lane = { ...nearest(strip, at, way * 2), hx: strip.hx * way, hy: strip.hy * way };
        if (apart(lane, at) < (best ? apart(best, at) : within)) best = lane;
      }
    return best;
  };
  if (walled)
    world.ground.blocked = ({ x, y, hx, hy, length, width }) =>
      [-0.5, 0, 0.5].some((i) =>
        [-0.5, 0.5].some(
          (j) =>
            !near(
              { x: x + hx * i * length - hy * j * width, y: y + hy * i * length + hx * j * width },
              5,
            ),
        ),
      );
  return world;
}

/** Someone who faces so many degrees counterclockwise from the east. */
const facing = (kind: Avatar['kind'], degrees: number, x = 0, y = 0) =>
  createAvatar(kind, {
    x,
    y,
    hx: Math.cos((degrees * Math.PI) / 180),
    hy: -Math.sin((degrees * Math.PI) / 180),
  });
const face = (avatar: Avatar, degrees: number) => {
  const { hx, hy } = facing(avatar.kind, degrees);
  Object.assign(avatar, { hx, hy });
};

const keys = (x: number, y: number, fast = false): PlaySteer => ({ x, y, by: 'wheel', fast });
const AHEAD = keys(0, 1);
const RUN = keys(0, 1, true);
/** A car's pad, pushed so many degrees to the right of straight up. */
const pad = (degrees: number, fast = false): PlaySteer => ({
  x: Math.sin((degrees * Math.PI) / 180),
  y: Math.cos((degrees * Math.PI) / 180),
  by: 'aim',
  fast,
});
const UP = pad(0);
/** The pad of someone who keeps it to a place on the map while the car turns; as for `facing`. */
const toward = (degrees: number) => (_: number, car: Avatar) => pad(headingOf(car) - degrees);

/** Play on, and count the frames that ended in a wall or in someone they weren't in before. */
function run(
  avatar: Avatar,
  steer: PlaySteer | ((s: number, avatar: Avatar) => PlaySteer),
  world: PlayWorld,
  seconds: number,
  fps = 60,
) {
  let hits = 0;
  const inSomeone = () =>
    world.neighbors.filter(
      ({ kind, body }) =>
        (avatar.kind === 'car' || kind === 'vehicle') && bodiesOverlap(bodyOf(avatar), body, 0),
    ).length;
  for (let i = 0; i < Math.round(seconds * fps); i++) {
    const before = inSomeone();
    stepAvatar(
      avatar,
      typeof steer === 'function' ? steer(i / fps, avatar) : steer,
      world,
      1 / fps,
    );
    if (world.ground.blocked(bodyOf(avatar)) || inSomeone() > before) hits++;
  }
  return hits;
}
const headingOf = ({ hx, hy }: Avatar) => (Math.atan2(-hy, hx) * 180) / Math.PI;

describe('a person', () => {
  const person = (x = 0, y = 0) => createAvatar('person', { x, y });

  it('walks the way they face, runs, and steps back slowly without turning', () => {
    const open = worldOf();
    const [walking, running, back] = [person(), person(), person()];
    run(walking, AHEAD, open, 3);
    run(running, RUN, open, 3);
    run(back, keys(0, -1, true), open, 3);
    expect(walking.x).toBeGreaterThan(8.5);
    expect(walking.y).toBe(0);
    expect(walking.walked).toBeCloseTo(walking.x);
    expect(running.speed).toBe(PLAY.person.run);
    expect(back.speed).toBe(-PLAY.person.back);
    expect(back.x).toBeCloseTo(-3 * PLAY.person.back, 0);
    for (const who of [walking, running, back]) expect(headingOf(who)).toBeCloseTo(0);
  });

  it('starts and stops within a third of a second', () => {
    const open = worldOf();
    const walker = person();
    run(walker, RUN, open, 1 / 3);
    expect(walker.speed).toBe(PLAY.person.run);
    run(walker, NO_STEER, open, 1 / 3);
    expect(walker.speed).toBe(0);
  });

  it('turns to the side they are told, on the spot too, and only a little for a tap', () => {
    const open = worldOf();
    for (const [side, up] of [
      [1, 0],
      [-1, 0],
      [1, 1],
      [-0.5, 0],
    ] as const) {
      const walker = person();
      run(walker, keys(side, up), open, 1);
      const turned = -headingOf(walker) / side;
      // It takes a moment to get to that.
      expect(turned).toBeGreaterThan(125);
      expect(turned).toBeLessThan(150);
      expect(walker.walked > 0).toBe(up > 0);
      run(walker, NO_STEER, open, 0.2);
      const { hx, hy } = walker;
      run(walker, NO_STEER, open, 1);
      expect(walker).toMatchObject({ hx, hy, speed: 0, wheel: 0 });
    }
    const tapped = person();
    run(tapped, keys(1, 0), open, 0.08);
    run(tapped, NO_STEER, open, 0.5);
    expect(-headingOf(tapped)).toBeGreaterThan(1);
    expect(-headingOf(tapped)).toBeLessThan(6);
  });

  it('never turns by itself, whatever is in the way', () => {
    const world = worldOf({
      solid: [
        box(5, -20, 6, 20),
        [[...box(-9, 4, 9, 9)[0]!.map(({ x, y }) => ({ x, y: y + x / 3 }))]],
      ],
      neighbors: [someone('vehicle', 2, -5)],
    });
    for (let degrees = 0; degrees < 360; degrees += 15)
      for (const steer of [RUN, keys(0, -1)]) {
        const walker = facing('person', degrees);
        const { hx, hy } = walker;
        expect(run(walker, steer, world, 4)).toBe(0);
        expect(walker).toMatchObject({ hx, hy });
      }
  });

  it.each([10, 30, 45, 60, 75])('slides along a wall met at %d degrees', (degrees) => {
    const along = {
      x: Math.cos((degrees * Math.PI) / 180),
      y: Math.sin((degrees * Math.PI) / 180),
    };
    const at = (far: number, deep: number) => ({
      x: 3 + along.x * far + along.y * deep,
      y: along.y * far - along.x * deep,
    });
    const wall = [[at(-90, 0), at(90, 0), at(90, 5), at(-90, 5), at(-90, 0)]];
    const world = worldOf({ solid: [wall] });
    const walker = person(0, 1);
    expect(isFree(walker, world)).toBe(true);
    expect(run(walker, AHEAD, world, 2)).toBe(0);
    const { x, y } = walker;
    run(walker, AHEAD, world, 2);
    const gone = Math.hypot(walker.x - x, walker.y - y);
    expect(gone).toBeGreaterThan(2 * PLAY.person.walk * along.x * 0.95);
    expect(gone).toBeLessThan(2 * PLAY.person.walk * along.x + 0.4);
  });

  it('stops at a wall right ahead, and in a corner', () => {
    const world = worldOf({ solid: [box(5, -20, 6, 20), box(-20, 5, 20, 6)] });
    const walker = person();
    expect(run(walker, RUN, world, 3)).toBe(0);
    expect(walker.x).toBeCloseTo(4.75, 1);
    expect(walker.y).toBeCloseTo(0);
    expect(walker.speed).toBe(0);
    face(walker, -45);
    run(walker, AHEAD, world, 4);
    expect(walker.y).toBeCloseTo(4.75, 1);
    face(walker, 180);
    run(walker, AHEAD, world, 1);
    expect(walker.x).toBeLessThan(2.5);
  });

  it('steps aside for the corner of a house and into a narrow alley', () => {
    const corner = worldOf({ solid: [box(3, -10, 8, 0.05)] });
    const passing = person();
    expect(run(passing, AHEAD, corner, 4)).toBe(0);
    expect(passing.x).toBeGreaterThan(9);

    const alley = worldOf({ solid: [box(3, -10, 20, -0.4), box(3, 0.4, 20, 10)] });
    const entering = person(0, 0.3);
    expect(run(entering, AHEAD, alley, 4)).toBe(0);
    expect(entering.x).toBeGreaterThan(9);
  });

  it('crosses a canal on its bridge only', () => {
    const world = worldOf({ water: [box(5, -50, 9, 50)], bridges: [box(4, 10, 10, 13)] });
    const [stopped, crossing] = [person(), person(0, 11.5)];
    expect(run(stopped, AHEAD, world, 5)).toBe(0);
    expect(stopped.x).toBeLessThan(5);
    expect(run(crossing, AHEAD, world, 5)).toBe(0);
    expect(crossing.x).toBeGreaterThan(12);
  });

  it('walks out of a building they are in, but not back into it from its wall', () => {
    const world = worldOf({ solid: [box(0, -10, 20, 10)] });
    const inside = facing('person', 180, 8, 0);
    run(inside, AHEAD, world, 5);
    expect(inside.x).toBeLessThan(-0.25);
    expect(isFree(inside, world)).toBe(true);

    const inTheWall = person(0.4, 0);
    run(inTheWall, AHEAD, world, 3);
    expect(inTheWall.x).toBeCloseTo(0.4, 1);
    run(inTheWall, keys(0, -1), world, 1);
    expect(isFree(inTheWall, world)).toBe(true);
  });

  it('walks through people but around vehicles, and out of one that drove into them', () => {
    const past = person();
    run(past, AHEAD, worldOf({ neighbors: [someone('person', 4, 0)] }), 3);
    expect(past.x).toBeGreaterThan(8);

    const world = worldOf({ neighbors: [someone('vehicle', 6, 0)] });
    const stopped = person();
    expect(run(stopped, AHEAD, world, 3)).toBe(0);
    expect(stopped.x).toBeCloseTo(3.55, 1);

    for (const way of [0, 90, 180, 270]) {
      const hit = facing('person', way, way === 0 ? 7 : 5, way === 270 ? 0.4 : -0.4);
      run(hit, AHEAD, world, 3);
      expect(bodiesOverlap(bodyOf(hit), world.neighbors[0]!.body, 0)).toBe(false);
    }
  });

  it('stays inside the city, and moves along its edge', () => {
    const walker = facing('person', 30);
    run(walker, AHEAD, worldOf({ bounds: { x0: -5, y0: -50, x1: 5, y1: 50 } }), 6);
    expect(walker.x).toBeLessThanOrEqual(5);
    expect(walker.y).toBeLessThan(-7);
  });
});

describe('a car with a wheel', () => {
  const car = (x = 0, y = 0, hx = 1, hy = 0) => createAvatar('car', { x, y, hx, hy });
  const GAS = AHEAD;
  const BACK = keys(0, -1);

  it('speeds up, coasts down gently, brakes and only then reverses', () => {
    const open = worldOf();
    const driver = car();
    run(driver, GAS, open, 4);
    expect(driver.speed).toBe(PLAY.car.speed);
    run(driver, keys(0, 1, true), open, 2);
    expect(driver.speed).toBe(PLAY.car.fast);
    run(driver, keys(0, 0), open, 1);
    expect(driver.speed).toBeCloseTo(PLAY.car.fast - PLAY.car.coast);
    expect(driver.braking).toBe(false);
    run(driver, BACK, open, 0.5);
    expect(driver.braking).toBe(true);
    expect(driver.speed).toBeGreaterThan(10);
    run(driver, BACK, open, 4);
    expect(driver.speed).toBe(-PLAY.car.reverse);
    expect(driver.braking).toBe(false);
  });

  it('turns tighter when it is slow, never on the spot, and straightens by itself', () => {
    const open = worldOf();
    const parked = car();
    run(parked, keys(1, 0), open, 1);
    expect(parked.wheel).toBe(1);
    expect(parked).toMatchObject({ x: 0, y: 0, hx: 1, hy: 0 });
    run(parked, keys(0, 0), open, 1);
    expect(parked.wheel).toBe(0);

    /** Meters that a quarter turn to the right takes. */
    const quarter = (speed: number) => {
      const driver = { ...car(), speed };
      for (let i = 0; i < 600 && headingOf(driver) > -90; i++)
        stepAvatar(driver, keys(1, speed > 5 ? 1 : 0.4), open, 1 / 60);
      expect(driver.y).toBeGreaterThan(0);
      return driver.walked;
    };
    expect(quarter(14)).toBeGreaterThan(1.5 * quarter(2));
  });

  it('turns no wider when it lets go of the gas than when it keeps it', () => {
    const quarter = (gas: number) => {
      const driver = { ...car(), speed: PLAY.car.speed };
      for (let i = 0; i < 600 && headingOf(driver) > -90; i++)
        stepAvatar(driver, keys(1, gas), worldOf(), 1 / 60);
      return driver;
    };
    const [kept, released] = [quarter(1), quarter(0)];
    expect(released.x).toBeLessThanOrEqual(kept.x);
    expect(released.y).toBeLessThanOrEqual(kept.y);
  });

  it.each([10, 30, 120])('never gets past a thin wall at %d frames a second', (fps) => {
    const world = worldOf({ solid: [box(60, -50, 60.05, 50)] });
    const driver = car();
    expect(run(driver, keys(0, 1, true), world, 8, fps)).toBe(0);
    expect(driver.x + bodyOf(driver).length / 2).toBeCloseTo(60, 1);
    expect(driver.speed).toBe(0);
    run(driver, keys(1, -1), world, 3, fps);
    expect(driver.x).toBeLessThan(53);
    expect(run(driver, GAS, world, 2, fps)).toBe(0);
  });

  it.each([10, 25, 40])('glides along a wall that it meets at %d degrees', (degrees) => {
    const angle = (-degrees * Math.PI) / 180;
    const world = worldOf({ solid: [box(-100, -10, 300, 0)] });
    const driver = car(0, 5, Math.cos(angle), Math.sin(angle));
    expect(run(driver, GAS, world, 5)).toBe(0);
    expect(driver.x).toBeGreaterThan(40);
    expect(Math.abs(headingOf(driver))).toBeLessThan(3);
  });

  it('gets away from a wall right beside it, forward and back, and drives along it', () => {
    const world = worldOf({ solid: [box(-100, -10, 300, 0)] });
    const beside = () => car(0, 0.91);
    const away = beside();
    expect(run(away, keys(1, 1), world, 2)).toBe(0);
    expect(away.y).toBeGreaterThan(5);
    const back = beside();
    expect(run(back, keys(1, -1), world, 4)).toBe(0);
    expect(back.y).toBeGreaterThan(3);
    const along = beside();
    expect(run(along, keys(-1, 1), world, 3)).toBe(0);
    expect(along.x).toBeGreaterThan(15);
  });

  it('drives slowly off the street', () => {
    const world = worldOf({ streets: [box(-10, -5, 30, 5)] });
    const driver = car();
    run(driver, GAS, world, 2.5);
    expect(driver.speed).toBe(PLAY.car.speed);
    run(driver, GAS, world, 3);
    expect(driver.speed).toBe(PLAY.car.offStreet);
  });

  it.each([30, 60, 144])('brakes smoothly for someone ahead at %d frames a second', (fps) => {
    const world = worldOf({ neighbors: [someone('person', 70, 0.3)] });
    const driver = car();
    let hardest = 0,
      lights = 0;
    for (let i = 0; i < 9 * fps; i++) {
      const { speed } = driver;
      expect(run(driver, GAS, world, 1 / fps, fps)).toBe(0);
      if (driver.speed > 1) hardest = Math.max(hardest, (speed - driver.speed) * fps);
      if (driver.braking) lights++;
    }
    expect(driver.speed).toBe(0);
    expect(driver.braking).toBe(true);
    expect(lights).toBeGreaterThan(fps);
    // No harder than with the pedal.
    expect(hardest).toBeLessThanOrEqual(PLAY.car.brake);
    const front = driver.x + 2.2;
    expect(front).toBeGreaterThan(67);
    expect(front).toBeLessThan(69);
    run(driver, BACK, world, 1);
    expect(driver.x + 2.2).toBeLessThan(front - 1);
  });

  describe('stopped right behind someone', () => {
    const STREET = [box(-100, -20, 300, -6), box(-100, 2, 300, 20)];
    const ALLEY = [box(-100, -20, 300, -1.5), box(-100, 1.5, 300, 20)];
    /** Drives up to a bus, maybe with a car so far behind, and counts how often it backs up. */
    const queue = (solid: Polygon[], behind?: number) => {
      const neighbors = [someone('vehicle', 20, 0, VEHICLES.bus)];
      const world = worldOf({ solid, neighbors });
      const driver = car();
      run(driver, GAS, world, 5);
      expect(driver.speed).toBe(0);
      if (behind !== undefined) neighbors.push(someone('vehicle', driver.x - 4.4 - behind, 0));
      const { x } = driver;
      let backs = 0;
      const pullOut = (seconds: number) => {
        for (let i = 0; i < seconds * 60; i++) {
          const before = driver.speed;
          expect(run(driver, driver.y < -2.5 ? GAS : keys(-1, 1), world, 1 / 60)).toBe(0);
          if (before >= 0 && driver.speed < 0) backs++;
        }
        return { backs, on: driver.x - x };
      };
      return { driver, pullOut };
    };

    it.each([
      ['nobody', undefined],
      ['a car 3.5 m', 3.5],
    ])('makes room to pull out, with %s behind it', (_, behind) => {
      const { backs, on } = queue(STREET, behind).pullOut(8);
      expect(backs).toBe(1);
      expect(on).toBeGreaterThan(30);
    });

    it.each([0.5, 1.2, 2.5])('stays where it is, with a car %d m behind it', (behind) => {
      const { driver, pullOut } = queue(STREET, behind);
      expect(pullOut(8)).toEqual({ backs: 0, on: 0 });
      expect(driver.speed).toBe(0);
    });

    it('tries that once where there is no way past, and again when it is told again', () => {
      const { driver, pullOut } = queue(ALLEY);
      expect(pullOut(12).backs).toBe(1);
      expect(driver.speed).toBe(0);
      run(driver, GAS, worldOf(), 0.1);
      expect(pullOut(4).backs).toBe(2);
    });

    it('gives up when someone comes up behind it meanwhile', () => {
      const neighbors = [someone('vehicle', 20, 0), someone('person', -30, 0)];
      const world = worldOf({ neighbors });
      const driver = car();
      run(driver, GAS, world, 5);
      run(driver, keys(-1, 1), world, 0.6);
      expect(driver.speed).toBeLessThan(0);
      neighbors[1] = someone('person', driver.x - 3.9, 0);
      expect(run(driver, keys(-1, 1), world, 1.5)).toBe(0);
      expect(driver.speed).toBe(0);
      // The way ahead opens, and it goes on without being told again.
      neighbors.shift();
      run(driver, keys(-1, 1), world, 1);
      expect(driver.speed).toBeGreaterThan(3);
    });
  });

  it('stops in time even for someone who steps right in front of it', () => {
    const neighbors = [someone('animal', 0, 30)];
    const world = worldOf({ neighbors });
    const driver = car();
    run(driver, GAS, world, 3);
    neighbors[0] = someone('animal', driver.x + 5, 0);
    expect(run(driver, GAS, world, 2)).toBe(0);
    expect(driver.speed).toBe(0);
  });

  it('passes close by a parked car without braking', () => {
    const driver = car();
    run(driver, GAS, worldOf({ neighbors: [someone('vehicle', 40, 2)] }), 6);
    expect(driver.speed).toBe(PLAY.car.speed);
    expect(driver.x).toBeGreaterThan(60);
  });

  it('follows a slower vehicle without flickering brake lights', () => {
    const neighbors = [someone('vehicle', 25, 0)];
    const world = worldOf({ neighbors });
    const driver = car();
    let lights = 0;
    for (let i = 0; i < 600; i++) {
      // Others are seen where they were drawn last, some 15 times a second.
      if (i % 4 === 0) neighbors[0]!.body.x += (8 * 4) / 60;
      expect(run(driver, GAS, world, 1 / 60)).toBe(0);
      if (i > 300 && driver.braking) lights++;
    }
    expect(driver.speed).toBeCloseTo(8, 0);
    expect(lights).toBe(0);
  });

  it('is neither moved nor trapped by those who walk into it', () => {
    const inFront = worldOf({ neighbors: [someone('person', 2.3, 0)] });
    const driver = car();
    run(driver, keys(0, 0), inFront, 1);
    expect(driver).toMatchObject({ x: 0, y: 0, speed: 0 });
    run(driver, GAS, inFront, 1);
    expect(driver.x).toBeCloseTo(0);
    run(driver, BACK, inFront, 2);
    expect(driver.x).toBeLessThan(-4);

    const bothEnds = worldOf({
      neighbors: [someone('person', 2.3, 0), someone('person', -2.3, 0)],
    });
    const between = car();
    run(between, GAS, bothEnds, 5);
    expect(between.x).toBeGreaterThan(0.4);

    const beside = car();
    run(beside, GAS, worldOf({ neighbors: [someone('person', 0.5, 1.2)] }), 3);
    expect(beside.x).toBeGreaterThan(20);
  });

  it('gets out of a building it stands in', () => {
    const world = worldOf({ solid: [box(-3, -20, 40, 20)] });
    const driver = car();
    run(driver, BACK, world, 4);
    expect(isFree(driver, world)).toBe(true);
  });

  it('asks nothing of the map while it stands and nobody drives', () => {
    const world = worldOf();
    world.ground.blocked = () => {
      throw new Error('asked');
    };
    const walker = createAvatar('person', { x: 0, y: 0 });
    for (const avatar of [car(), walker])
      expect(() => stepAvatar(avatar, NO_STEER, world, 1 / 60)).not.toThrow();
    expect(() => stepAvatar(car(), GAS, world, 1 / 60)).toThrow('asked');
  });
});

describe('a car that is told where to go', () => {
  const car = (x = 0, y = 0, hx = 1, hy = 0) => createAvatar('car', { x, y, hx, hy });
  /** On its way north, 50 m before a crossing or a bend, in the right lane. */
  const northward = () => car(2, 50, 0, -1);
  const bend = (radius: number, side: number) => {
    const line: [number, number][] = [[0, 60]];
    for (let turned = 0; turned <= 90; turned += 10) {
      const angle = (turned * Math.PI) / 180;
      line.push([side * radius * (1 - Math.cos(angle)), -radius * Math.sin(angle)]);
    }
    return [...line, [side * 300, -radius] as [number, number]];
  };
  const CROSSING: [number, number][][] = [
    [
      [0, 60],
      [0, -300],
    ],
    [
      [-300, 0],
      [300, 0],
    ],
  ];

  it.each([0, 45, 90, 270])('turns to %d degrees and goes there', (degrees) => {
    const open = worldOf();
    const driver = car();
    run(driver, toward(degrees), open, 7);
    const { x, y } = driver;
    expect(driver.speed).toBeGreaterThan(12);
    run(driver, toward(degrees), open, 1);
    expect(driver.x - x).toBeCloseTo(Math.cos((degrees * Math.PI) / 180) * 14, 0);
    expect(y - driver.y).toBeCloseTo(Math.sin((degrees * Math.PI) / 180) * 14, 0);
  });

  it('goes exactly straight on where nothing bends', () => {
    for (const degrees of [0, 37, 200]) {
      const driver = facing('car', degrees);
      const { hx, hy } = driver;
      run(driver, UP, worldOf({ streets: [] }), 20);
      expect(driver.walked).toBeGreaterThan(100);
      expect(driver.x).toBeCloseTo(hx * driver.walked);
      expect(driver.y).toBeCloseTo(hy * driver.walked);
    }
  });

  it('goes round with the pad held aside, but no faster than with the wheel held', () => {
    const open = worldOf();
    for (const side of [1, -1]) {
      const turned = (steer: PlaySteer) => {
        const driver = car();
        let sum = 0;
        for (let i = 0, before = 0; i < 20 * 60; i++) {
          stepAvatar(driver, steer, open, 1 / 60);
          sum += ((headingOf(driver) - before + 540) % 360) - 180;
          before = headingOf(driver);
        }
        return -sum * side;
      };
      const [aimed, held] = [turned(pad(90 * side)), turned(keys(side, 1))];
      expect(aimed).toBeGreaterThan(360);
      expect(aimed).toBeLessThan(held);
    }
  });

  it('brakes and reverses as with the keys, pushed back', () => {
    const [aimed, keyed] = [car(), car()];
    const open = worldOf();
    for (const degrees of [0, 130, 180, -140]) {
      run(aimed, pad(degrees), open, 3);
      const { x, y } = pad(degrees);
      run(keyed, degrees ? keys(x, y) : AHEAD, open, 3);
      expect(aimed.x).toBeCloseTo(keyed.x);
      expect(aimed.y).toBeCloseTo(keyed.y);
    }
    expect(aimed.speed).toBeLessThan(-2);
  });

  it.each([
    ['a wide bend', 60],
    ['a bend', 30],
    ['a narrow bend', 15],
  ])('follows its street in its lane around %s', (_, radius) => {
    for (const side of [1, -1])
      for (const walled of [false, true]) {
        const world = streetsOf([bend(radius, side)], walled);
        const driver = northward();
        let furthest = 0;
        for (let i = 0; i < 20 * 60 && Math.abs(driver.x) < 100; i++) {
          expect(run(driver, UP, world, 1 / 60)).toBe(0);
          expect(world.ground.onStreet(driver)).toBe(true);
          // Its own lane, also where it cuts a bend to the left.
          const { x, y, hx, hy } = driver;
          const lane = world.ground.nearestLane({ x: x - hy * 2, y: y + hx * 2 }, 10)!;
          expect(lane.hx * hx + lane.hy * hy).toBeGreaterThan(0.6);
          furthest = Math.max(furthest, Math.hypot(lane.x - x, lane.y - y));
        }
        expect(driver.x * side).toBeGreaterThan(99);
        expect(furthest).toBeLessThan(radius < 20 ? 3 : 1.6);
      }
  });

  it.each([
    [
      'around a corner to the right',
      [
        [
          [0, 60],
          [0, 0],
          [300, 0],
        ],
      ],
      1,
    ],
    [
      'around a corner to the left',
      [
        [
          [0, 60],
          [0, 0],
          [-300, 0],
        ],
      ],
      -1,
    ],
    [
      'into the street that its own ends at',
      [
        [
          [0, 60],
          [0, 0],
        ],
        CROSSING[1]!,
      ],
      1,
    ],
  ] as [string, [number, number][][], number][])('goes %s', (_, lines, side) => {
    for (const walled of [false, true]) {
      const world = streetsOf(lines, walled);
      const driver = northward();
      expect(run(driver, UP, world, 14)).toBe(0);
      expect(driver.x * side).toBeGreaterThan(50);
      expect(driver.y * side).toBeCloseTo(2, 0);
    }
  });

  it('goes straight across another street, and takes it when the pad is held to that side', () => {
    for (const walled of [false, true])
      for (const [degrees, x, y] of [
        [0, 2, undefined],
        [25, 2, undefined],
        [-25, 2, undefined],
        [90, undefined, 2],
        [60, undefined, 2],
        [-90, undefined, -2],
      ] as const) {
        const driver = northward();
        const world = streetsOf(CROSSING, walled);
        expect(run(driver, pad(degrees), world, 15)).toBe(0);
        if (x !== undefined) expect(driver.x).toBeCloseTo(x, 0);
        if (y !== undefined) expect(driver.y).toBeCloseTo(y, 0);
        expect(Math.hypot(driver.x, driver.y)).toBeGreaterThan(25);
        if (y !== undefined) expect(driver.x * degrees).toBeGreaterThan(0);
        else expect(driver.y).toBeLessThan(0);
      }
  });

  it('gets back to its lane from the wrong side of the street', () => {
    const driver = car(-2, 50, 0, -1);
    run(driver, UP, streetsOf(CROSSING), 5);
    expect(driver.x).toBeCloseTo(2, 0);
    expect(headingOf(driver)).toBeCloseTo(90, -1);
  });

  it('turns out of where it stands with its nose to a wall', () => {
    const world = worldOf({ solid: [box(-100, -20, 100, 0)] });
    for (const side of [1, -1]) {
      const driver = car(0, 2.3, 0, -1);
      expect(run(driver, toward(side > 0 ? 0 : 180), world, 9)).toBe(0);
      expect(driver.x * side).toBeGreaterThan(50);
      const held = car(0, 2.3, 0, -1);
      expect(run(held, pad(90 * side), world, 9)).toBe(0);
      expect(held.walked).toBeGreaterThan(30);
    }
  });

  it('stands at a dead end, until it is told to turn there', () => {
    const world = worldOf({
      solid: [box(-100, -20, 30, -4), box(-100, 4, 30, 20), box(30, -20, 50, 20)],
    });
    for (const degrees of [0, 30]) {
      const driver = car(0, 2);
      expect(run(driver, pad(degrees), world, 22)).toBe(0);
      const { x, y } = driver;
      expect(x).toBeGreaterThan(20);
      run(driver, pad(degrees), world, 6);
      expect(driver).toMatchObject({ x, y, speed: 0 });
      expect(run(driver, pad(-90), world, 25)).toBe(0);
      expect(driver.x).toBeLessThan(0);
    }
  });

  it('stands at one that is round, or askew, instead of driving back along its wall', () => {
    const round = streetsOf(
      [
        [
          [-100, 0],
          [40, 0],
        ],
      ],
      true,
    );
    const askew: Polygon = [
      [
        { x: 30, y: -30 },
        { x: 60, y: -30 },
        { x: 60, y: 30 },
        { x: 50, y: 30 },
        { x: 30, y: -30 },
      ],
    ];
    const street = [box(-100, -4, 42, 4)];
    const slanted = worldOf({
      solid: [box(-100, -20, 60, -4), box(-100, 4, 60, 20), askew],
      streets: street,
    });
    for (const world of [round, slanted]) {
      const driver = car(0, 2);
      expect(run(driver, UP, world, 10)).toBe(0);
      const { x, y } = driver;
      expect(x).toBeGreaterThan(30);
      run(driver, UP, world, 20);
      expect(driver).toMatchObject({ x, y, speed: 0 });
    }
  });

  it('gives up turning where nothing opens, and stands', () => {
    const yard = worldOf({
      solid: [box(-9, -9, 9, -1.5), box(-9, 1.5, 9, 9), box(-9, -9, -4, 9), box(4, -9, 9, 9)],
    });
    const driver = car();
    expect(run(driver, pad(90), yard, 20)).toBe(0);
    const { walked } = driver;
    expect(walked).toBeGreaterThan(5);
    run(driver, pad(90), yard, 10);
    expect(driver).toMatchObject({ walked, speed: 0 });
  });

  it('gets free where it can neither turn nor back out', () => {
    // Askew in an alley, its nose against one side and a wall close behind it.
    const world = worldOf({
      solid: [box(-30, -20, 12, -1.25), box(-30, 1.25, 12, 20), box(-30, -20, -2.68, 20)],
    });
    for (const degrees of [0, 90, -90]) {
      const driver = car(0, 0.125, Math.cos(0.1), Math.sin(0.1));
      expect(isFree(driver, world)).toBe(true);
      expect(run(driver, pad(degrees), world, 6)).toBe(0);
      expect(driver.walked).toBeGreaterThan(3);
    }
  });

  it('goes around a parked car, also from right behind it, and on as before', () => {
    const street = [box(-100, -20, 300, -4), box(-100, 4, 300, 20)];
    const world = worldOf({ solid: street, neighbors: [someone('vehicle', 30, 2)] });
    for (const x of [0, 23]) {
      const driver = car(x, 1.8);
      expect(run(driver, UP, world, 10)).toBe(0);
      expect(driver.x).toBeGreaterThan(45);
      expect(Math.abs(headingOf(driver))).toBeLessThan(2);
    }
  });

  it('takes the next street to the side the pad is held to', () => {
    const world = worldOf({
      solid: [box(-100, -60, 30, -4), box(38, -60, 100, -4), box(-100, 4, 100, 20)],
    });
    const driver = car(0, 2);
    expect(run(driver, pad(-90), world, 10)).toBe(0);
    expect(driver.y).toBeLessThan(-20);
    expect(driver.x).toBeGreaterThan(30);
  });

  describe('told to turn, with others about', () => {
    /** A street to the east that others cross at 60 m, and at 160 m. */
    const street = (walled = false) =>
      streetsOf(
        [
          [
            [-100, 0],
            [900, 0],
          ],
          ...[60, 160].map((x): [number, number][] => [
            [x, -100],
            [x, 100],
          ]),
        ],
        walled,
      );
    /** Whether a car is about where one gets to by turning at a crossing. */
    const atCrossing = ({ x }: Avatar) => [60, 160].some((at) => Math.abs(x - at) < 12);

    it.each([1, 2, 4])('waits behind someone who stops for %d s, and turns later', (stops) => {
      for (const degrees of [90, -90]) {
        const world = street();
        const lead = someone('vehicle', 12, 2);
        // They leave no room to get past.
        const oncoming = Array.from({ length: 6 }, (_, i) => someone('vehicle', 14 + i * 9, -2));
        world.neighbors = [lead, ...oncoming];
        const driver = car(0, 2);
        let speed = 6,
          stood = 0;
        for (let t = 0; t < 40 && Math.abs(driver.y) < 20; t += 1 / 60) {
          const stands = lead.body.x > 27 && stood < stops;
          speed = stands ? Math.max(0, speed - 0.1) : Math.min(9, speed + 0.05);
          if (!speed) stood += 1 / 60;
          lead.body.x += speed / 60;
          for (const { body } of oncoming) body.x -= 3 / 60;
          expect(run(driver, pad(degrees), world, 1 / 60)).toBe(0);
          expect(driver.speed).toBeGreaterThanOrEqual(0);
          if (!atCrossing(driver)) expect(world.ground.onStreet(driver)).toBe(true);
        }
        expect(driver.y * degrees).toBeGreaterThan(0);
        expect(Math.abs(driver.y)).toBeGreaterThan(19);
      }
    });

    it.each([
      [15, 0.75],
      [40, 0.25],
    ])('keeps to the street when it misses one for those who overtake it', (gap, first) => {
      const world = street();
      world.neighbors = Array.from({ length: 20 }, (_, i) =>
        someone('vehicle', -20 - (i + first) * gap, 3.9, { length: 2, width: 0.8 }),
      );
      const driver = car(0, 2);
      for (let t = 0; t < 50 && Math.abs(driver.y) < 20; t += 1 / 60) {
        for (const { body } of world.neighbors) body.x += 10 / 60;
        run(driver, pad(90), world, 1 / 60);
        if (!atCrossing(driver)) expect(world.ground.onStreet(driver)).toBe(true);
      }
      expect(driver.walked).toBeGreaterThan(70);
    });

    it('turns round in the end where they never go on', () => {
      const world = street(true);
      world.neighbors = [0, 4].flatMap((x) => [
        someone('vehicle', 25 + x, 2.6),
        someone('vehicle', 25 + x, -0.2),
        someone('vehicle', 25 + x, -3),
      ]);
      const driver = car(0, 2);
      run(driver, pad(-90), world, 9);
      expect(driver.x).toBeGreaterThan(15);
      expect(headingOf(driver)).toBeCloseTo(0, 0);
      run(driver, pad(-90), world, 40);
      expect(driver.x).toBeLessThan(0);
    });
  });

  it('stops at a wall right ahead, and stays there', () => {
    const world = worldOf({ solid: [box(40, -100, 60, 100)] });
    const driver = car();
    run(driver, UP, world, 9);
    const { x, y } = driver;
    expect(x + 2.2).toBeGreaterThan(38.5);
    run(driver, UP, world, 6);
    expect(driver).toMatchObject({ x, y, speed: 0 });
  });
});

describe('a bird', () => {
  const bird = () => createAvatar('bird', { x: 0, y: 0 });

  it('flies on ahead over everything, and turns in wide curves', () => {
    const world = worldOf({ solid: [box(-500, -500, 500, 500)] });
    for (const side of [1, -1]) {
      const flying = bird();
      run(flying, AHEAD, world, 3);
      expect(flying.speed).toBeCloseTo(PLAY.bird.speed, 0);
      expect(flying.y).toBe(0);
      let before = 0,
        furthest = 0;
      for (let i = 0; i < 90; i++) {
        stepAvatar(flying, keys(side, 1), world, 1 / 60);
        const turned = (((headingOf(flying) - before + 540) % 360) - 180) * -side;
        expect(turned).toBeGreaterThanOrEqual(0);
        expect(turned).toBeLessThan(((PLAY.bird.turn / 60) * 180) / Math.PI + 0.01);
        before = headingOf(flying);
        furthest = Math.max(furthest, flying.y * side);
      }
      expect(Math.abs(before)).toBeGreaterThan(110);
      expect(furthest).toBeGreaterThan(10);
    }
  });

  it('is gentle when it only turns, slows to a glide when told to, and speeds up', () => {
    const open = worldOf();
    const speedAt = (steer: PlaySteer) => {
      const flying = bird();
      run(flying, AHEAD, open, 2);
      run(flying, steer, open, 3);
      return flying.speed;
    };
    expect(speedAt(keys(1, 0))).toBeCloseTo(PLAY.bird.gentle, 0);
    expect(speedAt(keys(0, -1))).toBeCloseTo(PLAY.bird.glide, 0);
    expect(speedAt(RUN)).toBeCloseTo(PLAY.bird.fast, 0);
  });

  it('keeps gliding around where it was left', () => {
    const flying = bird();
    run(flying, keys(0.3, 1), worldOf(), 3);
    const { x, y } = flying;
    for (let i = 0; i < 60 * 40; i++) {
      stepAvatar(flying, NO_STEER, worldOf(), 1 / 60);
      expect(Math.hypot(flying.x - x, flying.y - y)).toBeLessThan(20);
      expect(flying.speed).toBeGreaterThanOrEqual(PLAY.bird.glide - 0.01);
    }
  });

  it('lands, sits and takes off by itself or when it is steered', () => {
    const open = worldOf();
    const sitting = bird();
    run(sitting, AHEAD, open, 2);
    perch(sitting);
    run(sitting, NO_STEER, open, 0.7);
    expect(sitting).toMatchObject({ perched: true, speed: 0 });
    const { x } = sitting;
    run(sitting, NO_STEER, open, 1);
    expect(sitting.x).toBe(x);
    takeOff(sitting);
    run(sitting, NO_STEER, open, 1);
    expect(sitting.perched).toBe(false);
    expect(sitting.speed).toBeGreaterThan(3);
    perch(sitting);
    run(sitting, keys(-1, 0), open, 1);
    expect(sitting.perched).toBe(false);

    const walker = createAvatar('person', { x: 0, y: 0 });
    perch(walker);
    expect(walker.perched).toBe(false);
  });

  it('never leaves the city nor hangs at its edge', () => {
    const bounds = { x0: -80, y0: -80, x1: 80, y1: 80 };
    for (const steer of [RUN, AHEAD, keys(0.4, 1), keys(-0.4, 1, true), keys(1, 0), keys(0, -1)])
      for (let degrees = 0; degrees < 360; degrees += 22.5) {
        const flying = facing('bird', degrees);
        let outward = 0;
        for (let i = 0; i < 1200; i++) {
          stepAvatar(flying, steer, worldOf({ bounds }), 1 / 60);
          const { x, y, hx, hy, speed } = flying;
          expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(80);
          expect(speed).toBeGreaterThan(4);
          outward = (x > 79 && hx > 0.1) || (x < -79 && hx < -0.1) ? outward + 1 : 0;
          if ((y > 79 && hy > 0.1) || (y < -79 && hy < -0.1)) outward++;
          expect(outward).toBeLessThan(90);
        }
      }
  });
});

describe('the frame rate', () => {
  const world = worldOf({
    solid: [box(20, -30, 26, 2), box(-40, 12, 60, 16)],
    neighbors: [someone('vehicle', 12, 9)],
  });
  /** Something else every half second. */
  const turns = (steers: PlaySteer[]) => (s: number) =>
    steers[Math.floor(s * 2 + 1e-6) % steers.length]!;
  it.each([
    ['person', turns([RUN, keys(1, 1), AHEAD, keys(-1, 0), keys(0, -1), NO_STEER])],
    ['car', turns([keys(0, 1), keys(1, 1), keys(0, 1), keys(-1, 0), keys(1, -1)])],
    ['car', turns([UP, UP, pad(60), pad(60), pad(150), pad(-90)])],
    ['bird', turns([AHEAD, keys(-1, 1, true), keys(1, 0), keys(0, -1), NO_STEER])],
  ] as const)('makes no difference to a %s', (kind, steer) => {
    const at = [30, 60, 120].map((fps) => {
      const avatar = createAvatar(kind, { x: 0, y: 0 });
      run(avatar, steer, world, 8, fps);
      return avatar;
    });
    for (const other of at.slice(1)) {
      expect(Math.hypot(other.x - at[0]!.x, other.y - at[0]!.y)).toBeLessThan(0.3);
      expect(other.speed).toBeCloseTo(at[0]!.speed, 0);
    }
  });

  it('counts a long frame as a tenth of a second', () => {
    const walker = createAvatar('person', { x: 0, y: 0 });
    stepAvatar(walker, AHEAD, worldOf(), 5);
    expect(walker.x).toBeLessThan(0.3);
  });
});

it('never walks or drives into anything, wherever they are steered', () => {
  let seed = 7;
  const random = () => (seed = (seed * 1664525 + 1013904223) % 2 ** 32) / 2 ** 32;
  const between = (lo: number, hi: number) => lo + random() * (hi - lo);
  const slab = (): Polygon => {
    const angle = between(0, Math.PI),
      cos = Math.cos(angle),
      sin = Math.sin(angle);
    const [x, y] = [between(-40, 40), between(-40, 40)];
    const [long, wide] = [between(1, 9), between(0.05, 4)];
    const corners = [
      [-1, -1],
      [1, -1],
      [1, 1],
      [-1, 1],
      [-1, -1],
    ] as const;
    return [
      corners.map(([a, b]) => ({
        x: x + a * long * cos - b * wide * sin,
        y: y + a * long * sin + b * wide * cos,
      })),
    ];
  };
  for (let round = 0; round < 12; round++) {
    const world = worldOf({
      solid: Array.from({ length: 16 }, slab),
      neighbors: Array.from({ length: 6 }, (_, i) =>
        someone(i % 2 ? 'vehicle' : 'person', between(-40, 40), between(-40, 40)),
      ),
      bounds: { x0: -50, y0: -50, x1: 50, y1: 50 },
    });
    for (const by of ['person', 'wheel', 'aim'] as const) {
      const avatar = createAvatar(by === 'person' ? by : 'car', { x: 0, y: 0 });
      settle(avatar, world);
      expect(isFree(avatar, world)).toBe(true);
      const [start, wandering] = [{ ...avatar }, { far: 0 }];
      for (let i = 0; i < 12; i++) {
        const angle = between(0, 360),
          fast = random() < 0.5;
        const steer = pad(angle, fast);
        if (by !== 'aim') steer.by = 'wheel';
        expect(run(avatar, steer, world, 1, 30)).toBe(0);
        wandering.far = Math.max(wandering.far, Math.hypot(avatar.x - start.x, avatar.y - start.y));
      }
      expect(wandering.far).toBeGreaterThan(1);
      expect(Math.hypot(avatar.hx, avatar.hy)).toBeCloseTo(1);
    }
  }
});

describe('settling', () => {
  it('leaves a person in the open where they are, and takes one in a building outside', () => {
    const world = worldOf({ solid: [box(-10, -30, 40, 30)] });
    const outside = createAvatar('person', { x: -20, y: 3 });
    settle(outside, world);
    expect(outside).toMatchObject({ x: -20, y: 3 });
    const inside = createAvatar('person', { x: 0, y: 0 });
    settle(inside, world);
    expect(isFree(inside, world)).toBe(true);
    expect(Math.hypot(inside.x, inside.y)).toBeLessThan(13);
  });

  it('does not put them in a gap between houses that leads nowhere', () => {
    for (const out of [20, 1.05]) {
      const yard = [
        box(-out, -out, -1, out),
        box(1, -out, out, out),
        box(-out, -out, out, -1),
        box(-out, 1, out, out),
      ];
      const world = worldOf({ solid: yard });
      const walker = createAvatar('person', { x: 0, y: 0 });
      expect(isFree(walker, world)).toBe(true);
      settle(walker, world);
      expect(Math.max(Math.abs(walker.x), Math.abs(walker.y))).toBeGreaterThan(out);
    }
  });

  it('puts a car in the nearest lane with room, facing along it', () => {
    const lanes = [
      { x: 10, y: 0, hx: 0, hy: 1 },
      { x: 24, y: 0, hx: 0, hy: -1 },
    ];
    const driver = { ...createAvatar('car', { x: 0, y: 0 }), speed: 9, wheel: 1, braking: true };
    settle(driver, worldOf({ lanes }));
    expect(driver).toMatchObject({ ...lanes[0], speed: 0, wheel: 0, braking: false });
    const crowded = createAvatar('car', { x: 0, y: 0 });
    settle(crowded, worldOf({ lanes, neighbors: [someone('vehicle', 10, 1)] }));
    expect(crowded).toMatchObject(lanes[1]!);
  });

  it('puts a car on open ground where there is no lane', () => {
    const world = worldOf({ solid: [box(-10, -10, 10, 10)] });
    const driver = createAvatar('car', { x: 0, y: 0 });
    settle(driver, world);
    expect(isFree(driver, world)).toBe(true);
    expect(Math.hypot(driver.x, driver.y)).toBeLessThan(18);
  });

  it('leaves a bird alone, and those with no place to go', () => {
    const world = worldOf({ solid: [box(-900, -900, 900, 900)] });
    for (const kind of ['bird', 'person', 'car'] as const) {
      const avatar = createAvatar(kind, { x: 5, y: 5 });
      expect(isFree(avatar, world)).toBe(kind === 'bird');
      settle(avatar, world);
      expect(avatar).toMatchObject({ x: 5, y: 5 });
    }
  });
});
