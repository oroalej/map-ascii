import { describe, expect, it, vi } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import { LifeWorld, type TileLife } from './simulate';
import {
  driver,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetTile,
  streetWorld,
} from './testing/narrow-street';
import { worldTiles } from './testing/scenarios';
import { getsRound } from './tile/way-round';
import type { CraftType } from './vehicles';

/** Where the tile ends, m from its middle. */
const EDGE = 2048 / streetPm;
/** The way into a line: with it, or against it. */
const into = (line: number, dir: 1 | -1 = 1) => line * 2 + (dir === 1 ? 0 : 1);

describe('a dead end', () => {
  const street = (width: number, more?: (b: LifeBuilder) => void) =>
    streetWorld(
      streetGeometry({
        width: 6,
        ends: [-160, 0],
        more: (b) => {
          b.line([spot(0), spot(160)], LifeLine.roadMinor, 6, 8);
          b.line([spot(0), spot(0, 60)], LifeLine.roadMinor, width, 9);
          more?.(b);
        },
      }),
    ).life;

  it('keeps out who is too long to turn round in it', () => {
    const life = street(6);
    expect(life.deadEnds.traps('truck', into(2))).toBe(true);
    expect(life.deadEnds.traps('car', into(2))).toBe(false);
    expect(street(9).deadEnds.traps('truck', into(2))).toBe(false);
  });

  it('is one behind the next corner as well', () => {
    const life = street(9, (b) => b.line([spot(0, 60), spot(40, 60)], LifeLine.roadMinor, 6, 10));
    expect(life.deadEnds.traps('truck', into(2))).toBe(true);
  });

  it('is none where one can go round the block', () => {
    const life = street(6, (b) => {
      b.line([spot(0, 60), spot(40, 60)], LifeLine.roadMinor, 6, 10);
      b.line([spot(40, 60), spot(40, 100)], LifeLine.roadMinor, 6, 11);
      b.line([spot(40, 100), spot(0, 100), spot(0, 60)], LifeLine.roadMinor, 6, 12);
    });
    expect(life.deadEnds.traps('truck', into(2))).toBe(false);
  });

  it('is what no truck turns into, though cars do', () => {
    const turnsIn = (vehicle: 'truck' | 'car') =>
      Array.from({ length: 12 }, (_, seed) => {
        const world = streetWorld(
          streetGeometry({
            width: 6,
            ends: [-160, 0],
            more: (b) => {
              b.line([spot(0), spot(EDGE + 8)], LifeLine.roadMinor, 6, 8);
              b.line([spot(0), spot(0, 60)], LifeLine.roadMinor, 6, 9);
            },
          }),
        );
        const m = driver(world.life, vehicle, -30, 1, 7, { routing: { seed, turns: 0 } });
        world.life.movers.push(m);
        for (let time = 0; time < 15 && m.line === 0; time += 0.1) stepStreet(world.world, 0.1);
        return m.line;
      });
    expect(new Set(turnsIn('truck'))).toEqual(new Set([1]));
    expect(new Set(turnsIn('car'))).toEqual(new Set([1, 2]));
  });
});

describe('a corner between two walls', () => {
  /** A street from the west that goes on, and an alley to the south with a wall on either side. */
  const alley = (more?: (b: LifeBuilder) => void) =>
    streetWorld(
      streetGeometry({
        width: 6,
        ends: [-160, 0],
        more: (b) => {
          b.line([spot(0), spot(EDGE + 8)], LifeLine.roadMinor, 6, 8);
          b.line([spot(0), spot(0, EDGE + 8)], LifeLine.roadMinor, 4, 9);
          for (const [x0, x1] of [
            [-120, -2.2],
            [2.2, 120],
          ] as const)
            b.area('blocked', [
              [spot(x0, 3.2), spot(x1, 3.2), spot(x1, 60), spot(x0, 60), spot(x0, 3.2)],
            ]);
          more?.(b);
        },
      }),
    );

  it('is one that short vehicles get round, and long ones do not', () => {
    const { life } = alley();
    const round = (vehicle: CraftType) => getsRound(life, vehicle, into(0), into(2));
    expect([round('motorcycle'), round('tricycle')]).toEqual([true, true]);
    expect([round('bus'), round('truck')]).toEqual([false, false]);
    expect(getsRound(life, 'truck', into(0), into(1))).toBe(true);
  });

  it('is what nobody turns at who would get stuck there', () => {
    const { world, life } = alley();
    const goes = (vehicle: CraftType) =>
      Array.from({ length: 12 }, (_, seed) => {
        const m = driver(life, vehicle, -30, 1, 7, { routing: { seed, turns: 0 } });
        life.movers.splice(0, life.movers.length, m);
        for (let time = 0; time < 15 && m.line === 0; time += 0.1) stepStreet(world, 0.1);
        return m.line;
      });
    expect(new Set(goes('truck'))).toEqual(new Set([1]));
    expect(new Set(goes('tricycle'))).toEqual(new Set([1, 2]));
  });

  it('is looked at for one corner at a time, or where streets go in circles it would never end', () => {
    const { world, life } = alley((b) => {
      b.line([spot(0), spot(0, -40), spot(40, -40), spot(40)], LifeLine.roadMinor, 6, 10);
      b.line([spot(40), spot(0)], LifeLine.roadMinor, 6, 11);
    });
    const bicycle = driver(life, 'bicycle', -30, 1, 3);
    life.movers.push(bicycle);
    const drawn = vi.spyOn(life as { routeRng(): number }, 'routeRng');
    stepStreet(world);
    expect(bicycle.next).toBeDefined();
    expect(drawn).toHaveBeenCalledTimes(1);
  });

  it('is not looked at for everybody at once', () => {
    const { world, life } = alley();
    const kinds: CraftType[] = ['car', 'tricycle', 'motorcycle', 'jeepney', 'truck'];
    const queue = kinds.map((vehicle, i) => driver(life, vehicle, -12 * i - 5, 1, 3));
    life.movers.push(...queue.reverse());
    const knows = () => queue.map((m) => !!m.routing?.plan);
    stepStreet(world);
    // Whoever is at the corner has to know, and somebody else.
    expect(knows().at(-1)).toBe(true);
    expect(knows()).toContain(false);
    for (let i = 0; i < kinds.length; i++) stepStreet(world);
    expect(knows()).not.toContain(false);
  });

  it('makes a trap of the street before it, if that leads nowhere else', () => {
    const { life } = streetWorld(
      streetGeometry({
        width: 6,
        ends: [-160, -60],
        more: (b) => {
          b.line([spot(-60), spot(0)], LifeLine.roadMinor, 6, 8);
          b.line([spot(0), spot(0, EDGE + 8)], LifeLine.roadMinor, 4, 9);
          b.area('blocked', [
            [spot(-50, 3.2), spot(-2.2, 3.2), spot(-2.2, 60), spot(-50, 60), spot(-50, 3.2)],
          ]);
          b.area('blocked', [
            [spot(2.2, -20), spot(60, -20), spot(60, 60), spot(2.2, 60), spot(2.2, -20)],
          ]);
        },
      }),
    );
    expect(life.deadEnds.walledIn('truck', into(1))).toBe(true);
    expect(life.deadEnds.walledIn('tricycle', into(1))).toBe(false);
  });
});

it('sees a dead end in the next tile, once that is there', () => {
  const edge = EDGE,
    next = { ...streetTile, x: streetTile.x + 1 },
    end = edge + 40;
  const geo = streetGeometry({
    width: 6,
    ends: [edge - 200, edge - 60],
    more: (b) => {
      b.line([spot(edge - 60), spot(edge - 60, 80)], LifeLine.roadMinor, 6, 8);
      b.line([spot(edge - 60, 80), spot(edge - 160, 80)], LifeLine.roadMinor, 6, 9);
      b.line([spot(edge - 60), spot(edge + 8)], LifeLine.roadMinor, 6, 10);
    },
  });
  const beyond = (more?: (b: LifeBuilder) => void) => {
    const b = new LifeBuilder(),
      at = (x: number, y = 0) => ({ x: spot(x, y).x - 4096, y: spot(x, y).y });
    b.line([at(edge - 8), at(end)], LifeLine.roadMinor, 6, 10);
    more?.(b);
    return b.finish();
  };
  const world = new LifeWorld();
  world.sync([{ key: 'here', tile: streetTile, life: geo }]);
  const life = worldTiles(world).get('here')!;
  expect(life.deadEnds.traps('truck', into(3))).toBe(false);
  world.sync([
    { key: 'here', tile: streetTile, life: geo },
    { key: 'next', tile: next, life: beyond() },
  ]);
  expect(life.deadEnds.traps('truck', into(3))).toBe(true);
  expect(life.deadEnds.traps('car', into(3))).toBe(false);
  world.sync([{ key: 'here', tile: streetTile, life: geo }]);
  expect(life.deadEnds.traps('truck', into(3))).toBe(false);
});

describe('a street through two tiles without a corner', () => {
  /** A ring over the border, or with `ends` one that ends in the next tile. */
  const pair = (ends = false) => {
    const half = (x0: number, x1: number, shift: number) => {
      const b = new LifeBuilder(),
        at = (x: number, y: number) => ({ x: spot(x).x - shift, y: spot(0, y).y });
      const way = [at(x0, -30), at(x1, -30), at(x1, 30), at(x0, 30)];
      b.line(ends && shift ? way.slice(0, 2) : way, LifeLine.roadMinor, 6, 9);
      return b.finish();
    };
    const world = new LifeWorld();
    world.sync([
      { key: 'here', tile: streetTile, life: half(EDGE + 8, EDGE - 80, 0) },
      {
        key: 'next',
        tile: { ...streetTile, x: streetTile.x + 1 },
        life: half(EDGE - 8, EDGE + 80, 4096),
      },
    ]);
    return [...worldTiles(world).values()] as [TileLife, TileLife];
  };

  it('is no trap if it runs round in a circle', () => {
    const [here] = pair();
    for (const dir of [1, -1] as const)
      expect(here.deadEnds.walledIn('truck', into(0, dir))).toBe(false);
  });

  it('is one once a wall goes up at its end in the next tile', () => {
    const [here, next] = pair(true);
    expect(here.deadEnds.walledIn('truck', into(0, -1))).toBe(false);
    next.setLaneTerrain({ ...next.laneTerrain!, hits: () => true });
    expect(here.deadEnds.walledIn('truck', into(0, -1))).toBe(true);
  });
});

it('has a copy of a vehicle know its way, however many corners were tried in this step', () => {
  const { life } = streetWorld(
    streetGeometry({
      width: 6,
      ends: [-160, 0],
      more: (b) => {
        b.line([spot(0), spot(160)], LifeLine.roadMinor, 6, 8);
        b.line([spot(0), spot(0, 160)], LifeLine.roadMinor, 6, 9);
      },
    }),
  );
  const ghost = driver(life, 'car', -18, 1, 7, { routing: { seed: 1, turns: 0 } });
  life.roundsLeft = 0;
  life.hitches(ghost, 0, 1);
  expect(ghost.routing?.plan).toBeDefined();
});
