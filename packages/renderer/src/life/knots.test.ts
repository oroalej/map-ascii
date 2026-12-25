import { describe, expect, it, vi } from 'vitest';
import { JUNCTION, MEET } from './config';
import { LifeLine } from './geometry';
import { JunctionTable } from './junctions';
import type { GroundGuard, Mover, TileLife, WorldGroundGuard } from './simulate';
import {
  driver,
  placeOf,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
} from './testing/narrow-street';
import { worldTiles } from './testing/scenarios';
import { VEHICLES, type CraftType } from './vehicles';

describe('two junctions a few meters apart', () => {
  /** A street from the west, a short link to the south, and streets that go on from there. */
  const link = (length: number) =>
    streetWorld(
      streetGeometry({
        width: 6,
        ends: [-160, 0],
        more: (b) => {
          b.line([spot(0), spot(160)], LifeLine.roadMinor, 6, 8);
          b.line([spot(0), spot(0, length)], LifeLine.roadMinor, 6, 9);
          b.line([spot(0, length), spot(160, length)], LifeLine.roadMinor, 6, 10);
          b.line([spot(0, length), spot(-160, length)], LifeLine.roadMinor, 6, 11);
        },
      }),
    );
  const goes = (length: number) => {
    const { world, life } = link(length);
    const cars = Array.from({ length: 12 }, (_, seed) =>
      driver(life, 'car', -30, 1, 7, { rank: seed / 100, routing: { seed, turns: 0 } }),
    );
    return cars.map((m) => {
      life.movers.splice(0, life.movers.length, m);
      stepStreet(world);
      const exits = [...(m.junctionRoute?.exits ?? [])];
      const way = [m.routing?.plan?.exit];
      for (let time = 0; time < 25 && way.length < 3; time += 0.1) {
        const { line, dir } = m;
        stepStreet(world, 0.1);
        if (m.line !== line || m.dir !== dir) way.push(m.line * 2 + (m.dir === 1 ? 0 : 1));
      }
      return { exits, way: way.slice(1) };
    });
  };

  it('settles where to go behind the second before going into the first', () => {
    const all = goes(10).filter(({ way }) => way[0] === 4);
    expect(all.length).toBeGreaterThan(2);
    for (const { exits, way } of all) expect(exits).toEqual(way.slice(0, exits.length));
    expect(all.every(({ exits }) => exits.length === 2)).toBe(true);
    // And they don't all go the same way there.
    expect(new Set(all.map(({ exits }) => exits[1])).size).toBe(2);
  });

  it('leaves that open where there is room to stop in between', () => {
    expect(goes(JUNCTION.chain + 20).every(({ exits }) => !exits.length)).toBe(true);
  });
});

describe('two that have got caught on each other', () => {
  /** Whether a car may drive on that would rub along one beside it, which has a speed or stands. */
  const mayRub = (by: number, v: number, squeezes: boolean) => {
    const { world, life } = streetWorld(streetGeometry({ width: 8 }));
    const other = driver(life, 'car', 5, 1, 0, { lane: 0.5, v }),
      car = driver(life, 'car', 0, 1, 2, { lane: 0.5 }),
      { width } = VEHICLES.car;
    life.movers.push(other, car);
    car.roadShift = 0;
    other.roadShift = by - width;
    if (squeezes) life.squeezes.add(car);
    const guard = (world as unknown as { groundGuard(): WorldGroundGuard }).groundGuard();
    const before = { ...car };
    car.d += 2 * streetPm;
    car.x += 2 * streetPm;
    return guard(life, car, before, undefined, false);
  };

  it('rub past where only a little of them is in the way', () => {
    expect(mayRub(0.1, 0, false)).toBe(false);
    expect(mayRub(0.1, 0, true)).toBe(true);
  });
  it('never drive over each other', () => {
    expect(mayRub(1.2, 0, true)).toBe(false);
  });
  it('wait for whoever is still moving', () => {
    expect(mayRub(0.1, 2 * streetPm, true)).toBe(false);
  });
});

describe('two who each want into the street the other comes from', () => {
  /** Two streets too narrow for two to pass at the corner, and a third that is one way in. */
  const corner = () =>
    streetWorld(
      streetGeometry({
        width: 4,
        ends: [-120, 0],
        more: (b) => {
          b.line([spot(0), spot(0, 120)], LifeLine.roadMinor, 4, 8);
          b.line([spot(0, -120), spot(0)], LifeLine.roadMinor, 4, 9, 1);
        },
      }),
    );
  /** Someone who comes down the second street, so far from the corner. */
  const down = (life: TileLife, vehicle: CraftType, y: number, more: Partial<Mover>) =>
    Object.assign(driver(life, vehicle, -y, 1, 2, more), {
      line: 1,
      from: life.geo.starts[2]! - 1,
      dir: -1,
      d: (120 - y) * streetPm,
      hx: 0,
      hy: -1,
      ...spot(0, y),
    });

  it('get out of it, as one of them turns round', () => {
    const { world, life } = corner();
    const truck = driver(life, 'truck', -12, 1, 2, { rank: 0.2 }),
      jeepney = down(life, 'jeepney', 12, { rank: 0.1 });
    life.movers.push(truck, jeepney);
    let time = 0,
      turned: number | undefined;
    for (; time < 60 && placeOf(life, truck).y < 20; time += 0.1) {
      stepStreet(world, 0.1);
      if (jeepney.line === 1 && jeepney.dir === 1) turned ??= time;
    }
    expect(turned).toBeGreaterThan(MEET.locked);
    expect(truck.line).toBe(1);
    expect(time).toBeLessThan(60);
  });

  it('let whoever is in the junction already go on, though it came from another tile', () => {
    const { world, life } = corner();
    const jeepney = driver(life, 'jeepney', -14, 1, 2, { rank: 0.2 });
    life.movers.push(jeepney);
    const inside = () =>
      [...(life.junctionTable?.holds(jeepney) ?? [])].some((hold) => hold.inside);
    for (let i = 0; i < 60 && !inside(); i++) stepStreet(world, 0.1);
    expect(inside()).toBe(true);
    // As after a handover, when the lines of the hold are those of the tile it came from.
    life.junctionTable!.rebind(jeepney, life, [...worldTiles(world).keys()][0]!, life);
    const tricycle = down(life, 'tricycle', 8, { rank: 0.1, v: 0 });
    life.movers.push(tricycle);
    let time = 0,
      back = 0;
    for (let x = -Infinity; time < 40 && jeepney.line === 0; time += 0.1) {
      stepStreet(world, 0.1);
      const at = placeOf(life, jeepney).x;
      back = Math.max(back, x - at);
      x = Math.max(x, at);
    }
    expect(back).toBeLessThan(0.1);
    expect(time).toBeLessThan(12);
    for (; time < 40 && tricycle.line === 1; time += 0.1) stepStreet(world, 0.1);
    expect(tricycle.line).toBe(0);
  });

  it('back out of a junction that both are in, as nobody turns round there', () => {
    const { world, life } = corner();
    const truck = driver(life, 'truck', -12, 1, 2, { rank: 0.2 }),
      jeepney = down(life, 'jeepney', 12, { rank: 0.1 });
    life.movers.push(truck, jeepney);
    const backs: number[] = [];
    for (let time = 0; time < MEET.locked + 5; time += 0.1) {
      for (const m of [truck, jeepney])
        for (const hold of life.junctionTable?.holds(m) ?? [])
          Object.assign(hold, { inside: true, since: hold.since ?? 0 });
      const { y } = placeOf(life, jeepney);
      stepStreet(world, 0.1);
      if (placeOf(life, jeepney).y > y + 1e-6) backs.push(time);
    }
    expect(backs[0]).toBeGreaterThan(MEET.locked - 1);
    expect(jeepney.dir).toBe(-1);
  });

  it('count for each of those it waits for, however many there are', () => {
    const { life } = corner();
    const jeepney = driver(life, 'jeepney', -12, 1, 2, { rank: 0.1 }),
      trucks = [0.2, 0.3].map((rank) => down(life, 'truck', 12 + 40 * rank, { rank }));
    const oncoming = life.oncoming as unknown as {
      step: number;
      keptOut: Map<Mover, { by: Set<Mover>; step: number }>;
      unlock(): void;
    };
    for (life.time = 0; life.time < MEET.locked + 1; life.time += 0.1) {
      const { step } = oncoming;
      oncoming.keptOut.set(jeepney, { by: new Set(trucks), step });
      for (const truck of trucks) oncoming.keptOut.set(truck, { by: new Set([jeepney]), step });
      oncoming.unlock();
      if (life.time < MEET.locked - 1) expect(life.oncoming.turnsBack(jeepney)).toBe(false);
      oncoming.step++;
    }
    expect(life.oncoming.turnsBack(jeepney)).toBe(true);
    expect(trucks.map((truck) => life.oncoming.turnsBack(truck))).toEqual([false, false]);
  });

  it('make way across a street too short to wait in', () => {
    const { world, life } = streetWorld(
      streetGeometry({
        width: 5,
        ends: [-120, 0],
        more: (b) => {
          b.line([spot(0), spot(0, 9)], LifeLine.roadMinor, 5, 8);
          b.line([spot(0, 9), spot(120, 9)], LifeLine.roadMinor, 5, 9);
          b.line([spot(0, -120), spot(0)], LifeLine.roadMinor, 5, 10, 1);
          b.line([spot(0, 120), spot(0, 9)], LifeLine.roadMinor, 5, 11, 1);
        },
      }),
    );
    const truck = driver(life, 'truck', -14, 1, 2, { rank: 0.2 }),
      jeepney = Object.assign(driver(life, 'jeepney', 14, -1, 2, { rank: 0.1 }), {
        line: 2,
        from: life.geo.starts[3]! - 1,
        d: 106 * streetPm,
        ...spot(14, 9),
      });
    life.movers.push(truck, jeepney);
    let time = 0;
    // Each goes where the other came from, and neither turns round.
    for (; time < 60 && (truck.line !== 2 || jeepney.line !== 0); time += 0.1)
      stepStreet(world, 0.1);
    expect(time).toBeLessThan(60);
    expect([truck.dir, jeepney.dir]).toEqual([1, -1]);
  });
});

describe('one that backs up', () => {
  it('goes back round the corner it came from, and takes it again', () => {
    const { world, life } = streetWorld(
      streetGeometry({
        width: 6,
        ends: [-120, 0],
        more: (b) => {
          b.line([spot(0), spot(0, 120)], LifeLine.roadMinor, 6, 8);
          b.line([spot(0), spot(120)], LifeLine.roadMinor, 6, 9);
        },
      }),
    );
    const south = 2,
      route = { from: 0, exits: [south] },
      car = driver(life, 'car', -20, 1, 5, { routing: { seed: 1, turns: 0, route } });
    life.movers.push(car);
    for (let i = 0; i < 200 && car.line === 0; i++) stepStreet(world);
    expect(car.line).toBe(1);
    // As if a wall had stopped it there.
    car.roadBackoff = 5;
    let farthest = Infinity,
      jump = 0;
    for (let i = 0, at = placeOf(life, car); i < 400 && car.roadBackoff !== undefined; i++) {
      stepStreet(world);
      const now = placeOf(life, car);
      jump = Math.max(jump, Math.hypot(now.x - at.x, now.y - at.y));
      farthest = Math.min(farthest, (at = now).x);
    }
    expect(car.line).toBe(0);
    expect(farthest).toBeLessThan(-3);
    expect(jump).toBeLessThan(0.3);
    for (let i = 0; i < 400 && car.line === 0; i++) stepStreet(world);
    expect([car.line, car.dir, car.routing?.turns]).toEqual([1, 1, 1]);
  });

  it('tries to go on once it finds no room behind it', () => {
    const { world, life } = streetWorld(streetGeometry({ width: 6 }));
    const car = driver(life, 'car', 0, 1, 5);
    life.movers.push(car);
    const { x, y } = life.pose(car),
      behind = (VEHICLES.car.length + 0.1) * streetPm;
    life.parked.push({ x: x - behind, y, hx: 1, hy: 0, vehicle: 'car', paint: 0 });
    car.roadBackoff = 3;
    stepStreet(world);
    stepStreet(world);
    expect(car.roadBackoff).toBeUndefined();
    for (let i = 0; i < 100; i++) stepStreet(world);
    expect(placeOf(life, car).x).toBeGreaterThan(5);
  });

  it('may be the very one that finds somebody in its way', () => {
    const { life } = streetWorld(streetGeometry({ width: 6 }));
    const car = driver(life, 'car', 0, 1, 5);
    life.movers.push(car);
    const start = placeOf(life, car).x;
    const guard = Object.assign((_: object, before?: object) => !before || !!car.roadBackoff, {
      contact: (m: Mover) => life.askBack(m),
    }) as GroundGuard;
    for (let i = 0; i < 20; i++) life.step(0.05, undefined, undefined, undefined, undefined, guard);
    expect(placeOf(life, car).x).toBeLessThan(start - 0.5);
  });
});

describe('one that means to turn round in the street', () => {
  /** How far another one that comes against it gets in so many seconds, m. */
  const passes = (seconds: number, held = false) => {
    const { life } = streetWorld(streetGeometry({ width: 8 }));
    const car = driver(life, 'car', 0, 1, 5),
      other = driver(life, 'car', 5, -1, 5);
    life.movers.push(car);
    // It would have to back up a meter first, and can't.
    const room = car.x - streetPm,
      turns = ((m: Mover) => m.dir === 1 || m.x <= room) as GroundGuard,
      stuck = ((m: Mover) => m !== car) as GroundGuard;
    const table = new JunctionTable();
    expect(life.recoverVehicle(car, turns, table, new Set(), undefined, 0.05)).toBe(false);
    life.movers.push(other);
    vi.spyOn(life.oncoming, 'vehicleLimit').mockImplementation((m) => held && m === car);
    for (let i = 0; i < seconds * 20; i++)
      life.step(0.05, undefined, undefined, undefined, undefined, stuck);
    return 5 - placeOf(life, other).x;
  };
  it('gets room for that from whoever comes against it', () => expect(passes(0.4)).toBeCloseTo(0));
  it('lets them by as long as it has to wait itself', () =>
    expect(passes(0.4, true)).toBeGreaterThan(1));
  it('lets them by if it gets nowhere', () => expect(passes(2)).toBeGreaterThan(1));
});
