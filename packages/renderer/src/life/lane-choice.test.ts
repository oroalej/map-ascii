import { describe, expect, it, vi } from 'vitest';
import { LANE, laneLayout } from './config';
import { LifeLine } from './geometry';
import { bornLane, homeLane, laneFlow, lanesWanted } from './lane-choice';
import { bodiesOverlap, type Body } from './occupancy';
import type { Mover, TileLife } from './simulate';
import {
  driver,
  placeOf,
  spot,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
} from './testing/narrow-street';
import { VEHICLES, type CraftType } from './vehicles';

const HZ = 20;
type Street = ReturnType<typeof streetWorld>;
type Seen = { x: number; right: number; v: number; signal?: string };
const bodyOf = (life: TileLife, m: Mover): Body => ({
  ...placeOf(life, m),
  length: VEHICLES[m.vehicle!].length,
  width: VEHICLES[m.vehicle!].width,
});

/**
 * Runs a street until `until`, for at most `seconds`, and says where `m` has been: how far on, how
 * far to the right of the middle (m), how fast (m/s) and what it showed. Throws where two meet.
 */
function watch(
  { world, life }: Street,
  m: Mover,
  seconds: number,
  until: (seen: Seen) => boolean = () => false,
) {
  const path: Seen[] = [];
  for (let step = 0; step < seconds * HZ; step++) {
    stepStreet(world, 1 / HZ);
    const bodies = life.movers.map((o) => ({ o, body: bodyOf(life, o) }));
    for (const [i, { o, body }] of bodies.entries())
      for (const other of bodies.slice(i + 1))
        if (bodiesOverlap(body, other.body, 0))
          throw new Error(`${o.vehicle} runs into ${other.o.vehicle} at ${step / HZ} s`);
    const { x, y } = placeOf(life, m);
    path.push({
      x: x * m.dir,
      right: y * m.dir,
      v: (m.v ?? 0) / streetPm,
      signal: m.laneSignal,
    });
    if (until(path.at(-1)!)) break;
  }
  return path;
}
const signals = (path: Seen[]) =>
  path.map((p) => p.signal).filter((s, i, all) => s && s !== all[i - 1]);
const routing = (seed: number) => ({ routing: { seed, turns: 0 } });

const oneway = (more: Parameters<typeof streetGeometry>[0] = {}) =>
  streetWorld(streetGeometry({ width: 8, oneway: 1, ...more }));

describe('which lane a driver wants', () => {
  it('has the big and slow ones on the right, and the others mostly', () => {
    for (const kind of ['tricycle', 'jeepney', 'bus', 'truck', 'bicycle'] as CraftType[])
      for (const draw of [0, 0.3, 0.99])
        for (const width of [5, 8, 9.6, 14]) {
          const { count } = laneLayout(width, 1);
          expect(Math.floor(bornLane(kind, draw) * count)).toBe(count - 1);
          expect(homeLane(kind, 0, count)).toBe(count - 1);
        }
    const right = Array.from({ length: 100 }, (_, i) => bornLane('car', i / 100) >= 0.5);
    expect(right.filter(Boolean).length).toBeGreaterThan(80);
    // Nobody lives in the leftmost lane; where there are three, the middle one will do.
    expect([homeLane('car', 0, 2), homeLane('car', 0.1, 3), homeLane('car', 0.9, 3)]).toEqual([
      1, 1, 2,
    ]);
    expect(homeLane('car', 0.2, 1)).toBe(0);
  });

  it('is held up by whoever is slow and near', () => {
    expect(laneFlow(8, 200, 0)).toBe(8);
    expect(laneFlow(8, 8, 2)).toBeCloseTo(3);
    expect(laneFlow(8, -3, 2)).toBe(2);
  });

  it('passes on the left, on the right where the left is no better, and comes back', () => {
    // Three lanes, in the middle one.
    expect(lanesWanted(1, 1, [8, 3, 8], 8)).toEqual([0, 2]);
    expect(lanesWanted(1, 1, [3, 3, 8], 8)).toEqual([2]);
    expect(lanesWanted(1, 1, [3.5, 3, 3.5], 8)).toEqual([]);
    expect(lanesWanted(1, 1, [8, 8, 8], 8)).toEqual([]);
    // Back to the right, unless that is where it is held up.
    expect(lanesWanted(0, 1, [8, 8], 8)).toEqual([1]);
    expect(lanesWanted(0, 1, [8, 5], 8)).toEqual([]);
    // Before a turn, to the lane on its side, though it costs a little.
    expect(lanesWanted(1, 1, [6, 8], 8, 0)).toEqual([0]);
    expect(lanesWanted(1, 1, [8 - LANE.turnLose - 1, 8], 8, 0)).toEqual([]);
    expect(lanesWanted(0, 1, [8, 8], 8, 0)).toEqual([]);
  });
});

describe('a one-way street of two lanes', () => {
  it.each(['motorcycle', 'tricycle', 'car'] as const)(
    'has a %s pass two slow jeepneys on the left and come back to the right',
    (kind) => {
      const street = oneway(),
        { life } = street;
      const slow = [-80, -68].map((at) =>
        driver(life, 'jeepney', at, 1, 3, { lane: 0.9, rank: 0.3 }),
      );
      const m = driver(life, kind, -120, 1, 9, { lane: 0.9, ...routing(1) });
      life.movers.push(...slow, m);
      const path = watch(street, m, 40, ({ x }) => x > 60);
      expect(path.at(-1)!.x).toBeGreaterThan(60);
      expect(path[0]!.right).toBeCloseTo(2);
      // It may swing out a hand's breadth further as it picks up speed.
      expect(Math.min(...path.map((p) => p.right))).toBeCloseTo(-2.1, 0);
      expect(path.at(-1)!.right).toBeCloseTo(2, 1);
      expect(signals(path)).toEqual(['left', 'right']);
      // It pulls out in time: at no moment does it drive as slowly as they do.
      expect(Math.min(...path.map((p) => p.v))).toBeGreaterThan(
        (3.2 * slow[0]!.speed) / streetPm / 3,
      );
    },
  );

  it.each(['motorcycle', 'tricycle', 'car', 'jeepney'] as const)(
    'has a %s go round a jeepney that stands there for its passengers',
    (kind) => {
      const street = oneway(),
        { life } = street;
      const stands = driver(life, 'jeepney', 0, 1, 6, { lane: 0.9, v: 0 });
      vi.spyOn(life.scenes, 'held').mockImplementation((m) => m === stands);
      const m = driver(life, kind, -90, 1, 8, { lane: 0.9, ...routing(1) });
      life.movers.push(stands, m);
      const path = watch(street, m, 40, ({ x }) => x > 60);
      expect(placeOf(life, stands).x).toBeCloseTo(0, 1);
      expect(path.at(-1)!.x).toBeGreaterThan(60);
      expect(path.at(-1)!.right).toBeCloseTo(2, 1);
      expect(Math.min(...path.map((p) => p.v))).toBeGreaterThan(1);
    },
  );

  it('has it stay behind while the left lane is taken', () => {
    const street = oneway(),
      { life } = street;
    const slow = driver(life, 'jeepney', -100, 1, 3, { lane: 0.9 }),
      m = driver(life, 'car', -112, 1, 9, { lane: 0.9, ...routing(1) });
    // A row of others passes no faster, right beside them.
    const beside = [-90, -98, -106, -114, -122, -130].map((at) =>
      driver(life, 'car', at, 1, 3, { lane: 0.1, speed: slow.speed, v: slow.speed }),
    );
    life.movers.push(slow, m, ...beside);
    const path = watch(street, m, 15);
    expect(Math.min(...path.map((p) => p.right))).toBeCloseTo(2, 1);
    expect(path.at(-1)!.x).toBeLessThan(placeOf(life, slow).x);
  });

  it('has nobody change lanes for no reason', () => {
    const street = oneway(),
      { life } = street;
    const m = driver(life, 'car', -120, 1, 8, { lane: 0.9, ...routing(1) });
    life.movers.push(m, driver(life, 'car', -80, 1, 8, { lane: 0.9 }));
    expect(signals(watch(street, m, 20))).toEqual([]);
  });
});

describe('someone alongside', () => {
  /** The hardest a driver brakes on the way, m/s². */
  const hardest = (path: Seen[]) =>
    Math.max(...path.slice(1).map(({ v }, i) => (path[i]!.v - v) * HZ));

  it('has nobody move over into them where the street is mapped in two pieces', () => {
    for (const ahead of [3, 5, 6]) {
      const street = oneway({
          ends: [-160, 0],
          more: (b) => b.line([spot(0), spot(160)], LifeLine.roadMajor, 8, 7, 1),
        }),
        { life } = street;
      const beside = driver(life, 'car', -24, 1, 6, { lane: 0.9, ...routing(1) }),
        m = driver(life, 'car', -24 - ahead, 1, 6, { lane: 0.9, chosenLane: 0.25, ...routing(1) });
      life.movers.push(beside, m);
      expect(hardest(watch(street, m, 12, ({ x }) => x > 40))).toBeLessThan(6);
    }
  });

  it('has nobody back on the right before a bicycle there is behind them', () => {
    const street = oneway(),
      { life } = street;
    const bicycle = driver(life, 'bicycle', -80, 1, 8, { lane: 0.9, ...routing(1) }),
      slow = driver(life, 'jeepney', -95, 1, 4.5, { lane: 0.9, ...routing(1) }),
      m = driver(life, 'car', -112, 1, 8, { lane: 0.9, ...routing(1) });
    life.movers.push(bicycle, slow, m);
    const path = watch(street, m, 40, ({ x }) => x > 90);
    expect(path.at(-1)!.x).toBeGreaterThan(90);
    expect(hardest(path)).toBeLessThan(6);
  });
});

describe('a wide street both ways', () => {
  it.each([10, 12, 14])('has them pass on their own half of %s m', (width) => {
    const street = streetWorld(streetGeometry({ width, kind: LifeLine.roadMajor })),
      { life } = street;
    const slow = driver(life, 'jeepney', -80, 1, 3, { lane: 0.9 }),
      m = driver(life, 'tricycle', -100, 1, 9, { lane: 0.9, ...routing(1) });
    const others = [-40, 0, 40, 80, 120].map((at) =>
      driver(life, 'car', at, -1, 8, { lane: 0.9, ...routing(2) }),
    );
    life.movers.push(slow, m, ...others);
    const path = watch(street, m, 40, ({ x }) => x > 60);
    expect(path.at(-1)!.x).toBeGreaterThan(60);
    const left = Math.min(...path.map((p) => p.right));
    expect(left).toBeLessThan(width / 8 + 0.05);
    expect(left).toBeGreaterThan(VEHICLES.tricycle.width / 2 + 0.2);
    expect(path.at(-1)!.right).toBeGreaterThan((width / 8) * 2.5);
  });
});

describe('a short street before a crossing', () => {
  /** 46 m of it from x = 0, one way, with a street of the same width before it. */
  const short = (more: Parameters<typeof streetGeometry>[0] = {}) =>
    streetWorld(streetGeometry({ width: 8, oneway: 1, ends: [-140, 0], ...more }));
  const onLine = (life: TileLife, line: number, vehicle: CraftType, at: number, more = {}) => {
    const start = life.geo.starts[line]!;
    return driver(life, vehicle, at, 1, 6, {
      line,
      from: start,
      d: spot(at).x - life.geo.coords[start * 2]!,
      ...more,
    });
  };

  it('is long enough to get round someone who stands there', () => {
    const street = short({
        more: (b) => {
          b.line([spot(0), spot(46)], LifeLine.roadMinor, 8, 7, 1);
          b.line([spot(46), spot(140)], LifeLine.roadMinor, 8, 7, 1);
          b.line([spot(46, -80), spot(46)], LifeLine.roadMinor, 6, 8);
          b.line([spot(46), spot(46, 80)], LifeLine.roadMinor, 6, 8);
        },
      }),
      { life } = street;
    const stands = onLine(life, 1, 'jeepney', 20, { lane: 0.9, v: 0 });
    vi.spyOn(life.scenes, 'held').mockImplementation((m) => m === stands);
    const m = driver(life, 'tricycle', -60, 1, 8, { lane: 0.9, ...routing(1) });
    life.movers.push(stands, m);
    const path = watch(street, m, 40, ({ x }) => x > 40);
    expect(path.at(-1)!.x).toBeGreaterThan(40);
    expect(Math.min(...path.map((p) => p.right))).toBeLessThan(-1.9);
    expect(Math.min(...path.map((p) => p.v))).toBeGreaterThan(0.8);
  });

  it.each([
    ['left', 0.9, -2],
    ['right', 0.1, 2],
  ] as const)('gets a car that turns %s into the lane on that side', (side, lane, right) => {
    for (let seed = 1; ; seed++) {
      const street = short({
          more: (b) => {
            b.line([spot(0), spot(0, -80)], LifeLine.roadMinor, 8, 8);
            b.line([spot(0), spot(0, 80)], LifeLine.roadMinor, 8, 8);
          },
        }),
        { life } = street;
      const m = driver(life, 'car', -110, 1, 8, { lane, ...routing(seed * 1_000_003) });
      life.movers.push(m);
      const path = watch(street, m, 25, ({ x }) => x > -10);
      expect(path.at(-1)!.x).toBeGreaterThan(-10);
      if (m.routing!.plan?.side !== side) {
        expect(seed).toBeLessThan(12);
        continue;
      }
      expect(path.at(-1)!.right).toBeCloseTo(right, 0);
      return;
    }
  });
});
