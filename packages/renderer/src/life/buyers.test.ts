import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import type { PeddlerConfig } from '@atlas/shared';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/geometry';
import { BUYERS } from './buyers';
import { POOLS } from './light-sources';
import type { FreeGround } from './free-ground';
import { LifeBuilder, LifeLine } from './geometry';
import type { LifeHold } from './hold';
import { bodiesOverlap, type Point } from './occupancy';
import { parasolBody, peddlerBodies, type PeddlerOwner, type PeddlerPopulation } from './peddlers';
import { sample } from './random';
import {
  LifeWorld,
  type Gatherer,
  type LifeTile,
  type Mover,
  type TileLife,
  type VisibleAgent,
} from './simulate';
import { left } from './testing/continuity';
import { peddlerConfig } from './testing/peddlers';

const pm = 1 / metersPerUnit(left);
/** Where things are, m: a street with a sidewalk, houses on both sides of it, and a square far off. */
const STREET = 200,
  SIDEWALK = 206.5,
  YARDS = 218,
  FAR = 420;
const HOUSES = [282, 300, 318] as const;

/** The corner of a house, or how wide and deep it is, m. */
type Home = readonly [x: number, y: number];
const NEAR: Home[] = HOUSES.map((x) => [x, YARDS]);
const ACROSS: Home[] = HOUSES.map((x) => [x, STREET - 24]);

const vendor: PeddlerConfig = {
  ...peddlerConfig,
  lines: ['path'],
  perTile: 1,
  share: 1,
  serves: 'cup',
};
const eggs: Partial<PeddlerConfig> = {
  ...{ serves: 'egg', prop: 'basket', lamp: true },
  buyers: { who: 'adults', most: 3, pace: 'walk' },
};
const ices: Partial<PeddlerConfig> = {
  serves: 'cone',
  buyers: { who: 'children', pace: 'run', when: 'hot-afternoon' },
};
/** Vendors of all sorts, out while it is hot. */
const SORTS = [{}, eggs, ices].map((sort) => ({
  ...{ ...vendor, ...sort },
  hours: { from: 5, to: 17 },
}));
const HOT = { now: 780, sun: 60 };
const at = (x: number, y: number) => ({ x: x * pm, y: y * pm });
const place = (x: number, y: number) => tileToLngLat(left, at(x, y));

let world: LifeWorld;
let life: TileLife;
let tile: LifeTile;
let taps = 0;
const minutes = { now: 480, rain: 0, sun: 20 };

/** With a `join`, the sidewalk is two stretches that meet there, with the shade of a tree on the first. */
function town(homes: readonly Home[], config = vendor, [wide, deep]: Home = [9, 8], join?: number) {
  const b = new LifeBuilder();
  b.line([at(-15, STREET), at(620, STREET)], LifeLine.roadMid, 8);
  const joins = join ? [at(join, SIDEWALK)] : [];
  b.line([at(-15, SIDEWALK), ...joins, at(620, SIDEWALK)], LifeLine.path, 2.5);
  if (join) b.perch(at(join - 12, SIDEWALK));
  b.line([at(-15, FAR), at(620, FAR)], LifeLine.plaza, 3);
  for (const [x, y] of homes) {
    const ring = [at(x, y), at(x + wide, y), at(x + wide, y + deep), at(x, y + deep), at(x, y)];
    b.area('blocked', [ring], false);
    b.obstacle(ring, true);
  }
  world = new LifeWorld(undefined, undefined, undefined, true);
  world.enableTaps();
  world.setPeddlers([config]);
  tile = { key: 'town', tile: left, life: b.finish() };
  world.sync([tile]);
  life = world.resident('town')!;
  life.movers.length = life.gatherers.length = life.stalls.length = life.parked.length = 0;
  life.flocks.length = life.pending.length = 0;
  Object.assign(minutes, { now: 480, rain: 0, sun: 20 });
}

const owner = (): PeddlerOwner | undefined => {
  const { peddlers } = world as unknown as { peddlers: Map<TileLife, PeddlerPopulation> };
  return peddlers.get(life)?.owners[0];
};
/** The vendor, right in the middle of it all. */
const vendorAt = (x: number) => {
  for (let i = 0; i < 50 && !owner(); i++) step();
  const one = owner()!;
  const { route } = one;
  const distance = Math.abs(x - route.a.x);
  Object.assign(one, { distance, dir: 1, hx: route.hx, hy: route.hy, pause: 0 });
  Object.assign(one, { x: route.a.x + route.hx * distance, y: route.a.y });
  return one;
};
const walker = (x: number, over: Partial<Mover> = {}, figure: 'adult' | 'child' = 'adult') => {
  const m: Mover = {
    ...{ kind: 'person', line: 1, from: 0, dir: 1, d: 0, x: 0, y: 0, hx: 1, hy: 0 },
    ...{ speed: 1.2 * life.perMeter, paint: 3, lane: 0, pause: 0, rank: 0.1, walked: 0 },
    group: [{ figure, shirt: 1, umbrella: 0.99, canopy: 0, lateral: 0, back: 0, step: 0 }],
    ...over,
  };
  const mover = life.placeSeed(m, (x + 15) * life.perMeter)!;
  life.movers.push(mover);
  return mover;
};

const drawn = () => world.visible(19, 1, place(300, 215));
const step = (more: { tap?: VisibleAgent; hold?: LifeHold } = {}, dt = 0.1) => {
  const { tap, hold } = more;
  const agents = drawn();
  const agent = tap ? agents.findIndex((a) => a.inspectionId === tap.inspectionId) : -1;
  const click = {
    ...{ id: ++taps, generation: 1, frame: world.tapSources!.frame, agent },
    ...{ at: place(300, SIDEWALK), pointer: 'touch', cellMeters: 1 },
  };
  world.setEmojiView([19, 1, place(300, 215)]);
  world.step(
    dt,
    undefined,
    19,
    undefined,
    undefined,
    { rain: minutes.rain, minutes: minutes.now, sunAltitude: minutes.sun },
    1,
    ...([1.2, 1.2, undefined, undefined, undefined, tap && [click], undefined] as const),
    hold && { hold },
  );
  return world.tapReceipts?.[0]?.reply;
};
/** The pointer rests on someone, or on nobody. */
const hold = (id: number | null) =>
  world.inspection!.select({ id, revision: ++taps, time: world.signalClock }, world.signalClock);
const vendorAgent = () => drawn().find((a) => a.peddler)!;
const click = () => step({ tap: vendorAgent() });
const guests = () => life.gatherers.filter((g) => g.buys);
const metric = (p: { x: number; y: number }) => ({ x: p.x / pm, y: p.y / pm });

/** Everybody is on legal ground, and those who stand about not inside each other: who else is? */
const check = () => {
  const about = guests();
  const inside = (some: Gatherer[]) => {
    const bodies = some.map((g) => life.groundBodies(g)[0]!);
    const stall = peddlerBodies('basket', owner()!, 1, 0);
    return bodies.filter((a, i) =>
      [...bodies.slice(i + 1), ...stall].some((b) => bodiesOverlap(a, b, -0.05)),
    ).length;
  };
  for (const g of about) {
    const { x, y } = metric(g);
    expect(life.canIdle(g), `at ${x}, ${y}`).toBe(true);
    for (const [hx, hy] of [...NEAR, ...ACROSS])
      expect(x > hx && x < hx + 9 && y > hy && y < hy + 8).toBe(false);
  }
  expect(inside(about.filter((g) => g.pause > 0))).toBe(0);
  return inside(about);
};
const run = (seconds: number, each?: () => boolean | void) => {
  for (let t = 0; t < seconds; t += 0.1) {
    step();
    if (each?.()) return t;
  }
  return seconds;
};

beforeEach(() => town([...NEAR, ...ACROSS]));

describe('a vendor who is asked to call', () => {
  it('stops and calls, and the neighbors come, are served in turn and go home', () => {
    const one = vendorAt(300);
    const passing = walker(283, {}, 'child');
    const calls = one.callToken;
    expect(click()).toEqual({ mood: 'happy', temper: 0 });
    expect(one.callToken).toBe(calls + 1);
    expect(vendorAgent().emoji?.mood).toBe('happy');
    const from = one.x;
    const doors = new Map<Gatherer, { x: number; y: number }>();
    const order: Gatherer[] = [];
    const served: number[] = [];
    let overlaps = 0,
      stops = 0,
      most = 0,
      time = 0;
    run(110, () => {
      time += 0.1;
      overlaps += check();
      if (one.stand) stops = one.x;
      for (const g of guests()) {
        if (!doors.has(g)) doors.set(g, metric(g));
        if (g.buys!.holds && !order.includes(g)) {
          order.push(g);
          served.push(time);
          expect(g.buys!.holds).toBe('cup');
          expect(Math.hypot(metric(g).x - one.x, metric(g).y - one.y)).toBeLessThan(4.6);
        }
      }
      most = Math.max(most, drawn().filter((a) => a.holds === 'cup').length);
      return time > 20 && !guests().length && !one.stand;
    });
    expect(doors.size).toBeGreaterThanOrEqual(3);
    expect(doors.size).toBeLessThanOrEqual(5);
    // Out of a door on this side of the street, or off the sidewalk.
    for (const { y } of [...doors.values()]) expect(y).toBeGreaterThan(SIDEWALK - 1.5);
    expect([...doors.values()].filter(({ y }) => y > YARDS - 2).length).toBe(doors.size - 1);
    expect(order).toHaveLength(doors.size);
    expect([...doors.keys()][0]!.walker.figure).toBe('child');
    expect(served[0]).toBeLessThan(20);
    for (let i = 1; i < served.length; i++) {
      expect(served[i]! - served[i - 1]!).toBeGreaterThan(BUYERS.serve[0] - 0.2);
      expect(served[i]! - served[i - 1]!).toBeLessThan(BUYERS.serve[1] + 4);
    }
    expect(most).toBeGreaterThan(1);
    expect(Math.abs(stops - from)).toBeLessThan(BUYERS.stops.at(-1)! + 0.1);
    // Someone held up squeezes past now and then, for a moment.
    expect(overlaps).toBeLessThan(30);
    // Nobody is left over, and whoever was walking by walks on.
    expect([time < 100, guests(), life.movers]).toEqual([true, [], [passing]]);
    const { x } = metric(passing);
    run(6);
    expect(metric(passing).x).toBeGreaterThan(x + 3);
    expect(Math.abs(metric(passing).y - SIDEWALK)).toBeLessThan(1.3);
    expect(Math.abs(one.x - from)).toBeGreaterThan(2);
  });

  it('calls again for every further click, and only finds it funny', () => {
    const one = vendorAt(300);
    expect([1, 2, 3, 4].map(() => click())).toEqual(
      ['happy', 'playful', 'silly', 'silly'].map((mood) => ({ mood, temper: 0 })),
    );
    expect(one.callToken).toBe(4);
    run(12);
    const { stand } = one;
    expect(guests().length).toBeGreaterThan(2);
    expect(click()!.temper).toBe(0);
    expect(one.stand).toBe(stand);
    expect(one.callToken).toBe(5);
    expect(guests().length).toBeLessThan(6);
  });

  it('calls people out of a large building, but not out of a kiosk', () => {
    const come = (size: Home) => {
      town([[285, YARDS]], vendor, size);
      vendorAt(300);
      click();
      run(8);
      return guests().length;
    };
    expect(come([40, 30])).toBeGreaterThan(0);
    expect(come([4, 3])).toBe(0);
  });

  it('calls nobody who has so far to walk round that the vendor would be gone', () => {
    const { far } = BUYERS;
    onTestFinished(() => void Object.assign(BUYERS, { far }));
    vendorAt(300);
    click();
    expect(run(12, () => guests().length > 0)).toBeLessThan(12);
    town(NEAR);
    // As if every door was round a long wall.
    Object.assign(BUYERS, { far: 8 });
    vendorAt(300);
    click();
    expect(run(12, () => guests().length > 0)).toBe(12);
  });

  it('calls once more where nobody lives, shrugs and goes on', () => {
    town(ACROSS);
    const one = vendorAt(300);
    click();
    run(BUYERS.again + 1.5);
    expect(one.callToken).toBe(2);
    expect(one.stand?.ready).toBe(true);
    let shrugged = false;
    run(6, () => {
      shrugged ||= vendorAgent().emoji?.mood === 'confused';
    });
    expect(shrugged).toBe(true);
    expect([one.stand, life.gatherers]).toEqual([undefined, []]);
    const { x } = one;
    run(3);
    expect(one.x).toBeGreaterThan(x + 1);
  });

  it('only calls when there is nothing that anyone would come for', () => {
    town(NEAR, { ...vendor, serves: undefined });
    const one = vendorAt(300);
    click();
    expect(one.callToken).toBe(1);
    run(5);
    expect([one.stand, life.gatherers]).toEqual([undefined, []]);
  });

  it.each(SORTS)(
    'stops short of whoever is in the way where the sidewalk goes on: a $serves',
    (sort) => {
      town(NEAR, sort, undefined, 300);
      Object.assign(minutes, HOT);
      const one = vendorAt(302);
      const first = one.route;
      one.nextCall = 0;
      walker(298.92, { pause: 1000, speed: 0 });
      run(30);
      // On their way to the shade they are at the join, and no further.
      expect(one.route).not.toBe(first);
      expect(one.x).toBeCloseTo(300);
      expect(one.x).toBeCloseTo(one.route.a.x + one.route.hx * one.distance);
      click();
      expect(run(100, () => !guests().length && !one.stand)).toBeLessThan(90);
    },
  );

  it.each(SORTS)('gets a $serves to whoever is stuck at a wall, a step from a corner', (sort) => {
    town([[285, YARDS]], sort, [40, 30]);
    Object.assign(minutes, HOT);
    const one = vendorAt(300);
    click();
    run(20, () => guests().length > 0);
    const [stuck] = guests();
    type Inside = { guests: Map<Gatherer, { round: { ground: FreeGround } }> };
    const { buyers } = world as unknown as { buyers: Inside };
    buyers.guests.get(stuck!)!.round.ground.route = (from, to) => [from, { ...from, x: from.x + 0.4 }, to]; // prettier-ignore
    // Behind the house, with all of it between them and the vendor.
    Object.assign(stuck!, at(305, YARDS + 30.8));
    expect(life.canIdle(stuck!)).toBe(true);
    expect(run(100, () => !guests().length && !one.stand)).toBeLessThan(90);
  });

  it('squeezes out whoever has no room to turn round', () => {
    vendorAt(300);
    click();
    run(20, () => guests().length > 0);
    const [wedged] = guests();
    const canIdle = life.canIdle.bind(life);
    // They can only face the house that they came out of.
    life.canIdle = (g, least) => (g === wedged ? wedged.hy > 0.9 : canIdle(g, least));
    Object.assign(wedged!, { hx: 0, hy: 1, pace: 0 });
    expect(run(BUYERS.patience, () => !!wedged!.buys!.holds)).toBeLessThan(BUYERS.patience - 5);
  });

  it('stays under the pointer, and goes on when it leaves', () => {
    const one = vendorAt(300);
    hold(vendorAgent().inspectionId!);
    const { x } = one;
    click();
    run(20);
    expect(one.x).toBe(x);
    expect(guests().some((g) => g.buys!.holds)).toBe(true);
    hold(null);
    expect(run(100, () => !guests().length && !one.stand)).toBeLessThan(90);
  });
});

describe('who comes, and when', () => {
  /** Whoever comes out to one call after another, each on a day like any other. */
  const calls = (config: Partial<PeddlerConfig>, when: Partial<typeof minutes>, days = 6) =>
    Array.from({ length: days }, (_, day) => {
      town([...NEAR, ...ACROSS], { ...vendor, hours: { from: 0, to: 24 }, ...config });
      Object.assign(minutes, when);
      const one = vendorAt(300);
      one.callToken = day;
      walker(288, {}, day % 2 ? 'child' : 'adult');
      click();
      const came = new Map<Gatherer, number>();
      run(12, () => {
        for (const g of guests()) came.set(g, Math.max(came.get(g) ?? 0, (g.pace ?? 0) / pm));
      });
      return [...came].map(([g, fastest]) => ({ child: g.walker.figure === 'child', fastest }));
    });
  const counts = (days: unknown[][]) => days.map((day) => day.length);
  it('is a few grown-ups who walk over at night, and fewer the later it gets', () => {
    const evening = calls(eggs, { now: 1200, sun: -20 });
    expect(new Set(counts(evening))).toEqual(new Set([2, 3]));
    for (const { child, fastest } of evening.flat()) {
      expect(child).toBe(false);
      expect(fastest).toBeLessThan(BUYERS.pace.walk + 0.01);
    }
    expect(new Set(counts(calls(eggs, { now: 1410, sun: -40 })))).toEqual(new Set([1, 2]));
    expect(new Set(counts(calls(eggs, { now: 30, sun: -40 })))).toEqual(new Set([0, 1]));
    // So it is with whoever else is out that late.
    expect(Math.max(...counts(calls({}, { now: 1410 }, 3)))).toBeLessThan(3);
  });

  it('is children who run, on a hot afternoon', () => {
    const hot = calls(ices, { now: 800, sun: 60 });
    expect(Math.min(...counts(hot))).toBeGreaterThanOrEqual(3);
    expect(Math.max(...counts(hot))).toBe(5);
    expect(hot.flat().every(({ child }) => child)).toBe(true);
    const fastest = Math.max(...hot.flat().map((one) => one.fastest));
    expect(fastest).toBeGreaterThan(1.3 * BUYERS.pace.hurry * BUYERS.child);
    expect(fastest).toBeLessThan(BUYERS.pace.run * BUYERS.child + 0.01);
  });

  it.each([
    ['in the morning', { now: 700, sun: 60 }],
    ['under a low sun', { now: 800, sun: 40 }],
    ['later on', { now: 900, sun: 50 }],
  ])('is one child at most, or nobody, %s', (_, when) => {
    const came = calls(ices, when, 5);
    expect(Math.max(...counts(came))).toBe(1);
    expect(Math.min(...counts(came))).toBe(0);
    expect(came.flat().every(({ child }) => child)).toBe(true);
  });

  /** A call on a hot afternoon that is the vendor's `token`th. */
  const ice = (token: number, config: Partial<PeddlerConfig> = {}) => {
    town(NEAR, { ...vendor, ...ices, hours: { from: 0, to: 24 }, ...config });
    Object.assign(minutes, { now: 800, sun: 60 });
    const one = vendorAt(300);
    one.callToken = token;
    click();
    return one;
  };

  /** Whether whoever is there `arrived`th drops theirs. The call after the token's is the one that counts. */
  const drops = (seed: number, token: number, arrived: number) =>
    sample(seed ^ (token + 1), arrived, 41) < BUYERS.drop.share;

  it('gives a child who drops the ice cream another one, before anybody else', () => {
    const { seed } = ice(0);
    const tokens = Array.from({ length: 400 }, (_, token) => token);
    const share = tokens.filter((token) => drops(seed, token, 1)).length / tokens.length;
    expect(Math.abs(share - BUYERS.drop.share)).toBeLessThan(0.05);

    ice(tokens.find((token) => drops(seed, token, 1))!);
    const feel = vi.spyOn(life, 'requestEmoji');
    const dropper = () => guests().find((g) => g.buys!.dropped);
    expect(run(60, () => !!dropper())).toBeLessThan(60);
    const child = dropper()!;
    expect(child.walker.figure).toBe('child');
    expect(child.buys!.holds).toBeUndefined();
    expect(feel).toHaveBeenCalledWith(child, 'person', 'crying', expect.any(Number));
    const lies = { ...child.buys!.dropped! };
    expect(drawn().filter((agent) => agent.dropped)).toHaveLength(1);
    const had = guests().filter((g) => g.buys!.holds).length;
    expect(run(20, () => !!child.buys!.holds)).toBeLessThan(2 * BUYERS.serve[1]);
    expect(guests().filter((g) => g.buys!.holds).length).toBeLessThanOrEqual(had + 2);
    // It stays where it fell, and nobody else in the round drops theirs.
    expect(child.buys!.dropped).toEqual(lies);
    const others = new Set<Gatherer>();
    run(60, () => {
      for (const g of guests()) if (g.buys!.dropped && g !== child) others.add(g);
      return !guests().length;
    });
    expect(others.size).toBe(0);
    expect(guests()).toEqual([]);
  });

  it('has one child a round drop theirs, also where the next one would too', () => {
    const { seed } = ice(0);
    const both = Array.from({ length: 400 }, (_, token) => token).filter(
      (token) => drops(seed, token, 1) && drops(seed, token, 2),
    );
    expect(both.length).toBeGreaterThan(3);
    const counts = both.slice(0, 6).map((token) => {
      ice(token);
      const who = new Set<Gatherer>();
      run(30, () => {
        for (const g of guests()) if (g.buys!.dropped) who.add(g);
      });
      return who.size;
    });
    expect(new Set(counts)).toEqual(new Set([1]));
  });

  it('lets nobody drop theirs once the vendor is off, and has them all go home', () => {
    const { seed } = ice(0);
    const one = ice(Array.from({ length: 400 }, (_, i) => i).find((i) => drops(seed, i, 1))!);
    run(60, () => guests().some((g) => g.buys!.holds));
    expect(guests().some((g) => g.buys!.holds)).toBe(true);
    run(1);
    one.leaving = true;
    const dropped = new Set<Gatherer>();
    const left = run(30, () => {
      for (const g of guests()) if (g.buys!.dropped) dropped.add(g);
      return !guests().length;
    });
    expect(dropped.size).toBe(0);
    expect(left).toBeLessThan(30);
  });

  it('has nobody stand under a big parasol, where they would not be seen', () => {
    const one = ice(3, { prop: 'box-cart', parasol: true });
    let stood = 0;
    run(40, () => {
      const over = parasolBody(one, one.hx, one.hy);
      for (const g of guests()) {
        if (!g.pause) continue;
        stood++;
        const body = { ...metric(g), hx: 1, hy: 0, length: 0.5, width: 0.5 };
        expect(bodiesOverlap(body, over)).toBe(false);
      }
    });
    expect(stood).toBeGreaterThan(20);
  });

  it('is nobody in the rain', () => {
    expect(counts(calls(ices, { now: 800, sun: 60, rain: 0.6 }, 2))).toEqual([0, 0]);
  });

  it('has them stand clear of the vendor and of each other', () => {
    const one = vendorAt(300);
    walker(283, {}, 'child');
    click();
    const off = (a: Point, b: Point) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));
    let together = 0;
    run(60, () => {
      const there = guests()
        .filter((g) => g.buys!.holds)
        .map(metric);
      there.forEach((a, i) => {
        if (Math.hypot(a.x - one.x, a.y - one.y) > 4.3) return;
        expect(off(a, one)).toBeGreaterThan(BUYERS.room.vendor - 0.3);
        for (const b of there.slice(0, i))
          if (Math.hypot(b.x - one.x, b.y - one.y) < 4.3) {
            expect(off(a, b)).toBeGreaterThan(BUYERS.apart);
            together++;
          }
      });
    });
    expect(together).toBeGreaterThan(20);
  });

  it('has nobody stand in the cart of another vendor beside theirs', () => {
    world.setPeddlers([vendor, { ...vendor, id: 'fry', prop: 'fry-cart', serves: undefined }]);
    const { peddlers } = world as unknown as { peddlers: Map<TileLife, PeddlerPopulation> };
    for (let i = 0; i < 400 && (peddlers.get(life)?.owners.length ?? 0) < 2; i++) step();
    const [one, other] = peddlers.get(life)!.owners as [PeddlerOwner, PeddlerOwner];
    expect(one.config.serves).toBe('cup');
    for (const [who, x] of [
      [one, 300],
      [other, 303],
    ] as const) {
      // prettier-ignore
      const { route } = who;
      const distance = Math.abs(x - route.a.x);
      Object.assign(who, { distance, dir: 1, hx: route.hx, hy: route.hy });
      Object.assign(who, { pause: who === other ? 1e6 : 0, nextCall: 1e6 });
      Object.assign(who, { x: route.a.x + route.hx * distance, y: route.a.y });
    }
    click();
    let stood = 0;
    run(60, () => {
      const cart = peddlerBodies('fry-cart', other, other.hx, other.hy);
      for (const g of guests()) {
        if (!g.pause) continue;
        stood++;
        const body = { ...metric(g), hx: 1, hy: 0, length: 0.5, width: 0.5 };
        expect(cart.some((c) => bodiesOverlap(body, c))).toBe(false);
      }
    });
    expect(stood).toBeGreaterThan(20);
  });

  it('gathers them in the light of the lamp, which burns until the last is served', () => {
    town([...NEAR, ...ACROSS], { ...vendor, ...eggs, hours: { from: 18, to: 2 } });
    Object.assign(minutes, { now: 1200, sun: -20 });
    const one = vendorAt(300);
    click();
    let held = 0;
    run(60, () => {
      expect(vendorAgent().peddler!.lamp).toBe(1);
      expect(vendorAgent().peddler!.stand?.serves).toBe(one.stand && 'egg');
      for (const g of guests()) {
        if (!g.buys!.holds || g.pause === 0) continue;
        expect(g.buys!.holds).toBe('egg');
        expect(Math.hypot(metric(g).x - one.x, metric(g).y - one.y)).toBeLessThan(POOLS.cart.reach);
        held++;
      }
    });
    expect(held).toBeGreaterThan(50);
  });

  it('wakes a dog near by with the first call after dark, once', () => {
    const barks = (sun: number) => {
      town(NEAR);
      minutes.sun = sun;
      vendorAt(300);
      const dog = walker(310, { kind: 'dog', group: undefined, line: 1 });
      click();
      let heard = 0;
      let was = false;
      run(20, () => {
        const barking = drawn().some((a) => a.kind === 'dog' && a.emoji?.mood === 'bark');
        if (barking && !was) heard++;
        was = barking;
      });
      expect(life.movers).toContain(dog);
      return heard;
    };
    expect([barks(-10), barks(20)]).toEqual([1, 0]);
  });
});

describe('what ends it', () => {
  const busy = () => {
    const one = vendorAt(300);
    const passing = walker(290);
    click();
    run(14);
    expect(guests().length).toBeGreaterThan(2);
    expect(life.movers).toEqual([]);
    return { one, passing };
  };

  it.each([
    ['rain', () => (minutes.rain = 0.8)],
    ['the end of the hours', () => (minutes.now = 700)],
  ])('is %s: they all go back to where they came from', (_, happens) => {
    const { passing } = busy();
    happens();
    expect(run(60, () => !guests().length)).toBeLessThan(50);
    expect(life.movers).toEqual([passing]);
    expect(life.pending).toEqual([]);
  });

  it('is a tile that leaves, with everyone in it, unless it soon comes back', () => {
    const { passing } = busy();
    const { buyers } = world as unknown as { buyers: { idle: boolean } };
    world.sync([]);
    for (let i = 0; i < 20; i++) world.step(0.1);
    world.sync([tile]);
    expect(world.resident('town')).toBe(life);
    expect(run(100, () => !guests().length && !owner()!.stand)).toBeLessThan(90);
    expect([life.movers, buyers.idle]).toEqual([[passing], true]);
    click();
    run(12);
    expect(guests().length).toBeGreaterThan(2);
    world.sync([]);
    for (let i = 0; i < 400 && !buyers.idle; i++) world.step(0.1);
    expect(buyers.idle).toBe(true);
  });

  it('is not someone whom the visitor picks up: the others are served all the same', () => {
    const { passing } = busy();
    const lift = (g: Gatherer) => {
      const near = drawn()
        .filter((a) => !a.peddler)
        .map((agent) => ({ agent, p: lngLatToTile(left, agent.lng, agent.lat) }))
        .sort(
          (a, b) => Math.hypot(a.p.x - g.x, a.p.y - g.y) - Math.hypot(b.p.x - g.x, b.p.y - g.y),
        );
      const who = near[0]!.agent.inspectionId!;
      const hold: LifeHold = {
        id: ++taps,
        act: 'lift',
        who,
        at: place(400, FAR),
        pointer: 'mouse',
      };
      step({ hold });
      expect(guests()).not.toContain(g);
      for (let i = 0; i < 40 && world.holdReceipt?.state !== 'over'; i++)
        step({ hold: { ...hold, done: 'down' } });
    };
    const stands = guests().find((g) => !(g.walker.shirt === 1 && g.walker.umbrella === 0.99))!;
    const walks = guests().find((g) => g !== stands && g.walker.umbrella === 0.99)!;
    lift(stands);
    lift(walks);
    // One of them was walking by before, and is only somewhere else now.
    expect(life.movers).toHaveLength(2);
    expect(life.movers).not.toContain(passing);
    expect(run(100, () => !guests().length && !owner()!.stand)).toBeLessThan(90);
  });
});

it('changes nobody else’s day', () => {
  const day = (called: boolean) => {
    town([...NEAR, ...ACROSS]);
    vendorAt(300);
    const far = [40, 60, 300, 420].map((x) => walker(x, { line: 2, rank: x / 1000 }));
    if (called) click();
    else step();
    run(30);
    return far.map(({ x, y, walked, d }) => [x, y, walked, d]);
  };
  expect(day(true)).toEqual(day(false));
});
