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

/** Where a pad or the keys of a person point, degrees counterclockwise from the east. */
const go = (degrees: number, fast = false): PlaySteer => ({
  x: Math.cos((degrees * Math.PI) / 180),
  y: Math.sin((degrees * Math.PI) / 180),
  by: 'aim',
  fast,
});
/** A car's keys. */
const keys = (x: number, y: number, fast = false): PlaySteer => {
  const length = Math.max(1, Math.hypot(x, y));
  return { x: x / length, y: y / length, by: 'wheel', fast };
};

/** Play on, and count the frames that ended in a wall or in someone they weren't in before. */
function run(
  avatar: Avatar,
  steer: PlaySteer | ((s: number) => PlaySteer),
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
    stepAvatar(avatar, typeof steer === 'function' ? steer(i / fps) : steer, world, 1 / fps);
    if (world.ground.blocked(bodyOf(avatar)) || inSomeone() > before) hits++;
  }
  return hits;
}
const headingOf = ({ hx, hy }: Avatar) => (Math.atan2(-hy, hx) * 180) / Math.PI;

describe('a person', () => {
  const person = (x = 0, y = 0) => createAvatar('person', { x, y });

  it('walks where they are steered, diagonally no faster, and runs', () => {
    const open = worldOf();
    const [east, diagonal, running] = [person(), person(), person()];
    run(east, go(0), open, 3);
    run(diagonal, go(45), open, 3);
    run(running, go(0, true), open, 3);
    expect(east.x).toBeGreaterThan(8.5);
    expect(east.y).toBe(0);
    expect(Math.hypot(diagonal.x, diagonal.y)).toBeCloseTo(east.x, 0);
    expect(diagonal.y).toBeLessThan(0);
    expect(running.speed).toBe(PLAY.person.run);
    expect(east.walked).toBeCloseTo(east.x);
  });

  it('starts and stops within a third of a second', () => {
    const open = worldOf();
    const walker = person();
    run(walker, go(0, true), open, 1 / 3);
    expect(walker.speed).toBe(PLAY.person.run);
    run(walker, NO_STEER, open, 1 / 3);
    expect(walker.speed).toBe(0);
  });

  it('turns the shorter way', () => {
    const walker = createAvatar('person', { x: 0, y: 0, hx: 0, hy: -1 });
    run(walker, go(180), worldOf(), 0.05);
    expect(headingOf(walker)).toBeGreaterThan(95);
    expect(headingOf(walker)).toBeLessThan(180);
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
    expect(run(walker, go(0), world, 2)).toBe(0);
    const { x, y } = walker;
    run(walker, go(0), world, 2);
    const gone = Math.hypot(walker.x - x, walker.y - y);
    expect(gone).toBeGreaterThan(2 * PLAY.person.walk * along.x * 0.95);
    expect(gone).toBeLessThan(2 * PLAY.person.walk * along.x + 0.4);
  });

  it('stops at a wall right ahead, and in a corner', () => {
    const world = worldOf({ solid: [box(5, -20, 6, 20), box(-20, 5, 20, 6)] });
    const walker = person();
    expect(run(walker, go(0, true), world, 3)).toBe(0);
    expect(walker.x).toBeCloseTo(4.75, 1);
    expect(walker.y).toBeCloseTo(0);
    expect(walker.speed).toBe(0);
    run(walker, go(-45), world, 4);
    expect(walker.y).toBeCloseTo(4.75, 1);
    run(walker, go(180), world, 1);
    expect(walker.x).toBeLessThan(2.5);
  });

  it('steps aside for the corner of a house and into a narrow alley', () => {
    const corner = worldOf({ solid: [box(3, -10, 8, 0.05)] });
    const passing = person();
    expect(run(passing, go(0), corner, 4)).toBe(0);
    expect(passing.x).toBeGreaterThan(9);

    const alley = worldOf({ solid: [box(3, -10, 20, -0.4), box(3, 0.4, 20, 10)] });
    const entering = person(0, 0.3);
    expect(run(entering, go(0), alley, 4)).toBe(0);
    expect(entering.x).toBeGreaterThan(9);
  });

  it('crosses a canal on its bridge only', () => {
    const world = worldOf({ water: [box(5, -50, 9, 50)], bridges: [box(4, 10, 10, 13)] });
    const [stopped, crossing] = [person(), person(0, 11.5)];
    expect(run(stopped, go(0), world, 5)).toBe(0);
    expect(stopped.x).toBeLessThan(5);
    expect(run(crossing, go(0), world, 5)).toBe(0);
    expect(crossing.x).toBeGreaterThan(12);
  });

  it('walks out of a building they are in, but not back into it from its wall', () => {
    const world = worldOf({ solid: [box(0, -10, 20, 10)] });
    const inside = person(8, 0);
    run(inside, go(180), world, 5);
    expect(inside.x).toBeLessThan(-0.25);
    expect(isFree(inside, world)).toBe(true);

    const inTheWall = person(0.4, 0);
    run(inTheWall, go(0), world, 3);
    expect(inTheWall.x).toBeCloseTo(0.4, 1);
    run(inTheWall, go(180), world, 1);
    expect(isFree(inTheWall, world)).toBe(true);
  });

  it('walks through people but around vehicles, and out of one that drove into them', () => {
    const past = person();
    run(past, go(0), worldOf({ neighbors: [someone('person', 4, 0)] }), 3);
    expect(past.x).toBeGreaterThan(8);

    const world = worldOf({ neighbors: [someone('vehicle', 6, 0)] });
    const stopped = person();
    expect(run(stopped, go(0), world, 3)).toBe(0);
    expect(stopped.x).toBeCloseTo(3.55, 1);

    for (const way of [0, 90, 180, 270]) {
      const hit = person(way === 0 ? 7 : 5, way === 270 ? 0.4 : -0.4);
      run(hit, go(way), world, 3);
      expect(bodiesOverlap(bodyOf(hit), world.neighbors[0]!.body, 0)).toBe(false);
    }
  });

  it('stays inside the city, and moves along its edge', () => {
    const walker = person();
    run(walker, go(30), worldOf({ bounds: { x0: -5, y0: -50, x1: 5, y1: 50 } }), 6);
    expect(walker.x).toBeLessThanOrEqual(5);
    expect(walker.y).toBeLessThan(-7);
  });
});

describe('a car with a wheel', () => {
  const car = (x = 0, y = 0, hx = 1, hy = 0) => createAvatar('car', { x, y, hx, hy });
  const GAS = keys(0, 1);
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

  it.each([0, 90, 135, 180, 270])('turns to %d degrees and goes there', (degrees) => {
    const open = worldOf();
    const driver = car();
    run(driver, go(degrees), open, 7);
    const { x, y } = driver;
    expect(driver.speed).toBeGreaterThan(12);
    run(driver, go(degrees), open, 1);
    expect(driver.x - x).toBeCloseTo(Math.cos((degrees * Math.PI) / 180) * 14, 0);
    expect(y - driver.y).toBeCloseTo(Math.sin((degrees * Math.PI) / 180) * 14, 0);
  });

  it('turns round in a street too narrow for it, going back and forth', () => {
    const world = worldOf({ solid: [box(-200, -20, 200, -4), box(-200, 4, 200, 20)] });
    const driver = car(0, 2);
    let reversed = false;
    const steer = () => {
      reversed ||= driver.speed < -0.5;
      return go(180);
    };
    expect(run(driver, steer, world, 14)).toBe(0);
    expect(reversed).toBe(true);
    expect(driver.x).toBeLessThan(-40);
  });

  it('backs out when it stands with its nose to a wall', () => {
    const world = worldOf({ solid: [box(-100, -20, 100, 0)] });
    for (const [degrees, ok] of [
      [0, (at: Avatar) => at.x > 50],
      [270, (at: Avatar) => at.y > 30],
    ] as const) {
      const driver = car(0, 2.3, 0, -1);
      expect(run(driver, go(degrees), world, 9)).toBe(0);
      expect(ok(driver)).toBe(true);
    }
  });

  it('stands at a dead end instead of going back and forth', () => {
    const world = worldOf({
      solid: [box(-100, -20, 30, -4), box(-100, 4, 30, 20), box(30, -20, 50, 20)],
    });
    for (const degrees of [45, 60]) {
      const driver = car(0, 2);
      expect(run(driver, go(degrees), world, 14)).toBe(0);
      const { x, y } = driver;
      expect(x).toBeGreaterThan(20);
      run(driver, go(degrees), world, 6);
      expect(driver).toMatchObject({ x, y, speed: 0 });
    }
  });

  it('gets free where it can neither turn nor back out', () => {
    // Askew in an alley, its nose against one side and a wall close behind it.
    const world = worldOf({
      solid: [box(-30, -20, 12, -1.25), box(-30, 1.25, 12, 20), box(-30, -20, -2.68, 20)],
    });
    for (const degrees of [0, 135, 180, 225, 270]) {
      const driver = car(0, 0.125, Math.cos(0.1), Math.sin(0.1));
      expect(isFree(driver, world)).toBe(true);
      expect(run(driver, go(degrees), world, 6)).toBe(0);
      expect(driver.walked).toBeGreaterThan(3);
    }
  });

  it('reverses out of an alley with no way through', () => {
    const world = worldOf({
      solid: [box(-30, -40, -1.3, 0), box(1.3, -40, 30, 0), box(-30, -40, 30, -20)],
    });
    const driver = car(0, -17.5, 0, -1);
    expect(run(driver, go(270), world, 15)).toBe(0);
    expect(driver.y).toBeGreaterThan(20);
  });

  it('goes around a parked car, also from right behind it', () => {
    const street = [box(-100, -20, 300, -4), box(-100, 4, 300, 20)];
    const world = worldOf({ solid: street, neighbors: [someone('vehicle', 30, 2)] });
    for (const x of [0, 23]) {
      const driver = car(x, 1.8);
      expect(run(driver, go(0), world, 10)).toBe(0);
      expect(driver.x).toBeGreaterThan(45);
    }
  });

  it('takes the next street that leads where it should go', () => {
    const world = worldOf({
      solid: [box(-100, -60, 30, -4), box(38, -60, 100, -4), box(-100, 4, 100, 20)],
    });
    const driver = car(0, 2);
    expect(run(driver, go(90), world, 10)).toBe(0);
    expect(driver.y).toBeLessThan(-20);
    expect(driver.x).toBeGreaterThan(30);
  });

  it('stops at a wall that is just where it should go, and stays there', () => {
    const world = worldOf({ solid: [box(40, -100, 60, 100)] });
    const driver = car();
    run(driver, go(0), world, 6);
    const { x, y } = driver;
    expect(x + 2.2).toBeGreaterThan(38.5);
    run(driver, go(0), world, 6);
    expect(driver).toMatchObject({ x, y, speed: 0 });
  });
});

describe('a bird', () => {
  const bird = () => createAvatar('bird', { x: 0, y: 0 });

  it('turns in wide curves, over everything', () => {
    const world = worldOf({ solid: [box(-500, -500, 500, 500)] });
    const flying = bird();
    run(flying, go(0), world, 3);
    expect(flying.speed).toBeCloseTo(PLAY.bird.speed, 0);
    const { x, y } = flying;
    let furthest = 0,
      before = headingOf(flying);
    for (let i = 0; i < 240; i++) {
      stepAvatar(flying, go(180), world, 1 / 60);
      const turned = Math.abs(((headingOf(flying) - before + 540) % 360) - 180);
      expect(turned).toBeLessThan(((PLAY.bird.turn / 60) * 180) / Math.PI + 0.01);
      before = headingOf(flying);
      furthest = Math.max(furthest, flying.x - x);
    }
    expect(furthest).toBeGreaterThan(5);
    expect(Math.abs(flying.y - y)).toBeGreaterThan(10);
    expect(Math.abs(before)).toBeGreaterThan(175);
  });

  it('keeps gliding around where it was left', () => {
    const flying = bird();
    run(flying, go(20), worldOf(), 3);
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
    run(sitting, go(0), open, 2);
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
    run(sitting, go(90), open, 1);
    expect(sitting.perched).toBe(false);

    const walker = createAvatar('person', { x: 0, y: 0 });
    perch(walker);
    expect(walker.perched).toBe(false);
  });

  it('never leaves the city nor hangs at its edge', () => {
    const bounds = { x0: -80, y0: -80, x1: 80, y1: 80 };
    for (const steer of [go(0, true), go(40)]) {
      const flying = bird();
      for (let i = 0; i < 1200; i++) {
        stepAvatar(flying, steer, worldOf({ bounds }), 1 / 60);
        expect(Math.max(Math.abs(flying.x), Math.abs(flying.y))).toBeLessThanOrEqual(80);
        expect(flying.speed).toBeGreaterThan(4);
      }
      expect(flying.x).toBeGreaterThan(55);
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
    ['person', turns([go(0, true), go(-60), go(0), go(135), NO_STEER])],
    ['car', turns([keys(0, 1), keys(1, 1), keys(0, 1), keys(-1, 0), keys(1, -1)])],
    ['car', turns([go(0), go(0), go(-60), go(-60), go(150), go(150)])],
    ['bird', turns([go(0), go(90, true), go(200), NO_STEER])],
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
    stepAvatar(walker, go(0), worldOf(), 5);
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
        const steer = by === 'wheel' ? { ...go(angle, fast), by } : go(angle, fast);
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
