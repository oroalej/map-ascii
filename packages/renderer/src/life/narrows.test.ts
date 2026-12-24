import { describe, expect, it } from 'vitest';
import { LifeLine, type LifeBuilder } from './geometry';
import {
  driver,
  inTheWay,
  placeOf,
  reachesInto,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
  trafficThrough,
} from './testing/narrow-street';
import { VEHICLES, type CraftType } from './vehicles';
import { narrowFits, NARROWS, type Narrow } from './narrows';
import type { Mover } from './simulate';

describe('a street with one lane in the way', () => {
  it('is there at once where nobody is, and takes nothing from the way that keeps its lane', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    expect(world.narrows.get('pit')).toBeUndefined();
    stepStreet(world);
    expect(world.narrows.get('pit')).toMatchObject({ placed: true, fits: true, shared: true });
    const west = driver(life, 'car', 0, -1);
    life.movers.push(west);
    expect(placeOf(life, west).y).toBeCloseTo(-1.5);
  });

  it('has everyone wait where they are still in their own lane, clear of whoever comes out', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    const { stops } = world.narrows.get('pit')!;
    for (const kind of ['car', 'motorcycle', 'bus', 'truck', 'firetruck'] as CraftType[]) {
      const { length, width } = VEHICLES[kind];
      const waiting = driver(life, kind, -stops[0] - length / 2, 1);
      life.movers.push(waiting);
      expect(placeOf(life, waiting).hy, kind).toBe(0);
      expect(placeOf(life, waiting).y, kind).toBeCloseTo(1.5);
      life.movers.length = 0;
      // All the way out of it, whoever comes keeps off the other lane beyond that lane's stop.
      const lane = [
        [stops[1], stops[1] + 30],
        [-2.8, -0.2],
      ] as const;
      for (let at = 0; at < stops[1] + 20; at += 0.5) {
        const out = driver(life, kind, at, 1);
        const body = { ...placeOf(life, out), length, width };
        expect(reachesInto(body, [...lane[0]], [...lane[1]]), `${kind} at ${at}`).toBe(false);
      }
    }
  });

  it('lets both ways through in turn, and nobody into it', () => {
    const { world, life } = streetWorld();
    const pit = inTheWay({ turns: { least: 4, most: 10 } });
    world.narrows.set('test', [pit]);
    const { through, longest, turns, sideways } = trafficThrough(world, life, pit, {
      hz: 12,
      seconds: 75,
      edge: 75,
    });
    expect(through.east).toBeGreaterThanOrEqual(3);
    expect(through.west).toBeGreaterThanOrEqual(3);
    expect(turns).toBeGreaterThanOrEqual(2);
    expect(longest).toBeLessThan(40);
    expect(sideways).toBeLessThanOrEqual(1.1);
  });

  it('lets one lone driver through without stopping', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    const m = driver(life, 'car', -100, 1);
    life.movers.push(m);
    let slowest = Infinity;
    for (let i = 0; i < 20 * 45 && placeOf(life, m).x < 100; i++) {
      stepStreet(world);
      slowest = Math.min(slowest, m.v! / streetPm);
    }
    expect(placeOf(life, m).x).toBeGreaterThanOrEqual(100);
    expect(slowest).toBeGreaterThan(NARROWS.pace * 0.9);
  });

  it('works the same at any frame rate, for vehicles of all sizes, on any side of the street', () => {
    const streets: [number, Partial<Narrow>, { width?: number }][] = [
      [10, { across: [-4, -0.3] }, { width: 8 }],
      [30, { heading: [-1, 0] }, {}],
    ];
    for (const [hz, more, geo] of streets) {
      const { world, life } = streetWorld(streetGeometry(geo));
      const pit = inTheWay(more);
      world.narrows.set('test', [pit]);
      const { through, sideways } = trafficThrough(world, life, pit, {
        hz,
        seconds: 60,
        edge: 75,
        kinds: ['truck', 'motorcycle', 'bus', 'tricycle'],
      });
      expect(Math.min(through.east, through.west), `${hz}/s`).toBeGreaterThanOrEqual(1);
      expect(sideways).toBeLessThanOrEqual(1.1);
    }
  });

  it('needs no turns where everyone gets by on their own side', () => {
    const streets: [Parameters<typeof streetGeometry>[0], Partial<Narrow>, number[]][] = [
      [{ width: 14, kind: LifeLine.roadMajor }, { across: [3.6, 7] }, [0.2, 0.8]],
      [{ width: 6, oneway: 1 }, {}, [0.5]],
    ];
    for (const [geo, more, lanes] of streets) {
      const { world, life } = streetWorld(streetGeometry(geo));
      const pit = inTheWay(more);
      world.narrows.set('test', [pit]);
      const { longest, turns } = trafficThrough(world, life, pit, {
        hz: 20,
        seconds: 50,
        edge: 90,
        ways: geo?.oneway ? [1] : [1, -1],
        lanes,
      });
      expect(world.narrows.get('pit')).toMatchObject({ placed: true, shared: false, turn: 0 });
      expect(turns).toBe(0);
      expect(longest).toBeLessThan(5);
    }
  });

  it('gives an ambulance the turn, and takes nobody aside for it into the hole', () => {
    const { world, life } = streetWorld();
    const pit = inTheWay({ turns: { least: 20, most: 60 } });
    world.narrows.set('test', [pit]);
    stepStreet(world);
    const ambulance = driver(life, 'ambulance', -110, 1, 8, {
      emergency: {
        id: 'a',
        kind: 'ambulance',
        phase: 'responding',
        lights: true,
        baseSpeedMps: 8,
        remaining: 0,
        offscreen: 0,
        run: 1,
      },
    });
    life.movers.push(
      ...[30, 42, 54, 66, 78, 90].map((at) => driver(life, 'car', at, -1)),
      driver(life, 'car', -60, 1),
      driver(life, 'jeepney', -75, 1),
      ambulance,
    );
    const { stops } = world.narrows.get('pit')!;
    let took = 0;
    for (; took < 45 && placeOf(life, ambulance).x < stops[1]; took += 0.05) {
      stepStreet(world);
      for (const m of life.movers) {
        const body = { ...placeOf(life, m), ...VEHICLES[m.vehicle!] };
        expect(reachesInto(body, [-4, 4], [0.3, 3]), `${m.vehicle} at ${took}`).toBe(false);
      }
    }
    // Those before it go too; the other way would have had the street for twice as long.
    expect(took).toBeLessThan(40);
    expect(placeOf(life, ambulance).x).toBeGreaterThanOrEqual(stops[1]);
    expect(
      life.movers.filter((m) => m.dir === -1 && placeOf(life, m).x > 0).length,
    ).toBeGreaterThan(2);
  });

  it('has a queue stay a queue: no two-wheeler slips past it, and nobody turns round in it', () => {
    const { world, life } = streetWorld(streetGeometry({ width: 10 }));
    const pit = inTheWay({ across: [0.3, 5], turns: { least: 40, most: 40 } });
    world.narrows.set('test', [pit]);
    stepStreet(world);
    // Those from the east come first and keep coming.
    for (let at = 25; at < 150; at += 12) life.movers.push(driver(life, 'car', at, -1));
    const queue = [
      driver(life, 'jeepney', -60, 1),
      driver(life, 'car', -75, 1),
      driver(life, 'motorcycle', -85, 1),
      driver(life, 'motorcycle', -95, 1),
    ];
    life.movers.push(...queue);
    for (let i = 0; i < 20 * 20; i++) {
      stepStreet(world);
      const at = queue.map((m) => placeOf(life, m).x);
      expect(queue.every((m) => m.dir === 1)).toBe(true);
      expect([...at].sort((a, b) => b - a)).toEqual(at);
    }
    expect(world.narrows.get('pit')!.waiting[0]).toBe(4);
  });

  it('keeps out whoever could not get out again', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    const { stops } = world.narrows.get('pit')!;
    const broken = driver(life, 'bus', stops[1] + 8, 1, 0, { v: 0 }),
      next = driver(life, 'bus', -70, 1),
      other = driver(life, 'car', 90, -1);
    life.movers.push(broken, next, other);
    for (let i = 0; i < 30 * 20; i++) stepStreet(world);
    expect(placeOf(life, next).x).toBeLessThan(-stops[0]);
    expect(placeOf(life, other).x).toBeLessThan(-stops[0]);
  });

  it('is no place to be born in, hail a ride or turn round', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    const [inside, outside] = [0, 60].map((at) => driver(life, 'car', at, 1));
    expect(life.narrows!.inside(inside!)).toBe(true);
    expect(life.narrows!.inside(outside!)).toBe(false);
    expect(life.narrows!.near(0, life.alongLine(inside!), 0)).toBe(true);
    expect(life.narrows!.near(0, life.alongLine(outside!), 10 * streetPm)).toBe(false);
    expect(life.narrows!.room(inside!)).toBe(0);
    expect(life.narrows!.room(outside!)).toBe(Infinity);
  });

  it('keeps traffic going round between two crossroads, and nobody stands there for good', () => {
    const cross = (b: LifeBuilder) => {
      for (const x of [-65, 65])
        for (const end of [spot(x * 2.6), spot(x, 110), spot(x, -110)])
          b.line([spot(x), end], LifeLine.roadMinor, 6);
    };
    const { world, life } = streetWorld(streetGeometry({ ends: [-65, 65], more: cross }));
    const pit = inTheWay();
    expect(narrowFits(life, pit)).toBe(true);
    world.narrows.set('test', [pit]);
    const kinds: CraftType[] = ['car', 'motorcycle', 'jeepney', 'tricycle', 'truck', 'bicycle'];
    // One on each arm, on its way in, and one more on either side of the narrow.
    kinds.forEach((kind, i) => {
      const line = i + 1,
        from = life.geo.starts[line]! + 1,
        [x0, y0, x1, y1] = life.geo.coords.slice(from * 2 - 2, from * 2 + 2) as unknown as number[],
        length = Math.hypot(x1! - x0!, y1! - y0!),
        [hx, hy] = [(x0! - x1!) / length, (y0! - y1!) / length],
        d = length / 2;
      life.movers.push(
        driver(life, kind, 0, -1, 7, { line, from, d, x: x1! + hx * d, y: y1! + hy * d, hx, hy }),
      );
    });
    life.movers.push(driver(life, 'car', -45, 1), driver(life, 'bus', 50, -1));
    const through = { east: 0, west: 0 },
      last = new Map<Mover, number>(),
      still = new Map<Mover, number>();
    let longest = 0;
    const dt = 0.08;
    for (let i = 0; i < 85 / dt; i++) {
      stepStreet(world, dt);
      for (const m of life.movers) {
        const body = { ...placeOf(life, m), ...VEHICLES[m.vehicle!] },
          was = last.get(m);
        last.set(m, body.x);
        if (was !== undefined && m.line === 0 && was * body.x < 0)
          through[was < 0 ? 'east' : 'west']++;
        const stood = (m.v ?? 0) < 0.3 * streetPm ? (still.get(m) ?? 0) + dt : 0;
        still.set(m, stood);
        longest = Math.max(longest, stood);
        if (m.line === 0 && reachesInto(body, [-4, 4], [0.3, 3])) throw new Error(`${m.vehicle}!`);
      }
    }
    expect(life.movers).toHaveLength(8);
    expect(longest).toBeLessThan(60);
    expect(Math.min(through.east, through.west)).toBeGreaterThanOrEqual(3);
  });
});

/** Where the nose of one is, m from the middle, on its way east (1) or west. */
const noseOf = (life: Parameters<typeof placeOf>[0], m: Mover) =>
  m.dir * placeOf(life, m).x + VEHICLES[m.vehicle!].length / 2;

describe('one that is not there yet', () => {
  it('is worked out, but nobody minds it', () => {
    const there = [false, true].map((asked) => {
      const { world, life } = streetWorld();
      if (asked) world.narrows.set('test', [inTheWay({ waits: true })]);
      const cars = [driver(life, 'car', -70, 1), driver(life, 'jeepney', 70, -1)];
      life.movers.push(...cars);
      const path: number[][] = [];
      for (let i = 0; i < 15 * 20; i++) {
        stepStreet(world);
        path.push(cars.flatMap((m) => [placeOf(life, m).x, placeOf(life, m).y, m.v!]));
      }
      if (asked)
        expect(world.narrows.get('pit')).toMatchObject({
          ...{ placed: false, fits: true, shared: true },
          ...{ turn: 0, waiting: [0, 0], inside: [0, 0] },
        });
      return path;
    });
    expect(there[1]).toEqual(there[0]);
    // They were where it is to be.
    expect(there[0]!.at(-1)![0]).toBeGreaterThan(20);
  });

  it('is there as soon as it no longer waits and the street is empty', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay({ waits: true })]);
    for (let i = 0; i < 20; i++) stepStreet(world);
    const { stops } = world.narrows.get('pit')!;
    const car = driver(life, 'car', 0, 1);
    life.movers.push(car);
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    expect(world.narrows.get('pit')).toMatchObject({ placed: false, stops });
    for (let i = 0; i < 20 * 20 && !world.narrows.get('pit')!.placed; i++) stepStreet(world);
    expect(world.narrows.get('pit')!.placed).toBe(true);
    expect(noseOf(life, car) - VEHICLES.car.length).toBeGreaterThan(stops[1]);
  });

  it('lets only some of those by who come its way, and has all others wait before it', () => {
    const { world, life } = streetWorld();
    const [first, second, third, fourth] = [-40, -55, -75, -90].map((at) => driver(life, 'car', at, 1)); // prettier-ignore
    const other = driver(life, 'car', 60, -1);
    life.movers.push(first!, second!, third!, fourth!, other);
    const lets = new Set([first!, second!]);
    const pit = inTheWay({ waits: true, lets });
    world.narrows.set('test', [pit]);
    for (let i = 0; i < 20 * 20; i++) stepStreet(world);
    const { stops, placed } = world.narrows.get('pit')!;
    expect(placed).toBe(false);
    // Not the two, nor whoever comes against them.
    for (const m of [first!, second!, other]) expect(noseOf(life, m)).toBeGreaterThan(20);
    expect(noseOf(life, third!)).toBeLessThanOrEqual(-stops[0] + 0.05);
    expect(noseOf(life, third!)).toBeGreaterThan(-stops[0] - 2);
    expect(noseOf(life, fourth!)).toBeLessThan(noseOf(life, third!) - VEHICLES.car.length);
    // Once nobody is held for them any more the others go on.
    world.narrows.set('test', [inTheWay({ waits: true })]);
    for (let i = 0; i < 10 * 20; i++) stepStreet(world);
    expect(noseOf(life, third!)).toBeGreaterThan(0);
  });
});

describe('one where somebody else moves about', () => {
  const held = (own?: number, against?: number) =>
    inTheWay({ held: [own, against], turns: { least: 4, most: 10 } });

  it.each([
    [1, 0],
    [-1, 1],
  ] as const)('has one way wait as far before its stop as it is told to (%i)', (dir, side) => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [dir === 1 ? held(6) : held(undefined, 6)]);
    const waits = driver(life, 'car', -80 * dir, dir),
      goes = [70, 95].map((at) => driver(life, 'car', at * dir, -dir as 1 | -1));
    life.movers.push(waits, ...goes);
    for (let i = 0; i < 30 * 20; i++) {
      stepStreet(world);
      const { turn, inside, placed } = world.narrows.get('pit')!;
      if (placed) expect([turn === dir, inside[side]]).toEqual([false, 0]);
    }
    const { stops, waiting } = world.narrows.get('pit')!;
    expect(Math.abs(noseOf(life, waits) + stops[side] + 6)).toBeLessThan(1);
    expect(waiting[side]).toBe(1);
    for (const m of goes) expect(noseOf(life, m)).toBeGreaterThan(20);
    // Up to its stop, and through, once it may.
    world.narrows.set('test', [held()]);
    for (let i = 0; i < 25 * 20; i++) stepStreet(world);
    expect(noseOf(life, waits)).toBeGreaterThan(20);
  });

  it('has neither go while both are held, not even an ambulance, and stays where it is', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    const { version } = world.narrows;
    world.narrows.set('test', [held(0, 0)]);
    const emergency = { id: 'a', kind: 'ambulance', phase: 'responding', lights: true, baseSpeedMps: 8, remaining: 0, offscreen: 0, run: 1 } as const; // prettier-ignore
    const all = [driver(life, 'ambulance', -70, 1, 8, { emergency }), driver(life, 'car', 70, -1)];
    life.movers.push(...all);
    for (let i = 0; i < 25 * 20; i++) {
      stepStreet(world);
      expect(world.narrows.get('pit')).toMatchObject({ placed: true, turn: 0, inside: [0, 0] });
    }
    const { stops } = world.narrows.get('pit')!;
    all.forEach((m, way) => expect(noseOf(life, m)).toBeLessThanOrEqual(-stops[way]! + 0.05));
    expect(world.narrows.version).toBe(version);
  });

  it('lets those who are in there already out first', () => {
    const { world, life } = streetWorld();
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    const { stops } = world.narrows.get('pit')!;
    const inside = driver(life, 'car', -stops[0] + 4, 1, 4),
      next = driver(life, 'car', 45, -1);
    life.movers.push(inside, next);
    stepStreet(world);
    world.narrows.set('test', [held(0)]);
    for (let i = 0; i < 25 * 20; i++) {
      stepStreet(world);
      const [own, against] = world.narrows.get('pit')!.inside;
      expect(Math.min(own, against)).toBe(0);
    }
    expect(noseOf(life, inside)).toBeGreaterThan(20);
    expect(noseOf(life, next)).toBeGreaterThan(20);
  });
});
