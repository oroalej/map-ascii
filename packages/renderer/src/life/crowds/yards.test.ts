import type { RuntimeTerminal } from '@atlas/shared';
import { beforeAll, describe, expect, it } from 'vitest';
import { dist, type Point } from '../../math';
import { lngLatToTile } from '../../raster/tile-space';
import { bodiesOverlap, PolygonIndex } from '../occupancy';
import { crowdTown, HOUSES, STREETS, type CrowdTown } from '../testing/crowd-town';
import { at, home, streetTile } from '../testing/service';
import type { Mover } from '../tile/actors';
import { VEHICLES } from '../vehicles';
import { follow, type CabTraffic } from './cabs';
import { laneAt, laneIn, onward } from './stands';
import { onYards } from './yard-ground';
import { brushes, comingUp, freeOf, inTheWay, toBay, wayBy, YARDS } from './yards';

const NOON = 12 * 60;
type Place = readonly [number, number];
const all = (...of: Place[]) => of.map((p) => at(p));
/** In the middle of a block: a row at its north side, the bay south of that, the gate in the east. */
const TERMINAL: RuntimeTerminal = {
  hours: { from: 5, to: 18 },
  rows: [
    { craft: 'jeepney', from: at([360, 300]), to: at([400, 300]), facing: 180 },
    { craft: 'van', from: at([330, 350]), to: at([330, 335]), facing: 90 },
  ],
  lines: [
    {
      ...{ row: 0, bay: at([440, 335]), facing: 90, bound: ['market'] },
      enters: all([500, 305], [494, 311], [440, 312], [420, 312]),
      leaves: all([492, 335], [499, 340]),
      queue: all([435.5, 335], [415, 335]),
      walks: all([304, 360], [400, 360]),
      busy: { from: 15, to: 17, waiting: 20 },
    },
  ],
};
const townAt = (minutes: number, terminal = TERMINAL) => {
  const town = crowdTown(minutes, 2, 0, undefined, undefined, [terminal]);
  town.until(() => false, 1);
  return town;
};
const rides = (t: CrowdTown) => [...t.parts().yards.vehicles()];
const people = (t: CrowdTown) => [...t.parts().yards.people()].map(([who]) => who);
type OwnRide = Point & {
  hx: number;
  hy: number;
  aboard: number;
  on: number;
  way?: { curve: { length: number } };
  mover: object;
};
type OwnPlace = Point & { hx: number; hy: number; ride?: OwnRide | undefined };
type OwnLine = {
  row: { places: OwnPlace[] };
  fares: object[];
  ride?: OwnRide;
  out: object[];
  comes?: { ride: OwnRide; place: OwnPlace };
};
/** The line of the yard, for the tests that have to know how full its first one is. */
const line = (t: CrowdTown) => {
  const { all } = t.parts().yards as unknown as {
    all: { lines: OwnLine[] }[];
  };
  return all[0]!.lines[0]!;
};

describe('the yard of a terminal', () => {
  let t: CrowdTown;
  beforeAll(() => void (t = townAt(NOON)));

  it('has jeepneys and vans side by side, and one in the bay', () => {
    const { ground } = t.parts().net,
      bodies = rides(t).map(({ ride }) => ({ ...ride, ...VEHICLES[ride.craft] }));
    expect(new Set(bodies.map(({ craft }) => craft))).toEqual(new Set(['jeepney', 'van']));
    expect(bodies.length).toBeGreaterThan(8);
    for (const [i, one] of bodies.entries()) {
      expect(ground.at(one, one.width, one, one.length)).toBe('open');
      for (const other of bodies.slice(0, i)) expect(bodiesOverlap(one, other, 0.2)).toBe(false);
    }
    const seen = t.sees().filter(({ vehicle }) => vehicle === 'van');
    expect(seen.length).toBeGreaterThan(0);
    expect(seen[0]!.fieldLabel).toMatch(/terminal/);
  });

  it('only the one in the bay calls, for where it is bound', () => {
    // Not while somebody gets in.
    t.until(() => rides(t).some(({ calls }) => calls), 30);
    expect(rides(t).filter(({ calls }) => calls).map(({ ride }) => ride.bound)).toEqual(['market']); // prettier-ignore
  });

  it('the first one leaves once it is full, into the traffic, and the next one takes its place', () => {
    const own = line(t),
      first = own.ride!;
    first.aboard = YARDS.seats.jeepney;
    const waiting = rides(t).filter(({ ride }) => ride.craft === 'jeepney').length;
    t.until(() => own.out.length > 0, 20);
    expect(own.out).toEqual([first]);
    t.until(() => !own.out.length, 90);
    expect(t.lives().some((life) => life.movers.includes(first.mover as never))).toBe(true);
    t.until(() => !!own.ride && !own.ride.way, 60);
    expect(own.ride).toBeDefined();
    expect(own.ride).not.toBe(first);
    expect(rides(t).filter(({ ride }) => ride.craft === 'jeepney').length).toBeGreaterThanOrEqual(waiting - 1); // prettier-ignore
  });

  it('stays in the bay while somebody drives where its way leads', () => {
    const own = line(t),
      { yards } = t.parts() as unknown as { yards: { letsOut(...of: unknown[]): boolean } };
    const ride = own.ride!,
      ahead = { x: ride.x + ride.hx * 8, y: ride.y + ride.hy * 8 };
    const lets = (cars: object[]) => yards.letsOut(own, ride, 0.1, () => cars);
    const car = { ...ahead, hx: 0, hy: 1, v: 5, length: 4.4, width: 1.8 };
    expect(lets([])).toBe(true);
    expect(lets([car])).toBe(false);
    expect(lets([{ ...car, y: car.y - 10 }])).toBe(false);
    expect(lets([{ ...car, y: car.y - 10, hy: -1 }])).toBe(true);
    // Not for good.
    Object.assign(ride, { tries: 60 });
    expect(lets([car])).toBe(true);
    Object.assign(ride, { tries: 0 });
  });

  it('another one that drives by turns in, and backs into a free place', () => {
    const own = line(t),
      { places } = own.row;
    // Somebody comes down the street, a little way before the gate.
    const { net, yards } = t.parts(),
      { traffic } = yards as unknown as { traffic: CabTraffic };
    const from = { ...net.plan.from(home, lngLatToTile(home, ...at([500, 285]))), hx: 0, hy: 1 };
    const lane = laneAt(net.plan, t.lives(), (life, p) => traffic.owns(life, p), from, from)!;
    const { mover } = places[0]!.ride!;
    places[0]!.ride = undefined;
    expect(traffic.handBack(lane.life, mover as Mover, lane.line, lane.dir, lane.at, 4)).toBe(true);
    t.until(() => !!own.comes, 30);
    const { ride, place } = own.comes!;
    // Not to wait for all of the way.
    ride.on = ride.way!.curve.length - 5;
    let back = 0;
    const [was, now] = [{ x: 0, y: 0 }, ride];
    Object.assign(was, { x: now.x, y: now.y });
    t.until(
      () => !own.comes,
      60,
      0.05,
      () => {
        back += Math.max(0, (was.x - now.x) * now.hx + (was.y - now.y) * now.hy);
        Object.assign(was, { x: now.x, y: now.y });
      },
    );
    expect(place.ride).toBe(ride);
    expect(ride).toMatchObject({ x: place.x, y: place.y, hx: place.hx, hy: place.hy });
    expect(back).toBeGreaterThan(3);
  });

  it('the map’s own lines keep away', () => {
    const { yards, lines } = t.parts();
    for (const { stand } of lines.all)
      for (const middle of yards.middles)
        expect(dist(stand.at, middle)).toBeGreaterThan(YARDS.clears);
  });
});

describe('who waits at a terminal', () => {
  it('stands in a long line when it is busy, one behind the other', () => {
    const t = townAt(16 * 60),
      standing = people(t);
    expect(standing.length).toBeGreaterThan(12);
    expect(standing.length).toBeLessThanOrEqual(21);
    const [first, last] = [standing[0]!, standing.at(-1)!];
    expect(dist(first, last)).toBeGreaterThan(8);
    expect(people(townAt(NOON)).length).toBeLessThan(standing.length);
  });

  it('nobody leaves sooner after another than the pack says', () => {
    const [only] = TERMINAL.lines,
      t = townAt(NOON, { ...TERMINAL, lines: [{ ...only!, every: 10 }] }),
      own = line(t) as ReturnType<typeof line> & { since: number };
    own.since = 0;
    own.ride!.aboard = YARDS.seats.jeepney;
    t.until(() => own.out.length > 0, 8);
    expect(own.out).toEqual([]);
    own.since = 601;
    t.until(() => own.out.length > 0, 8);
    expect(own.out).toHaveLength(1);
  });

  it('nobody stands there at night, but some are parked', () => {
    const t = townAt(23 * 60);
    expect(people(t)).toEqual([]);
    expect(rides(t).some(({ calls }) => calls)).toBe(false);
    expect(rides(t).length).toBeGreaterThan(5);
  });
});

describe('once a terminal has closed', () => {
  const [only] = TERMINAL.lines,
    /** The last line of the day is still there when it closes. */
    late = { ...TERMINAL, lines: [{ ...only!, busy: { from: 17, to: 18, waiting: 20 } }] };

  it('a full one still leaves when more wait than it has seats, and the next one takes the rest', () => {
    const t = townAt(18 * 60 - 1, late),
      own = line(t),
      first = own.ride!,
      waiting = own.fares.length;
    expect(waiting).toBeGreaterThan(8);
    first.aboard = YARDS.seats.jeepney - 2;
    t.env.minutes = 18 * 60 + 1;
    t.until(() => own.out.includes(first), 40);
    expect(own.out).toEqual([first]);
    expect(own.fares.length).toBeGreaterThan(waiting - 8);
    t.until(() => !!own.ride && !own.ride.way && own.ride.aboard > 3, 60, 0.1);
    expect(own.ride?.aboard).toBeGreaterThan(3);
    // With the last of them in it that one goes too, and no other comes over.
    const last = own.ride!;
    own.fares.length = 0;
    t.until(() => !own.out.length && !own.ride, 60, 0.1);
    expect(own.ride).toBeUndefined();
    expect(own.row.places.some(({ ride }) => ride === last)).toBe(false);
  });

  it('those who still wait are fetched, also when no other one is left in the row', () => {
    const t = townAt(18 * 60 - 1, late),
      own = line(t);
    t.env.minutes = 18 * 60 + 1;
    t.step();
    const asks = () => {
      const { yards, net } = t.parts();
      for (const life of t.lives()) life.called = undefined;
      yards.call(net, { near: () => true } as never);
      return t.lives().some(({ called }) => called?.jeepney?.size);
    };
    t.until(() => false, 1);
    expect(asks()).toBe(false);
    own.ride = undefined;
    for (const place of own.row.places) place.ride = undefined;
    expect(asks()).toBe(true);
    own.fares.length = 0;
    expect(asks()).toBe(false);
  });

  it.each([0, 1])('nobody new comes, neither for jeepneys nor for vans (%i)', (row) => {
    const coming = (minutes: number) => {
      const t = townAt(minutes, { ...TERMINAL, lines: [{ ...only!, row }] }),
        { walkers, yards } = t.parts();
      const { comers } = line(t) as unknown as { comers: { then: unknown } };
      let many = 0;
      t.until(
        () => many > 0,
        45,
        0.1,
        () => (many += walkers.all.filter(({ then }) => then === comers.then).length),
      );
      return many + [...yards.people()].length;
    };
    expect(coming(NOON)).toBeGreaterThan(0);
    expect(coming(18 * 60 + 1)).toBe(0);
  });
});

it('nothing drives out into a street that an event has for itself, until that is over', () => {
  const t = townAt(NOON),
    own = line(t),
    first = own.ride!;
  const everywhere = new PolygonIndex(),
    [near, far] = [-50, 900];
  everywhere.add([
    [
      { x: near, y: near },
      { x: far, y: near },
      { x: far, y: far },
      { x: near, y: far },
    ],
  ]);
  t.world.trafficClosure = () => everywhere;
  first.aboard = YARDS.seats.jeepney;
  own.row.places[0]!.ride = undefined;
  const { yards, net } = t.parts();
  t.until(() => own.out.length > 0, 15, 0.1);
  expect(own.out).toEqual([]);
  expect(own.ride).toBe(first);
  for (const life of t.lives()) life.called = undefined;
  yards.call(net, { closed: () => true } as never);
  expect(t.lives().some(({ called }) => called?.jeepney?.size)).toBe(false);
  t.world.trafficClosure = () => undefined;
  t.until(() => own.out.length > 0, 20);
  expect(own.out).toEqual([first]);
});

it('a yard waits for its own tile, and then somebody waits in it', () => {
  const t = townAt(16 * 60),
    beside = { ...home, x: home.x + 1 };
  const [own, other] = [home, beside].map((tile) => streetTile(STREETS, tile, undefined, HOUSES));
  t.world.sync([other!]);
  t.crowds().clear();
  t.until(() => false, 1);
  expect(rides(t)).toEqual([]);
  t.world.sync([other!, own!]);
  t.until(() => false, 1);
  expect(rides(t).length).toBeGreaterThan(8);
  expect(people(t).length).toBeGreaterThan(8);
});

it('whoever came in from the traffic is missed there once the yard is gone, in its place too', () => {
  const t = townAt(NOON),
    { yards } = t.parts(),
    { traffic } = yards as unknown as { traffic: CabTraffic };
  const parked = rides(t).filter(({ ride }) => ride !== (line(t).ride as never));
  const [{ ride }] = parked as [(typeof parked)[0]];
  ride.mover.extra = undefined;
  const gone: Mover[] = [];
  Object.assign(traffic, { gone: (mover: Mover) => gone.push(mover) });
  yards.clear();
  expect(gone).toEqual([ride.mover]);
});

it('a place that is kept for one of another line is not free', () => {
  const [a, b, c] = [{ ride: {} }, {}, {}],
    row = { places: [a, b, c] },
    lines = [{ row }, { row, comes: { place: b } }];
  expect(freeOf({ lines } as never, lines[0] as never)).toEqual([c]);
});

it('a way goes by all of its places, from one heading to another', () => {
  const by: Point[] = [{ x: 10, y: 0 }, { x: 10, y: 10 }]; // prettier-ignore
  const { points, along, length } = wayBy({ x: 0, y: 0, hx: 1, hy: 0 }, by, { x: 0, y: 10, hx: -1, hy: 0 }); // prettier-ignore
  expect(points).toHaveLength(along.length);
  expect(along.at(-1)).toBeCloseTo(length);
  for (const p of by) expect(Math.min(...points.map((q) => dist(p, q)))).toBeLessThan(0.01);
});

it('two move about at once only where their ways are apart', () => {
  const ride = (x: number, y: number) => {
    const from = { x, y, hx: 1, hy: 0 },
      way = { curve: wayBy(from, [], { ...from, x: x + 30 }), to: 'bay' };
    return { ...from, on: 0, way } as never;
  };
  const yard = { lines: [{ ride: ride(0, 0), out: [] }] } as never;
  expect(inTheWay(yard, ride(10, 3))).toBe(true);
  expect(inTheWay(yard, ride(10, 9))).toBe(false);
  expect(inTheWay({ lines: [{ out: [] }] } as never, ride(0, 0))).toBe(false);
});

it('stops short of one that stands where any part of it would touch that', () => {
  const from = { x: 0, y: 0, hx: 1, hy: 0 },
    ride = { ...from, on: 0, craft: 'jeepney' } as never,
    curve = wayBy(from, [], { ...from, x: 30 });
  const { length, width } = VEHICLES.jeepney;
  const stands = (x: number, y: number, v = 0) => [{ x, y, hx: -1, hy: 0, v, length: 2.6, width: 1.6 }]; // prettier-ignore
  const near = length / 2 + 1.3 + 0.5;
  expect(brushes(ride, curve, () => stands(near, width / 2 + 0.6))).toBe(true);
  expect(brushes(ride, curve, () => stands(near, width / 2 + 0.9))).toBe(false);
  expect(brushes(ride, curve, () => stands(near + 1, 0))).toBe(false);
  // Those that drive are looked at further ahead, and from one that it touches already it gets away.
  expect(brushes(ride, curve, () => stands(near, 0, 5))).toBe(false);
  expect(brushes(ride, curve, () => stands(0, width / 2))).toBe(false);
});

it('pulls out of a row without sweeping over the ones beside it, wherever the bay is', () => {
  const { length, width } = VEHICLES.jeepney,
    apart = width + YARDS.gap,
    from = { x: 0, y: 0, hx: 1, hy: 0 };
  const beside = [-2, -1, 1, 2].map((n) => ({ ...from, y: n * apart, length, width }));
  for (const y of [-12, -9, 0, 9, 12])
    for (const hx of [-1, 1]) {
      const curve = toBay(from, [], { x: hx < 0 ? 4 : 18, y, hx, hy: 0 });
      // Up to the bay itself, which may lie beside the row here.
      for (let on = 0; on < Math.min(curve.length, 14); on += 0.25) {
        const at = { ...from, on };
        follow(at, curve);
        expect(beside.some((one) => bodiesOverlap(one, { ...at, length, width }, 0))).toBe(false);
      }
    }
});

it('nobody pulls out while another comes along, round the corner either', () => {
  const { net } = townAt(NOON).parts(),
    link = net.streets.links.find(({ length, from }) => length > 40 && from.links.length > 2)!,
    before = link.from.links.map(({ back }) => back).find((one) => one !== link.back)!;
  const car = (on: typeof link, at: number, v = 6) => [
    { ...onward(on, at), v, length: 4.4, width: 1.8 },
  ];
  expect(comingUp(link, 30, () => car(link, 12), 30)).toBe(true);
  expect(comingUp(link, 30, () => car(link, 12, 0), 30)).toBe(false);
  expect(comingUp(link, 30, () => car(link.back, link.length - 12), 30)).toBe(false);
  expect(comingUp(link, 8, () => car(before, before.length - 8), 30)).toBe(true);
  expect(comingUp(link, 8, () => car(before, before.length - 8), 12)).toBe(false);
});

it('whoever only drives by stays out of the street of a terminal', () => {
  const drive: RuntimeTerminal['drive'] = [at([500, 285]), at([500, 300])],
    t = townAt(NOON, { ...TERMINAL, drive }),
    end = { ...lngLatToTile(home, ...drive[1]), hx: 0, hy: 1 };
  const own = t.lives().find((life) => life.tile.x === home.x && life.tile.y === home.y)!,
    { line, dir } = laneIn(own, end, end, 3)!;
  expect(own.kept).toEqual(new Set([line * 2 + +(dir < 0)]));
});

it('no other car parks on the lot of a yard, nor right beside its rows', () => {
  const t = townAt(NOON),
    [life] = t.lives();
  const { plan } = t.parts().net,
    on = onYards([TERMINAL], life!)!;
  const [first] = rides(t);
  const place = plan.into(life!.tile, first!.ride);
  expect(on(place)).toBe(true);
  expect(on({ x: place.x, y: place.y + 30 * life!.perMeter })).toBe(false);
  expect(onYards([], life!)).toBeUndefined();
});
