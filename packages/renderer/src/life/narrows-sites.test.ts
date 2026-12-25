import { describe, expect, it } from 'vitest';
import { tileToLngLat } from '../raster/geometry';
import { lngLatToTile } from '../raster/tile-space';
import { LifeLine } from './geometry';
import { narrowFits, NARROWS } from './narrows';
import type { LifeWorld, Mover } from './simulate';
import {
  driver,
  inTheWay,
  place,
  placeOf,
  reachesInto,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetTile,
  streetWorld,
  trafficThrough,
} from './testing/narrow-street';
import { worldTiles } from './testing/scenarios';
import { VEHICLES } from './vehicles';

const street = (options: Parameters<typeof streetGeometry>[0]) =>
  streetWorld(streetGeometry(options), options?.tile);
const view = (x0: number, x1: number) => {
  const [w, n] = place(x0, -40),
    [e, s] = place(x1, 40);
  return { bounds: [w, s, e, n] as [number, number, number, number], spawnMarginM: 0 };
};

/** Everyone who drives, and how far east of the middle of the street, m, whichever tile has them. */
const everyone = (world: LifeWorld) =>
  [...worldTiles(world).values()].flatMap((life) =>
    life.movers
      .filter((m) => m.vehicle)
      .map((m) => {
        const p = life.pose(m),
          at = lngLatToTile(streetTile, ...tileToLngLat(life.tile, p));
        return { m, at: (at.x - spot(0).x) / streetPm };
      }),
  );

describe('where a street may be narrow', () => {
  it('is on any straight road that two of the widest can pass each other on', () => {
    for (const [width, fits] of [
      [4, false],
      [5, true],
      [6, true],
      [8, true],
      [10, true],
    ] as const) {
      const { world, life } = street({ width });
      const pit = inTheWay({ across: [0.3, width / 2] });
      expect(narrowFits(life, pit), `${width} m`).toBe(fits);
      world.narrows.set('test', [pit]);
      stepStreet(world);
      expect(world.narrows.get('pit'), `${width} m`).toMatchObject({ fits, placed: fits });
    }
  });

  it('is never where it takes the whole road', () => {
    const { world, life } = street({});
    const pit = inTheWay({ across: [-2, 2] });
    expect(narrowFits(life, pit)).toBe(false);
    world.narrows.set('test', [pit]);
    stepStreet(world);
    expect(world.narrows.get('pit')).toMatchObject({ fits: false, placed: false });
  });

  it('keeps off junctions, dead ends, lights, rails and crossings', () => {
    // How far from something the stops, some 21 m from the middle, still keep clear of it.
    const near = 30,
      far = 45;
    const things: Record<string, (x: number) => Parameters<typeof streetGeometry>[0]> = {
      'a dead end': (x) => ({ ends: [-160, x + 12] }),
      'a junction': (x) => ({
        ends: [-160, x],
        more: (b) => {
          for (const end of [spot(x + 100), spot(x, 100), spot(x, -100)])
            b.line([spot(x), end], LifeLine.roadMinor, 6);
        },
      }),
      lights: (x) => ({ more: (b) => b.signal(spot(x), 4, 0, 90, true) }),
      rails: (x) => ({ more: (b) => b.line([spot(x, -100), spot(x, 100)], LifeLine.rail, 3) }),
    };
    for (const [name, at] of Object.entries(things)) {
      expect(narrowFits(street(at(near)).life, inTheWay()), `${name} near`).toBe(false);
      expect(narrowFits(street(at(far)).life, inTheWay()), `${name} further off`).toBe(true);
    }
    const crossing = (x: number) =>
      street({
        more: (b) => {
          b.line([spot(x, -40), spot(x, 40)], LifeLine.path, 3);
          b.area('crossing', [
            [spot(x - 1.5, -3), spot(x + 1.5, -3), spot(x + 1.5, 3), spot(x - 1.5, 3)],
          ]);
        },
      }).life;
    expect(narrowFits(crossing(15), inTheWay())).toBe(false);
    expect(narrowFits(crossing(45), inTheWay())).toBe(true);
  });

  it('keeps off a stop, but not off someone who hails a ride just now', () => {
    const { life } = street({});
    const { sites } = life.scenes;
    const wait = (kind: 'stop' | 'curb') =>
      sites.splice(0, sites.length, { ...spot(8, 4), kind, modes: 1, road: 0 } as (typeof sites)[number]); // prettier-ignore
    wait('stop');
    expect(narrowFits(life, inTheWay())).toBe(false);
    wait('curb');
    expect(narrowFits(life, inTheWay())).toBe(true);
  });

  it('keeps inside one tile of the deepest zoom, whatever the zoom', () => {
    const edge = (4096 - 2048) / streetPm;
    for (const tile of [streetTile, { z: 15, x: 27596, y: 15133 }]) {
      const { life } = street({ ends: [-600, 600], tile });
      expect(narrowFits(life, inTheWay({ at: place(edge - 35) }))).toBe(false);
      expect(narrowFits(life, inTheWay({ at: place(edge - 60) }))).toBe(true);
    }
  });

  it('is on the street that runs that way, and only on a road', () => {
    const { life } = street({});
    expect(narrowFits(life, inTheWay({ at: place(0, 4) }))).toBe(false);
    expect(narrowFits(life, inTheWay({ heading: [0, 1] }))).toBe(false);
    expect(narrowFits(life, inTheWay({ heading: [-1, 0] }))).toBe(true);
    expect(narrowFits(street({ kind: LifeLine.path }).life, inTheWay())).toBe(false);
  });
});

describe('a narrow that comes and goes', () => {
  it.each([
    ['where they take turns', {}, {}],
    ['where everyone keeps to their own side', { width: 14, kind: LifeLine.roadMajor }, { across: [3.6, 7] }], // prettier-ignore
    ['where all go one way', { oneway: 1 }, {}],
  ] as const)('waits for the street to empty, and moves nobody aside %s', (_, road, more) => {
    const { world, life } = street(road);
    const pit = inTheWay(more);
    // Everyone sees the whole street.
    world.updateView(view(-200, 200));
    let asked = 0,
      placed = 0,
      gone = 0;
    const { sideways, through } = trafficThrough(world, life, pit, {
      hz: 12,
      seconds: 75,
      edge: 75,
      ways: 'oneway' in road ? [1] : [1, -1],
      lanes: 'width' in road ? [0.2, 0.8] : [0.5],
      tick: (time) => {
        const state = world.narrows.get('pit');
        if (time >= 10 && !asked) {
          world.narrows.set('test', [pit]);
          asked = time;
        } else if (state?.placed) placed ||= time;
        else if (placed && !state) gone ||= time;
        if (time >= 45) world.narrows.set('test', []);
      },
    });
    expect(placed - asked).toBeGreaterThan(1);
    expect(placed - asked).toBeLessThan(NARROWS.patience.hold);
    expect(gone).toBeGreaterThan(45);
    expect(gone).toBeLessThan(75);
    // Only as they drive, m/s: nobody is put anywhere. One way there are two lanes to change.
    expect(sideways).toBeLessThanOrEqual('oneway' in road ? 2 : 1.6);
    expect(Math.min(through.east, 'oneway' in road ? 9 : through.west)).toBeGreaterThan(2);
    // And nothing is left of it.
    expect(world.narrows.size).toBe(0);
    expect(life.narrows).toBeUndefined();
  });

  it('is there at once where nobody sees it, without those who were in the way', () => {
    const { world, life } = street({});
    world.updateView(view(-150, -60));
    stepStreet(world);
    const inWay = driver(life, 'car', -2, 1),
      seen = driver(life, 'car', -80, 1);
    life.movers.push(inWay, seen);
    for (let i = 0; i < 10; i++) stepStreet(world);
    world.narrows.set('test', [inTheWay()]);
    for (let i = 0; i < 40; i++) stepStreet(world);
    expect(world.narrows.get('pit')?.placed).toBe(true);
    expect(life.movers).toEqual([seen]);
  });

  it.each([
    ['where they take turns', {}],
    ['where all go one way', { oneway: 1 }],
  ] as const)('is there before anyone sees the street, whoever is by it %s', (_, road) => {
    const { world, life } = street(road);
    // Too fast to stop, between the stops, and past them but not back in its lane yet.
    const [late, inside, past] = [-23, 0, 14].map((at) => driver(life, 'motorcycle', at, 1, 11));
    const other = driver(life, 'car', 26, -1, 11);
    life.movers.push(late!, inside!, past!);
    if (!('oneway' in road)) life.movers.push(other);
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    expect(world.narrows.get('pit')?.placed).toBe(true);
    const left = 'oneway' in road ? [late] : [late, other];
    expect(life.movers).toEqual(left);
    const passed = new Set<Mover>();
    for (let i = 0; i < 30 * 12 && passed.size < left.length; i++) {
      stepStreet(world, 1 / 12);
      expect(life.movers.filter((m) => life.narrows!.inside(m)).length).toBeLessThan(2);
      for (const m of life.movers) {
        const body = { ...placeOf(life, m), ...VEHICLES[m.vehicle!] };
        expect(reachesInto(body, [-4, 4], [0.3, 3]), `${m.vehicle}`).toBe(false);
        if (m.dir * body.x > 22) passed.add(m);
      }
    }
    expect(passed.size).toBe(left.length);
  });

  it('is not put on a vehicle parked in plain view, nor held back by one that nobody sees', () => {
    for (const [seen, placed] of [
      [true, false],
      [false, true],
    ] as const) {
      const { world, life } = street({ width: 8 });
      const parked = { ...spot(0, 3), hx: 1, hy: 0, vehicle: 'car' as const, paint: 0 };
      life.parked.push(parked);
      const pit = inTheWay({ across: [0.3, 4] });
      expect(narrowFits(life, pit)).toBe(false);
      world.updateView(seen ? view(-100, 100) : view(-150, -100));
      for (let i = 0; i < 10; i++) stepStreet(world);
      world.narrows.set('test', [pit]);
      for (let i = 0; i < 40; i++) stepStreet(world);
      expect(world.narrows.get('pit')?.placed).toBe(placed);
      expect(life.parked).toHaveLength(seen ? 1 : 0);
    }
  });

  it('stands where it is told next only once it has left', () => {
    const { world, life } = street({});
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    world.updateView(view(-200, 200));
    for (let i = 0; i < 10; i++) stepStreet(world);
    const inWay = driver(life, 'car', 2, -1);
    life.movers.push(inWay);
    stepStreet(world);
    world.narrows.set('test', [inTheWay({ at: place(12) })]);
    stepStreet(world);
    const rings = () => [...world.narrows.rings()].map((r) => r[0]![0]);
    const [old] = rings();
    expect(old).toBeLessThan(place(0)[0]);
    let steps = 0;
    while (rings()[0] === old && steps++ < 400) stepStreet(world);
    expect(placeOf(life, inWay).x).toBeLessThan(-18);
    for (let i = 0; i < 200 && !world.narrows.get('pit')?.placed; i++) stepStreet(world);
    expect(rings()).toHaveLength(1);
    expect(rings()[0]).toBeGreaterThan(place(0)[0]);
  });

  it('leaves room for a queue before the next one on its street, whoever had that dug up', () => {
    const { world } = street({ width: 7, ends: [-290, 290] });
    const dug = (id: string, x: number, y = 0) =>
      inTheWay({ id, at: place(x, y), across: [0.6, 4.2], length: 19 });
    world.narrows.set('test', [dug('here', -60)]);
    world.narrows.set('another', [dug('near', 32), dug('far', 80)]);
    for (let i = 0; i < 40; i++) stepStreet(world);
    const placed = () => ['here', 'near', 'far'].map((id) => world.narrows.get(id)?.placed);
    expect(placed()).toEqual([true, false, true]);
    world.narrows.set('test', []);
    world.narrows.set('another', [dug('near', 32)]);
    for (let i = 0; i < 40; i++) stepStreet(world);
    expect(placed()).toEqual([undefined, true, undefined]);
    // All of one's own are gone at once, and nobody else's.
    world.narrows.set('test', [dug('here', -100)]);
    stepStreet(world);
    world.narrows.drop('another');
    expect([...world.narrows.all()].map(({ id }) => id)).toEqual(['here']);
    expect(world.narrows.size).toBe(1);
  });

  it('is asked for as often as one likes, for as long as nothing changes', () => {
    const { world } = street({});
    const pit = inTheWay();
    world.narrows.set('test', [pit]);
    stepStreet(world);
    const { version } = world.narrows;
    for (let i = 0; i < 20; i++) {
      world.narrows.set('test', [{ ...pit }]);
      stepStreet(world);
    }
    expect(world.narrows.version).toBe(version);
    world.narrows.set('another', [inTheWay({ id: 'elsewhere', at: place(0, 500) })]);
    stepStreet(world);
    expect(world.narrows.get('pit')?.placed).toBe(true);
    expect(world.narrows.get('elsewhere')).toBeUndefined();
    expect(world.narrows.get('nothing')).toBeUndefined();
  });

  it('is no trap by the edge of what moves, neither while the view ends near by nor when it is back', () => {
    const { world, life } = street({ width: 7, ends: [-290, 290] });
    const [all, near] = [view(-290, 200), view(-290, -105)];
    world.updateView(all);
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    // From 100 m out of view on, 5 m before the middle, everyone stands still.
    const stuck = driver(life, 'car', -2, 1),
      across = driver(life, 'jeepney', 40, -1),
      queue = [-50, -65].map((at) => driver(life, 'car', at, 1));
    life.movers.push(stuck, across, ...queue);
    world.updateView(near);
    for (let i = 0; i < 20 * 12; i++) stepStreet(world, 1 / 12, near.bounds);
    expect(placeOf(life, across).x).toBeCloseTo(40);
    expect(life.movers).toEqual([across]);
    // Someone is in there as the visitor comes back.
    const next = driver(life, 'car', -35, 1);
    life.movers.push(next);
    for (let i = 0; i < 20 * 12 && placeOf(life, next).x < -12; i++)
      stepStreet(world, 1 / 12, near.bounds);
    expect(life.narrows!.inside(next)).toBe(true);
    world.updateView(all);
    for (let i = 0; i < 30 * 12; i++) {
      stepStreet(world, 1 / 12, all.bounds);
      expect(life.movers.filter((m) => life.narrows!.inside(m)).length).toBeLessThan(2);
    }
    expect(placeOf(life, next).x).toBeGreaterThan(22);
    expect(placeOf(life, across).x).toBeLessThan(-22);
  });

  it('lets nobody pile up just past it, where everyone stands still, to be in the way later', () => {
    const { world, life } = street({ width: 7, ends: [-290, 290] });
    const [all, near] = [view(-290, 200), view(-290, -66)];
    world.updateView(all);
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    // Some 8 m past the stop for those who come out.
    world.updateView(near);
    const cars = [-40, -60, -80].map((at) => driver(life, 'car', at, 1));
    life.movers.push(...cars);
    for (let i = 0; i < 40 * 12; i++) stepStreet(world, 1 / 12, near.bounds);
    // Others may have come in for them, but those are on their way.
    for (const car of cars) expect(life.movers).not.toContain(car);
    for (const m of life.movers) expect(m.v).toBeGreaterThan(0);
    life.movers.length = 0;
    const both = [driver(life, 'car', -60, 1), driver(life, 'jeepney', 80, -1)] as const;
    life.movers.push(...both);
    world.updateView(all);
    for (let i = 0; i < 40 * 12; i++) stepStreet(world, 1 / 12, all.bounds);
    expect(placeOf(life, both[0]).x).toBeGreaterThan(30);
    expect(placeOf(life, both[1]).x).toBeLessThan(-30);
  });

  it('stays while the tiles change under it, and so does everyone by it', () => {
    const { world } = street({});
    world.updateView(view(-200, 200));
    world.narrows.set('test', [inTheWay()]);
    stepStreet(world);
    const lifeOf = (key: string) => worldTiles(world).get(key)!;
    const life = lifeOf('street');
    for (const [kind, at, dir] of [
      ['car', -70, 1],
      ['bus', -90, 1],
      ['motorcycle', 60, -1],
      ['jeepney', 75, -1],
    ] as const)
      life.movers.push(driver(life, kind, at, dir));
    for (let i = 0; i < 160; i++) stepStreet(world);
    const waiting = world.narrows.get('pit')!.waiting;
    expect(waiting[0] + waiting[1]).toBeGreaterThan(0);
    const where = () => new Map(everyone(world).map(({ m, at }) => [m.vehicle, at] as const));
    const before = where();
    const tile = { z: 15, x: 27596, y: 15133 };
    world.sync([{ key: 'wider', tile, life: streetGeometry({ tile }) }]);
    const wide = lifeOf('wider');
    expect(world.narrows.get('pit')?.placed).toBe(true);
    expect(wide.narrows).toBeDefined();
    const after = where();
    expect(after.size).toBe(before.size);
    for (const [vehicle, x] of before)
      expect(Math.abs(after.get(vehicle)! - x), `${vehicle}`).toBeLessThan(0.2);
    const passed = new Set<Mover>();
    for (let i = 0; i < 1200; i++) {
      stepStreet(world);
      for (const { m } of everyone(world)) if (wide.narrows!.inside(m)) passed.add(m);
    }
    expect(passed.size).toBeGreaterThanOrEqual(3);
  });

  it('has those from the next tile wait for it as well', () => {
    const edge = 2048 / streetPm,
      next = { ...streetTile, x: streetTile.x + 1 };
    const { world, life } = street({ ends: [-100, edge + 8] });
    world.sync([
      { key: 'street', tile: streetTile, life: life.geo },
      {
        key: 'next',
        tile: next,
        life: streetGeometry({ tile: next, ends: [edge - 8, edge + 300] }),
      },
    ]);
    const other = worldTiles(world).get('next')!;
    life.movers.length = other.movers.length = other.parked.length = 0;
    // As near to the edge as one may be.
    const middle = edge - 50;
    const pit = inTheWay({ at: place(middle) });
    expect(narrowFits(life, pit)).toBe(true);
    world.narrows.set('test', [pit]);
    for (const at of [-26, -40, -52]) life.movers.push(driver(life, 'jeepney', middle + at, 1));
    for (const at of [20, 34, 50]) {
      const car = driver(life, 'bus', edge + at, -1);
      const x = other.geo.coords[other.geo.starts[0]! * 2 + 2]!;
      other.movers.push({ ...car, x: car.x - 4096, d: x - (car.x - 4096) });
    }
    const passed = new Set<Mover>();
    let sides = 0;
    for (let i = 0; i < 70 * 20; i++) {
      stepStreet(world);
      const inside = everyone(world).filter(({ at }) => Math.abs(at - middle) < 12);
      if (new Set(inside.map(({ m }) => m.hx > 0)).size > 1) sides++;
      for (const { m } of inside) passed.add(m);
    }
    expect(sides).toBe(0);
    expect([...passed].map((m) => m.vehicle).sort()).toEqual([
      'bus',
      'bus',
      'bus',
      'jeepney',
      'jeepney',
      'jeepney',
    ]);
  });
});
