import { walkState } from '../signals';
import { justTurned, Turns, TURNS } from './turns';
import { describe, expect, it } from 'vitest';
import { dist } from '../../math';
import { LifeLine } from '../geometry';
import { crowdTown } from '../testing/crowd-town';
import { comesBy, drawExit, DRIFT, packedStreets } from '../tile/drift';
import type { Mover } from '../tile/actors';
import type { TileLife } from '../tile/tile-life';
import { curveTo } from './cabs';
import { goOn, onFoot } from './afoot';
import { alone, family } from './company';
import type { CrowdGround } from './ground';
import { LINES, longAs } from './lines';
import { afterMass, MASS } from './mass';
import { insideParts } from './streets';
import { platformBeside, wayOut } from './trains';
import { streetClear } from './walkers';

const open: CrowdGround = { at: () => 'open' };

describe('how many tricycles stand in line', () => {
  const hours = { from: 5, to: 22 };
  const at = (hour: Partial<Parameters<typeof longAs>[3]>) =>
    longAs(10, 1, hours, { minutes: 600, rush: 0, rain: 0, ...hour });
  it('is all there are while it is quiet, few in a rush, and none in the rain', () => {
    expect(at({})).toBe(10);
    expect(at({ rush: 1 })).toBe(10 * LINES.rush);
    expect(at({ rain: LINES.rain })).toBe(0);
    expect(at({ minutes: 23 * 60 })).toBe(LINES.night);
  });
});

describe('after Mass', () => {
  const mass = [{ weekdays: [0], starts: [540] }];
  const at = (minutes: number, weekday = 0) => afterMass(mass, { minutes, weekday });
  it('the streets fill at once and empty slowly', () => {
    const over = 540 + MASS.lasts;
    expect(at(over - 1)).toBe(0);
    expect(at(over)).toBe(0);
    expect(at(over + 0.1)).toBeGreaterThan(0.95);
    expect(at(over + MASS.leaves / 2)).toBeCloseTo(0.6);
    expect(at(over + MASS.leaves)).toBe(0);
    expect(at(over, 3)).toBe(0);
  });
});

describe('where the tide takes the traffic', () => {
  const town = crowdTown(420);
  const life = town.lives()[0]!;
  /** A corner where a side street meets the main one, and the ways to go on from there. */
  const { kinds, starts } = life.geo;
  const exitsAt = (corner: number) =>
    [...kinds].flatMap((kind, line) => {
      if (kind > LifeLine.roadMinor) return [];
      const last = starts[line + 1]! - 1;
      if (life.endKey(life.first(line)) === corner) return [line * 2];
      return life.endKey(last) === corner ? [line * 2 + 1] : [];
    });
  const main = [...kinds].findIndex(
    (kind, line) =>
      kind === LifeLine.roadMajor && exitsAt(life.endKey(life.first(line))).length > 2,
  );
  const exits = exitsAt(life.endKey(life.first(main)));
  const side = exits.findIndex((code) => kinds[code >> 1] === LifeLine.roadMinor);
  const drawn = (tide: number, vehicle: Mover['vehicle'], from = exits[side]! >> 1) => {
    const m = { vehicle, line: from } as Mover;
    life.drift = tide;
    const all = Array.from({ length: 400 }, (_, i) =>
      drawExit(life, m, life.first(main), exits, (i + 0.5) / 400),
    );
    life.drift = 0;
    return all.filter((code) => kinds[code >> 1] === LifeLine.roadMajor).length / all.length;
  };
  it('is out onto the main streets in the morning, and off them in the evening', () => {
    expect(exits.length).toBeGreaterThan(2);
    const quiet = drawn(0, 'tricycle');
    expect(drawn(1, 'tricycle')).toBeGreaterThan(quiet);
    expect(drawn(-1, 'tricycle')).toBeLessThan(quiet);
    // A bus keeps to its route.
    expect(drawn(1, 'bus')).toBe(quiet);
  });
  it('draws nobody into a street where they stand already', () => {
    const stood = life.movers.splice(0);
    const lines = exits
      .map((code) => code >> 1)
      .filter((line) => kinds[line] === LifeLine.roadMajor);
    const queue = (line: number) =>
      Array.from({ length: Math.ceil(life.lineLength(line) / life.perMeter / 5) }, () => ({
        ...{ kind: 'vehicle', vehicle: 'jeepney', line, v: 0, speed: 1 },
        dir: exits.includes(line * 2) ? 1 : -1,
      }));
    life.movers.push(...(lines.flatMap(queue) as Mover[]));
    life.packed = packedStreets(life);
    expect(drawn(1, 'tricycle')).toBe(drawn(0, 'tricycle'));
    // One alone only waits for its turn.
    life.movers.length = 1;
    expect(packedStreets(life).size).toBe(0);
    life.movers.splice(0, 1, ...stood);
    life.packed = undefined;
  });
  it('comes with more of it from the side streets, and later from the main ones', () => {
    expect(comesBy(LifeLine.roadMinor, 1)).toBe(DRIFT.comes);
    expect(comesBy(LifeLine.roadMajor, 1)).toBe(1);
    expect(comesBy(LifeLine.roadMajor, -1)).toBe(DRIFT.comes);
    for (const kind of [LifeLine.roadMinor, LifeLine.roadMajor]) expect(comesBy(kind, 0)).toBe(1);
  });
  it('draws whoever drives into a street that is out for the evening, not into a market', () => {
    const plain = { vehicle: 'car', line: main } as Mover,
      code = exits[side]!;
    const share = () =>
      Array.from({ length: 100 }, (_, i) =>
        drawExit(life, plain, life.first(main), exits, (i + 0.5) / 100),
      ).filter((one) => one === code).length;
    const before = share();
    const fills = (shoppers: object) => life.marketLines.set(code >> 1, { row: { shoppers }, full: 1 } as never); // prettier-ignore
    fills({ per_100m: 50, hours: [] });
    expect(share()).toBe(before);
    fills({ per_100m: 50, evening: { tables: [] }, stroll: { pace_mps: 3 } });
    expect(share()).toBeGreaterThan(before * 1.4);
    life.packed = new Set([code]);
    expect(share()).toBe(before);
    life.packed = undefined;
    life.marketLines.clear();
  });
  it('has tricycles turn to where people call for one', () => {
    const plain = { vehicle: 'tricycle', line: main } as Mover,
      code = exits[side]!;
    const share = (own: TileLife) =>
      Array.from({ length: 100 }, (_, i) =>
        drawExit(own, plain, own.first(main), exits, (i + 0.5) / 100),
      ).filter((one) => one === code).length;
    const before = share(life);
    life.called = { tricycle: new Map([[code, 1]]) };
    expect(share(life)).toBeGreaterThan(before * 1.4);
    // Whoever is sent for goes there straight, for so many turns.
    const sent = { ...plain, sought: 3, routing: { seed: 1, turns: 2 } },
      late = { ...sent, routing: { seed: 1, turns: 3 } },
      ways = (m: Mover) =>
        new Set([0.1, 0.4, 0.7, 0.95].map((on) => drawExit(life, m, life.first(main), exits, on)));
    expect([...ways(sent)]).toEqual([code]);
    expect(ways(late).size).toBeGreaterThan(1);
    life.called = undefined;
  });
});

describe('the ways of a crowd', () => {
  it('cuts streets where their tile ends', () => {
    const parts = [
      ...insideParts([
        { x: -100, y: 50 },
        { x: 300, y: 50 },
        { x: 5000, y: 50 },
      ]),
    ];
    expect(parts).toEqual([
      [
        { x: 0, y: 50 },
        { x: 300, y: 50 },
        { x: 4096, y: 50 },
      ],
    ]);
    expect([
      ...insideParts([
        { x: -100, y: 0 },
        { x: -20, y: 9 },
      ]),
    ]).toEqual([]);
  });

  it('takes a vehicle smoothly from one heading to another', () => {
    const [a, b] = [
      { x: 0, y: 0, hx: 1, hy: 0 },
      { x: 12, y: 3, hx: 1, hy: 0 },
    ];
    const { points, length } = curveTo(a, b);
    expect(points[0]).toMatchObject({ x: 0, y: 0 });
    expect(points.at(-1)).toMatchObject({ x: 12, y: 3 });
    expect(length).toBeGreaterThan(dist(a, b));
    expect(length).toBeLessThan(dist(a, b) * 1.1);
    for (let i = 1; i < points.length; i++) expect(points[i]!.x).toBeGreaterThan(points[i - 1]!.x);
  });

  it('leads out of a platform round whatever stands before it', () => {
    // A wall between the platform and the street, open at its far end.
    const wall: CrowdGround = { at: ({ x, y }) => (y > 4 && y < 6 && x < 20 ? 'wall' : 'open') };
    const platform = { at: { x: 0, y: 0 }, along: { x: 1, y: 0 }, out: { x: 0, y: 1 } };
    const gate = { x: 0, y: 12 };
    expect(wayOut(open, { x: 0, y: 2 }, platform, gate)).toEqual([gate]);
    const [via, last] = wayOut(wall, { x: 0, y: 2 }, platform, gate);
    expect(via!.x).toBeGreaterThan(20);
    expect(last).toEqual(gate);
    // It lies on the side with room, also if the street is on the other.
    const shut: CrowdGround = { at: ({ y }) => (y > 0 ? 'wall' : 'open') };
    expect(platformBeside(shut, { x: 0, y: 0 }, { x: 1, y: 0 }, gate).out.y).toBeLessThan(0);
    expect(platformBeside(open, { x: 0, y: 0 }, { x: 1, y: 0 }, gate).out.y).toBeGreaterThan(0);
  });

  it('crosses only where nothing comes', () => {
    const car = { x: 0, y: 0, hx: 1, hy: 0, v: 8, length: 4.5, width: 1.8 };
    const clear = (x: number, y = 0) => streetClear([car], { x, y }, 2, 3);
    expect(clear(20)).toBe(false);
    expect(clear(40)).toBe(true);
    expect(clear(-8)).toBe(true);
    expect(clear(20, 9)).toBe(true);
    expect(streetClear([{ ...car, v: 0 }], { x: 8, y: 0 }, 2, 3)).toBe(true);
  });

  it('has everyone turn as they walk, and look where they should once there', () => {
    const one = onFoot(
      { x: 0, y: 0 },
      { company: alone(3), seed: 3, rank: 0, umbrella: false, label: '', scene: 'line', pace: 1 },
    );
    Object.assign(one, { path: [{ x: 0, y: 2 }], faces: { x: -9, y: 2 } });
    let steps = 0;
    while (!goOn(one, 0.1)) {
      expect(Math.hypot(one.hx, one.hy)).toBeCloseTo(1);
      expect(++steps).toBeLessThan(30);
    }
    expect(one).toMatchObject({ x: 0, y: 2 });
    expect(steps).toBeGreaterThan(17);
    for (let i = 0; i < 10; i++) goOn(one, 0.1);
    expect(one.hx).toBeCloseTo(-1);
  });

  it('knows families by their children', () => {
    for (let seed = 1; seed < 40; seed++) {
      const them = family(seed);
      expect(them.length).toBeGreaterThan(1);
      expect(them.some(({ figure }) => figure === 'adult')).toBe(true);
    }
    expect(family(7)).toEqual(family(7));
  });
});

describe('when they set off over a street', () => {
  const tile = { tile: { z: 14, x: 0, y: 0 }, geo: { controlledCrossings: [] } } as never;
  const plan = { from: () => ({ x: 0, y: 0 }) } as never;

  it('all of them at once, and the rest of the time is for whoever drives', () => {
    const turns = new Turns(() => [tile]);
    const crossing = { from: 0, to: 8 };
    const open = Array.from({ length: 280 }, (_, i) =>
      turns.lets(crossing, { x: 5, y: 5 }, plan, { clock: i / 10 }),
    );
    expect(open.filter(Boolean).length / open.length).toBeCloseTo(TURNS.opens / TURNS.every, 1);
    // In one go each time, not now and then.
    expect(open.filter((now, i) => i && now !== open[i - 1]).length).toBeLessThanOrEqual(4);
  });

  it('at a light only as it turns', () => {
    const light = { id: 'a', at: [0, 0], seed: 7, midBlock: false, walk: 'a' } as never;
    let [walks, sets] = [0, 0];
    for (let clock = 10; clock < 400; clock += 0.1) {
      walks += +(walkState(7, clock, false, 'a') === 'walk');
      sets += +justTurned(light, { clock });
      if (justTurned(light, { clock })) expect(walkState(7, clock, false, 'a')).toBe('walk');
    }
    expect(sets).toBeGreaterThan(0);
    expect(sets).toBeLessThan(walks / 2);
  });
});
