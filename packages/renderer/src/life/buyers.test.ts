import { beforeEach, describe, expect, it } from 'vitest';
import type { PeddlerConfig } from '@atlas/shared';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/geometry';
import { BUYERS } from './buyers';
import { LifeBuilder, LifeLine } from './geometry';
import type { LifeHold } from './hold';
import { bodiesOverlap } from './occupancy';
import { peddlerBodies, type PeddlerOwner, type PeddlerPopulation } from './peddlers';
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
const at = (x: number, y: number) => ({ x: x * pm, y: y * pm });
const place = (x: number, y: number) => tileToLngLat(left, at(x, y));

let world: LifeWorld;
let life: TileLife;
let tile: LifeTile;
let taps = 0;
const minutes = { now: 480, rain: 0 };

function town(homes: readonly Home[], config = vendor, [wide, deep]: Home = [9, 8]) {
  const b = new LifeBuilder();
  b.line([at(-15, STREET), at(620, STREET)], LifeLine.roadMid, 8);
  b.line([at(-15, SIDEWALK), at(620, SIDEWALK)], LifeLine.path, 2.5);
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
  Object.assign(minutes, { now: 480, rain: 0 });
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
    { rain: minutes.rain, minutes: minutes.now },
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
