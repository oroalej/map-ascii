import { describe, expect, it } from 'vitest';
import { kinematicsOf, MIDDLE_GAP_M, ROAD_MARGIN_M } from './config';
import { HOLE_LANES, HoleLanes, minds } from './pothole-lanes';
import { HITS } from './pothole-hits';
import type { Hole } from './potholes';
import type { Mover, TileLife } from './simulate';
import {
  driver,
  inTheWay,
  placeOf,
  stepStreet,
  streetGeometry,
  streetPm,
  streetWorld,
  trafficThrough,
} from './testing/narrow-street';
import { VEHICLES, type CraftType } from './vehicles';

const HALF = 160;
/** A hole `x` m on from the middle of the street the way its lane goes, from `inner` m beside the center line on. */
function holeAt(x: number, inner: number, width = 0.8, more: Partial<Hole> = {}): Hole {
  const { length = 1, side = 1 } = more;
  return {
    id: `${side}/${x}/${inner}`,
    seed: 1,
    section: {} as Hole['section'],
    ...{ x: 0, y: 0, hx: side, hy: 0, line: 0, side, length, width },
    ...{ from: HALF + x - length / 2, to: HALF + x + length / 2 },
    across: [inner, inner + width],
    ...{ depth: 0.7, level: 0, shut: false },
    ...more,
  };
}
/** Too wide for anyone to miss. */
const across = (x: number, more: Partial<Hole> = {}) => holeAt(x, 0.3, 2.6, more);

function street(holes: readonly Hole[] | undefined, geo = streetGeometry()) {
  const { world, life } = streetWorld(geo);
  // Its ground is known from the first step on.
  stepStreet(world);
  const lanes = holes && new HoleLanes(life);
  life.holes = lanes;
  const at = { holes: holes ?? [], atOnce: false };
  const settle = () => lanes?.step(at.holes, at.atOnce);
  settle();
  return { world, life, at, settle, lanes };
}
type Seen = { x: number; y: number; v: number };
/** Drive on until `x` m from the middle, and tell where it was at each step. */
function drive({ world, life, settle }: ReturnType<typeof street>, m: Mover, to = 80, dt = 0.05) {
  const seen: Seen[] = [];
  if (!life.movers.includes(m)) life.movers.push(m);
  for (let i = 0; i < 60 / dt; i++) {
    stepStreet(world, dt);
    settle();
    const { x, y } = placeOf(life, m);
    seen.push({ x: m.dir * x, y: m.dir * y, v: (m.v ?? m.speed) / streetPm });
    if (m.dir * x > to) return seen;
  }
  throw new Error(`${m.vehicle} doesn't get there`);
}
/** The hardest it brakes and speeds up, m/s², and the fastest it goes sideways, m/s. */
function motion(seen: readonly Seen[], dt = 0.05) {
  const by = (what: keyof Seen) => seen.slice(1).map((p, i) => (p[what] - seen[i]![what]) / dt);
  return {
    brakes: -Math.min(...by('v')),
    gathers: Math.max(...by('v')),
    sideways: Math.max(...by('y').map(Math.abs)),
  };
}
/** Whoever minds, and whoever doesn't. */
const RANK = { careful: 0, careless: rankOf(false) };
function rankOf(careful: boolean) {
  for (let rank = 0.01; ; rank += 0.01)
    if (
      (['car', 'motorcycle', 'tricycle', 'bus', 'bicycle'] as const).every(
        (vehicle) => minds({ kind: 'vehicle', vehicle, rank } as Mover) === careful,
      )
    )
      return rank;
}
const laneOfFirst = (life: TileLife, m: Mover) =>
  life.holes!.bend(m, m.vehicle!, 0, m.dir, m.lane, undefined);

describe('who minds potholes', () => {
  it('leaves about half of the drivers careless, and nobody on duty minds', () => {
    const share = (vehicle: CraftType) =>
      Array.from({ length: 2000 }, (_, i) => (i + 0.5) / 2000).filter(
        (rank) => !minds({ kind: 'vehicle', vehicle, rank } as Mover),
      ).length / 2000;
    expect(share('car')).toBeCloseTo(0.5, 1);
    expect(share('jeepney')).toBeCloseTo(0.5, 1);
    expect(share('motorcycle')).toBeLessThan(share('car'));
    expect(minds({ kind: 'person', rank: 0 } as Mover)).toBe(false);
    expect(minds({ kind: 'vehicle', vehicle: 'truck', rank: 0, service: {} } as Mover)).toBe(false); // prettier-ignore
    expect(minds({ kind: 'vehicle', vehicle: 'ambulance', rank: 0 } as Mover)).toBe(false); // prettier-ignore
  });
});

describe('a street without holes', () => {
  it('gives back exactly the lane and the pace it was asked for', () => {
    const lanes = street([]).lanes!;
    const { life } = street([holeAt(0, 1.7, 0.8, { side: -1 })]);
    for (const on of [lanes, life.holes!]) {
      const m = driver(life, 'car', -40, 1);
      const under = new Float32Array(321);
      expect(on.bend(m, 'car', 0, 1, 0.5, under)).toBe(under);
      expect(on.bend(m, 'car', 0, 1, 0.5, undefined)).toBeUndefined();
      expect(on.target(m, 123.456)).toBe(123.456);
    }
  });

  it('changes nothing for whoever does not care, nor for the other way', () => {
    const holes = [holeAt(0, 1.4), across(12)];
    for (const [dir, rank] of [
      [1, RANK.careless],
      [-1, RANK.careful],
    ] as const) {
      const [rough, plain] = [holes, undefined].map((there) => {
        const on = street(there);
        return drive(on, driver(on.life, 'car', -dir * 70, dir, 9, { rank }));
      });
      expect(rough).toEqual(plain);
    }
  });
});

describe('a driver who cannot get round a hole', () => {
  for (const vehicle of Object.keys(HITS_BY_KIND()) as CraftType[])
    it(`eases off and picks up speed again: ${vehicle}`, () => {
      const on = street([across(0)]);
      const m = driver(on.life, vehicle, -80, 1, 9);
      const seen = drive(on, m, 110);
      const { brakes, gathers, sideways } = motion(seen);
      expect(sideways).toBe(0);
      expect(brakes).toBeLessThan(HOLE_LANES.brake + 0.1);
      expect(gathers).toBeLessThan(kinematicsOf(vehicle).accel * 1.2);
      const { length } = VEHICLES[vehicle],
        axle = length * HITS.axle;
      const slowest = Math.min(...seen.map(({ v }) => v));
      expect(slowest).toBeGreaterThan(2.4);
      // Slow from when the front wheels go in until the rear ones are out.
      for (const { x, v } of seen)
        if (x > -0.5 - axle && x < 0.4 + axle) expect(v).toBeLessThan(slowest + 0.15);
      // It never brakes once more on the way, and is as fast again as before.
      const turned = seen.findIndex(({ v }) => v === slowest);
      seen.slice(1, turned).forEach(({ v }, i) => expect(v).toBeLessThan(seen[i]!.v + 0.06));
      expect(seen.at(-1)!.v).toBeGreaterThan(0.9 * seen[10]!.v);
    });

  it('goes slower through a deep one, a full one, and not at all for a shallow one', () => {
    const slowest = (more: Partial<Hole>) => {
      const on = street([across(0, more)]);
      return Math.min(...drive(on, driver(on.life, 'car', -60, 1, 9), 30).map(({ v }) => v));
    };
    const dry = slowest({ depth: 0.7 });
    expect(slowest({ depth: 1 })).toBeLessThan(dry - 0.3);
    expect(slowest({ depth: 0.7, level: 1 })).toBeLessThan(dry - 0.3);
    expect(slowest({ depth: 0.38 })).toBeGreaterThan(8.5);
  });

  it('does not speed up between two that are close', () => {
    const on = street([across(0), across(9)]);
    const seen = drive(on, driver(on.life, 'car', -60, 1, 9), 40);
    const between = seen.filter(({ x }) => x > 0 && x < 9).map(({ v }) => v);
    expect(Math.max(...between) - Math.min(...between)).toBeLessThan(0.1);
  });

  it('does not brake hard for one that opens right before it', () => {
    const on = street([]);
    const m = driver(on.life, 'car', -40, 1, 9);
    const before = drive(on, m, -4);
    on.at.holes = [across(0)];
    const { brakes } = motion([before.at(-1)!, ...drive(on, m, 40)]);
    expect(brakes).toBeLessThan(HOLE_LANES.brake + 0.1);
  });
});

/** Where the wheels of each kind are, m right of its middle. */
function HITS_BY_KIND(): Partial<Record<CraftType, readonly number[]>> {
  const both = (vehicle: CraftType) => [-1, 1].map((k) => k * VEHICLES[vehicle].width * HITS.track);
  return {
    ...{ car: both('car'), jeepney: both('jeepney'), bus: both('bus'), truck: both('truck') },
    ...{ motorcycle: [0], bicycle: [0], tricycle: [-0.32, 1.6 * HITS.track] },
  };
}
describe('a driver who has room', () => {
  const misses = (vehicle: CraftType, holes: readonly Hole[], dir: 1 | -1 = 1) => {
    const on = street(holes);
    const m = driver(on.life, vehicle, -dir * 80, dir, 9);
    const usual = drive(on, m, -60).at(-1)!.y;
    const seen = drive(on, m, 90);
    const { length, width } = VEHICLES[vehicle];
    for (const { x, y } of seen) {
      for (const hole of holes)
        for (const axle of [-1, 1])
          for (const track of HITS_BY_KIND()[vehicle]!) {
            const at = x + axle * length * HITS.axle + HALF;
            if (at < hole.from || at > hole.to) continue;
            const [inner, outer] = hole.across;
            expect(y + track + HITS.tire <= inner || y + track - HITS.tire >= outer).toBe(true);
          }
      expect(y - width / 2).toBeGreaterThan(MIDDLE_GAP_M - 0.02);
      expect(y + width / 2).toBeLessThan(3 - ROAD_MARGIN_M + 0.02);
    }
    expect(seen.at(-1)!.y).toBeCloseTo(usual, 6);
    const { sideways, brakes } = motion(seen);
    expect(brakes).toBeLessThan(0.3);
    return { most: Math.max(...seen.map(({ y }) => Math.abs(y - usual))), sideways };
  };

  it.each([
    ['car', 1.7, 0.8],
    ['jeepney', 1.7, 0.75],
    ['motorcycle', 1.3, 0.8],
    ['tricycle', 1.8, 0.5],
    ['bicycle', 1.9, 0.8],
  ] as const)('steers round it with every wheel: %s', (vehicle, inner, width) => {
    for (const dir of [1, -1] as const) {
      const { most, sideways } = misses(vehicle, [holeAt(0, inner, width, { side: dir })], dir);
      expect(most).toBeGreaterThan(0.1);
      expect(sideways).toBeLessThan(0.75);
    }
  });

  it('goes no further aside than it has to, and stays put if no wheel would go in', () => {
    expect(misses('car', [holeAt(0, 2.1, 0.4)]).most).toBeLessThan(0.42);
    expect(misses('car', [holeAt(0, 0.95, 1)]).most).toBe(0);
    expect(misses('motorcycle', [holeAt(0, 1.75, 0.8)]).most).toBe(0);
  });

  it('takes several in a row in one calm line', () => {
    const row = [-24, -17, -9, -4, 3, 8, 16].map((x, i) =>
      holeAt(x, [1.7, 1.9, 1.65][i % 3]!, 0.7),
    );
    for (const vehicle of ['car', 'motorcycle', 'tricycle'] as const) {
      const on = street(row);
      const seen = drive(on, driver(on.life, vehicle, -80, 1, 9), 90);
      let [turns, way] = [0, 0];
      seen.slice(1).forEach(({ y }, i) => {
        const goes = Math.abs(y - seen[i]!.y) < 1e-4 ? way : Math.sign(y - seen[i]!.y);
        if (goes !== way) turns++;
        way = goes;
      });
      // Out once and back once.
      expect(turns).toBeLessThanOrEqual(2);
    }
  });

  it('leaves its lane alone near the end of the street, a corner and the next tile', () => {
    const lane = (holes: readonly Hole[], geo = streetGeometry()) => {
      const on = street(holes, geo);
      return laneOfFirst(on.life, driver(on.life, 'car', 0, 1));
    };
    expect(lane([holeAt(0, 1.7)])).toBeDefined();
    expect(lane([holeAt(-HALF + 15, 1.7)])).toBeUndefined();
    const over = lane([holeAt(-HALF + 45, 1.7)])!;
    expect([...over.slice(0, 20)].every((shift) => shift === 0)).toBe(true);
    // The tile ends 297 m from the middle.
    const long = streetGeometry({ ends: [-HALF, 330] });
    const edge = lane([holeAt(275, 1.7)], long)!;
    expect(edge[HALF + 275]).toBeGreaterThan(0.3);
    const [from, to] = [HALF + 2048 / streetPm - 2, edge.length];
    expect([...edge.slice(from, to)].every((shift) => shift === 0)).toBe(true);
  });

  it('gives the same array as long as nothing changes, whatever is under it', () => {
    const on = street([holeAt(0, 1.7)]);
    const m = driver(on.life, 'car', 0, 1);
    const under = new Float32Array(321).fill(0.02);
    const lane = on.life.holes!.bend(m, 'car', 0, 1, 0.5, under)!;
    on.settle();
    expect(on.life.holes!.bend({ ...m }, 'car', 0, 1, 0.5, under)).toBe(lane);
    expect(lane[HALF]).toBeGreaterThan(0.3);
    expect(lane[60]).toBeCloseTo(0.02, 6);
    // The next day's holes are other objects, but the same.
    on.at.holes = on.at.holes.map((hole) => ({ ...hole, level: 1 }));
    on.settle();
    expect(on.life.holes!.bend(m, 'car', 0, 1, 0.5, under)).toBe(lane);
  });
});

describe('holes that come and go', () => {
  it('moves nobody sideways at once, wherever on its way round it is', () => {
    const [here, moved] = [[holeAt(0, 1.7)], [holeAt(6, 1.3, 0.6)]];
    for (const vehicle of ['car', 'bicycle'] as const)
      for (const from of [-12, 0, 7])
        for (const [before, after] of [
          [here, []],
          [[], here],
          [here, moved],
          [here, [holeAt(0, 1.7, 0.8, { shut: true })]],
        ] as const) {
          const on = street(before);
          const m = driver(on.life, vehicle, -60, 1, 8);
          const seen = drive(on, m, from);
          on.at.holes = after;
          seen.push(...drive(on, m, 70));
          expect(motion(seen).sideways).toBeLessThan(0.75);
          expect(seen.at(-1)!.y).toBeCloseTo(seen[0]!.y, 6);
          // It is with all others again.
          const other = driver(on.life, vehicle, 0, 1, 8, { rank: 1e-9 });
          expect(laneOfFirst(on.life, m)).toBe(laneOfFirst(on.life, other));
        }
  });

  it('keeps a standing vehicle where it is', () => {
    const on = street([holeAt(0, 1.7)]);
    const m = driver(on.life, 'car', -60, 1, 8);
    drive(on, m, -5);
    const at = placeOf(on.life, m);
    on.at.holes = [];
    on.settle();
    const now = placeOf(on.life, m);
    expect(now.y).toBeCloseTo(at.y, 6);
    expect(now.hy).toBeCloseTo(at.hy, 6);
  });

  it('waits for the day to settle while they fly by', () => {
    const on = street([holeAt(0, 1.7)]);
    const m = driver(on.life, 'car', -40, 1);
    const lane = laneOfFirst(on.life, m);
    on.at.atOnce = true;
    for (let day = 0; day < 5; day++) {
      on.at.holes = [holeAt(day, 1.7)];
      on.settle();
      expect(laneOfFirst(on.life, m)).toBe(lane);
    }
    on.settle();
    expect(laneOfFirst(on.life, m)).not.toBe(lane);
  });

  it('has none that are beside road works', () => {
    const on = street([holeAt(-30, 1.7), holeAt(90, 1.7)]);
    const m = driver(on.life, 'car', -140, 1);
    const free = laneOfFirst(on.life, m)!;
    expect(free[HALF - 30]).toBeGreaterThan(0.3);
    on.world.narrows.set('test', [inTheWay()]);
    for (let i = 0; i < 100; i++) {
      stepStreet(on.world);
      on.settle();
    }
    expect(on.world.narrows.get('pit')!.placed).toBe(true);
    const beside = laneOfFirst(on.life, m)!;
    expect(beside[HALF - 30]).toBe(0);
    expect(beside[HALF + 90]).toBeGreaterThan(0.3);
  });
});

describe('traffic', () => {
  const both = ([1, -1] as const).flatMap((side) => [
    holeAt(-16, 1.7, 0.8, { side }),
    holeAt(-4, 1.3, 1.1, { side, length: 1.6, depth: 0.9 }),
    holeAt(9, 1.9, 0.6, { side }),
    across(30, { side }),
  ]);

  it('gets through both ways, and nobody stands or touches another', () => {
    const on = street(both);
    const { longest, sideways, through } = trafficThrough(
      on.world,
      on.life,
      inTheWay({ id: 'none' }),
      { seconds: 70, hz: 15, every: 5, tick: on.settle },
    );
    expect(longest).toBeLessThan(1);
    expect(sideways).toBeLessThan(0.8);
    // Without the holes it is eight as well.
    expect(through.east + through.west).toBeGreaterThan(6);
  });

  it('overtakes someone slow there, and gets back into its lane without a hop', () => {
    const on = street([holeAt(-20, 1.7), holeAt(-6, 1.6), holeAt(10, 1.7), holeAt(40, 1.7)]);
    const slow = driver(on.life, 'bicycle', -95, 1, 5, { rank: 0.5 });
    const fast = driver(on.life, 'car', -120, 1, 9);
    on.life.movers.push(slow, fast);
    let [passed, was] = [false, placeOf(on.life, fast)];
    for (let i = 0; i < 700 && placeOf(on.life, fast).x < 130; i++) {
      stepStreet(on.world);
      on.settle();
      passed ||= !!fast.maneuver;
      const now = placeOf(on.life, fast);
      expect(Math.abs(now.y - was.y) / 0.05).toBeLessThan(2);
      was = now;
    }
    expect(passed).toBe(true);
    expect(was.x).toBeGreaterThan(placeOf(on.life, slow).x + 10);
    expect(was.y).toBeCloseTo(1.5, 1);
  });

  it('goes past road works among holes, and past the place once they are gone', () => {
    const on = street(both);
    const pit = inTheWay();
    on.world.narrows.set('test', [pit]);
    let done = false;
    const { longest, through } = trafficThrough(on.world, on.life, pit, {
      ...{ seconds: 80, hz: 15, every: 8 },
      tick: (time) => {
        on.settle();
        if (time < 45 || done) return;
        done = true;
        on.world.narrows.set('test', []);
        on.at.holes = both.filter(({ from }) => from > HALF + 8);
      },
    });
    expect(longest).toBeLessThan(45);
    expect(through.east + through.west).toBeGreaterThan(4);
    expect(on.world.narrows.get('pit')).toBeUndefined();
  });
});
