import { beforeEach, describe, expect, it } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/geometry';
import { LifeBuilder, LifeLine } from './geometry';
import type { LifeHold } from './hold';
import { bodiesOverlap, type Body, type Point } from './occupancy';
import type { FootWorld } from './on-foot';
import { OUTINGS, type Outing, type OutingState, type OutingStop } from './outings';
import { LifeWorld, type LifeTile, type Mover, type TileLife } from './simulate';
import { left } from './testing/continuity';

const pm = 1 / metersPerUnit(left);
/** Where things are, m: a street, and the houses along it, some way back from the curb. */
const STREET = 200,
  WIDE = 8,
  CURB = STREET + WIDE / 2 + 0.9,
  YARDS = 218;
/** The corner of something, and how wide and deep it is, m. */
type Block = readonly [x: number, y: number, wide: number, deep: number];
const HOUSES: Block[] = [282, 300, 318].map((x) => [x, YARDS, 9, 8]);
const ACROSS: Block[] = [282, 300, 318].map((x) => [x, STREET - 26, 9, 8]);

const at = (x: number, y: number) => ({ x: x * pm, y: y * pm });
const place = (x: number, y: number) => tileToLngLat(left, at(x, y));
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

let world: LifeWorld;
let life: TileLife;
let tile: LifeTile;
let holds = 0;

function town(...blocks: Block[]) {
  const b = new LifeBuilder();
  b.line([at(-15, STREET), at(620, STREET)], LifeLine.roadMid, WIDE);
  b.line([at(-15, 245), at(620, 245)], LifeLine.plaza, 3);
  for (const [x, y, wide, deep] of [...HOUSES, ...ACROSS, ...blocks]) {
    const ring = [at(x, y), at(x + wide, y), at(x + wide, y + deep), at(x, y + deep), at(x, y)];
    b.area('blocked', [ring], false);
    b.obstacle(ring, true);
  }
  world = new LifeWorld(undefined, undefined, undefined, true);
  world.enableTaps();
  tile = { key: 'town', tile: left, life: b.finish() };
  world.sync([tile]);
  life = world.resident('town')!;
  life.movers.length = life.gatherers.length = life.stalls.length = life.parked.length = 0;
  life.flocks.length = life.pending.length = 0;
}

const drawn = () => world.visible(19, 1, place(300, 215));
const step = (dt = 0.1, zoom = 19, hold?: LifeHold) =>
  world.step(
    dt,
    undefined,
    zoom,
    undefined,
    undefined,
    { rain: 0, minutes: 480, sunAltitude: 20 },
    1,
    ...([1.2, 1.2, undefined, undefined, undefined, undefined, undefined] as const),
    hold && { hold },
  );
const run = (seconds: number, each?: () => unknown, zoom = 19) => {
  for (let t = 0; t < seconds; t += 0.1) {
    step(0.1, zoom);
    if (each?.() === true) return t;
  }
  return seconds;
};
/** Until it is over, and how long that took, s. */
const finish = (how: OutingState, each?: () => void) =>
  run(120, () => {
    each?.();
    return !how.out && (how.state === 'over' || how.state === 'lost');
  });

const toss: OutingStop = {
  ...{ to: { x: 305, y: CURB }, facing: { x: 305, y: STREET + 2 } },
  ...{ pace: 2.4, stay: 1, work: 'load', bag: true },
};
const DOOR = { x: 304.5, y: YARDS - 1.1 };
const neighbor = (over: Partial<Outing> = {}): Outing => ({
  ...{ life, seed: 7, from: DOOR, stops: [toss], pace: 1.2, who: 'neighbor', looks: [{}] },
  ...over,
});
const people = () => life.gatherers.filter((g) => g.sent);
const bodies = () => people().flatMap((g) => life.groundBodies(g).map((b) => ({ ...b })));
const vehicle = (x: number, over: Partial<Mover> = {}) => {
  const m: Mover = {
    ...{
      kind: 'vehicle',
      vehicle: 'car',
      line: 0,
      from: 0,
      dir: 1,
      d: 0,
      x: 0,
      y: 0,
      hx: 1,
      hy: 0,
    },
    ...{ speed: 8 * pm, v: 8 * pm, paint: 3, lane: 0, pause: 0, rank: 0.1 },
    ...over,
  };
  const mover = life.placeSeed(m, (x + 15) * pm)!;
  mover.v = m.v!;
  life.movers.push(mover);
  return mover;
};

beforeEach(() => town());

it('takes them longer through water, and nobody gives up for that', () => {
  const [dry, deep] = [Infinity, 0.45].map((most) => {
    town();
    life.stride = () => most * pm;
    let fastest = 0,
      last: Point | undefined;
    const how = world.outings.send(neighbor());
    const time = finish(how, () => {
      const here = { x: how.x, y: how.y };
      if (last) fastest = Math.max(fastest, dist(here, last) / 0.1);
      last = here;
    });
    expect(how.state).toBe('over');
    return { time, fastest };
  }) as [Record<'time' | 'fastest', number>, Record<'time' | 'fastest', number>];
  expect(dry.fastest).toBeGreaterThan(2);
  expect(deep.fastest).toBeLessThan(0.5);
  expect(deep.time).toBeGreaterThan(2 * dry.time);
});

describe('a neighbor with a bag', () => {
  it('comes out of the door, leaves the bag at the curb and goes in again', () => {
    const how = world.outings.send(neighbor());
    expect(how).toMatchObject({ state: 'going', stop: 0, bag: true, out: false });
    const first: Point[] = [];
    const went: string[] = [];
    const seen = new Set<number>();
    let last: Point = DOOR;
    const time = finish(how, () => {
      const [agent, ...others] = drawn().filter((a) => a.kind === 'person');
      expect(others).toEqual([]);
      expect(!!agent).toBe(how.out);
      if (went.at(-1) !== how.state) went.push(how.state);
      if (!agent) return;
      const { x, y } = lngLatToTile(left, agent.lng, agent.lat);
      first.push({ x: x / pm, y: y / pm });
      last = first.at(-1)!;
      expect(dist(last, how)).toBeLessThan(0.01);
      seen.add(agent.inspectionId!);
      expect(!!agent.bag).toBe(how.state === 'going');
      expect(agent.work).toBe(how.state === 'there' ? 'load' : undefined);
      expect(life.canIdle(people()[0]!)).toBe(true);
      if (how.state === 'there') expect(dist(how, toss.to)).toBeLessThan(0.3);
    });
    expect(went).toEqual(['going', 'there', 'home', 'over']);
    // At the doorstep, both times; and it is the same one all along.
    expect(dist(first[0]!, DOOR)).toBeLessThan(0.3);
    expect(dist(last, DOOR)).toBeLessThan(0.4);
    expect(seen.size).toBe(1);
    expect(time).toBeGreaterThan(12);
    expect(time).toBeLessThan(30);
    expect([life.gatherers, how.out]).toEqual([[], false]);
  });

  it('goes round a wall, and never into the street', () => {
    // From side to side before the house, but for a way round one end of it.
    town([290, 208, 40, 1]);
    const how = world.outings.send(neighbor());
    let west = Infinity;
    finish(how, () => {
      if (!how.out) return;
      west = Math.min(west, how.x);
      expect(life.canIdle(people()[0]!)).toBe(true);
      for (const { x, y } of bodies()) expect(x > 290 && y > 208 && y < 209).toBe(false);
    });
    expect([how.state, west < 290]).toEqual(['over', true]);
  });

  it('squeezes through where there is room for them, but none to turn', () => {
    town();
    const canIdle = life.canIdle.bind(life);
    life.canIdle = (g, least) => canIdle(g, least) && Math.abs(g.y / pm - 210) > 0.5;
    const how = world.outings.send(neighbor());
    finish(how);
    expect([how.state, how.stop, how.bag]).toEqual(['over', 0, false]);
  });

  it('doesn’t come out where walls are all round, or only the street leads there', () => {
    town([290, 208, 40, 1], [290, 209, 1, 20], [329, 209, 1, 20], [290, 229, 40, 1]);
    const inside = world.outings.send(neighbor());
    const across = world.outings.send(
      neighbor({ stops: [{ ...toss, to: { x: 305, y: STREET - WIDE / 2 - 0.9 } }] }),
    );
    run(6, () => expect(people()).toEqual([]));
    expect([inside.state, across.state]).toEqual(['lost', 'lost']);
    expect([inside.out, across.out]).toEqual([false, false]);
  });

  it('gives up where the way is shut meanwhile, and takes the bag home', () => {
    const how = world.outings.send(neighbor());
    run(4, () => how.y < 214);
    const canIdle = life.canIdle.bind(life);
    life.canIdle = (g, least) => canIdle(g, least) && g.y / pm > 210;
    const { onFoot } = world as unknown as { onFoot: FootWorld };
    const open = onFoot.open.bind(onFoot);
    onFoot.open = (tile, p, ...how) => open(tile, p, ...how) && p.y > 210;
    const time = finish(how, () => {
      if (how.out) expect([how.bag, how.y > 209.5]).toEqual([true, true]);
    });
    expect([how.state, how.stop, people()]).toEqual(['lost', 0, []]);
    expect(time).toBeLessThan(40);
  });

  it('waits for whoever is in the doorway, and beside whoever is at the curb', () => {
    const all = [1, 2, 3].map((seed) => world.outings.send(neighbor({ seed })));
    let there = 0;
    run(120, () => {
      const about = bodies();
      const overlap = about.some((a, i) =>
        about.slice(i + 1).some((b) => bodiesOverlap(a, b, -0.35)),
      );
      expect(overlap && all.every(({ state }) => state === 'there')).toBe(false);
      there = Math.max(there, all.filter(({ state }) => state === 'there').length);
      for (const g of people()) expect(life.canIdle(g)).toBe(true);
      return all.every(({ out, state }) => !out && state === 'over');
    });
    expect(all.map(({ state }) => state)).toEqual(['over', 'over', 'over']);
    expect(there).toBeGreaterThan(0);
  });

  it('goes from place to place, and stays until told to go on', () => {
    const stops: OutingStop[] = [
      { ...toss, to: { x: 298, y: CURB + 2 }, stay: Infinity, work: undefined },
      toss,
      { to: { x: 312, y: 212 }, pace: 1, stay: 2 },
    ];
    const how = world.outings.send(neighbor({ stops }));
    run(20);
    expect(how).toMatchObject({ state: 'there', stop: 0, bag: true });
    run(20);
    expect(how).toMatchObject({ state: 'there', stop: 0 });
    world.outings.onward(how);
    run(1);
    expect(how).toMatchObject({ state: 'going', stop: 1, bag: true });
    const stood = [0, 0, 0];
    finish(how, () => {
      if (how.state === 'there') stood[how.stop]! += 0.1;
    });
    expect(how).toMatchObject({ state: 'over', stop: 2, bag: false });
    expect(stood.map((s) => Math.round(s))).toEqual([0, 1, 2]);
  });

  it('goes along with what they have their hands on, and is gone once they get into it', () => {
    const how = world.outings.send(
      neighbor({ stops: [{ to: { x: 304.5, y: CURB }, pace: 1.2, stay: Infinity, work: 'push' }] }),
    );
    // Not before they are there.
    world.outings.follow(how, { x: 400, y: CURB, hx: 1, hy: 0 }, 0.1);
    expect(run(30, () => how.state === 'there')).toBeLessThan(30);
    expect(how.y).toBeCloseTo(CURB, 0);
    const from = { x: how.x, y: how.y };
    let at = 0;
    run(10, () => {
      at += 0.05;
      world.outings.follow(how, { x: from.x + at, y: from.y, hx: 1, hy: 0 }, 0.1);
    });
    expect(dist(how, { x: from.x + at, y: from.y })).toBeLessThan(0.1);
    expect([how.hx, how.hy]).toEqual([1, 0]);
    expect(people()[0]!.sent).toMatchObject({ work: 'push' });
    expect(people()[0]!.pause).toBe(0);
    world.outings.dismiss(how);
    step();
    expect(how).toMatchObject({ out: false, state: 'over' });
    expect(people()).toHaveLength(0);
  });

  it('does what comes next at the same place without a step', () => {
    const waits = { ...toss, bag: undefined, work: undefined, stay: Infinity };
    const how = world.outings.send(neighbor({ stops: [waits, { ...waits, pose: 'wave' }] }));
    run(20, () => how.state === 'there');
    const [person] = people();
    const { walked } = person!;
    world.outings.onward(how);
    step();
    expect(how).toMatchObject({ state: 'there', stop: 1 });
    expect(person!.sent!.pose).toBe('wave');
    expect(person!.walked).toBe(walked);
  });

  it('goes round a corner without a stop', () => {
    town([298, 208, 14, 4]);
    const [far, away] = [{ x: 305, y: CURB }, 2];
    const how = world.outings.send(neighbor({ stops: [{ ...toss, to: far }] }));
    const steps: number[] = [],
      ways = new Set<number>();
    let last: Point | undefined;
    run(30, () => {
      if (!how.out) return;
      if (last) steps.push(dist(how, last));
      last = { x: how.x, y: how.y };
      ways.add(Math.round(Math.atan2(how.hy, how.hx) * 2));
      return dist(how, far) < away;
    });
    expect(ways.size).toBeGreaterThan(2);
    const running = steps.findIndex((far) => far > 0.2);
    expect(Math.min(...steps.slice(running))).toBeGreaterThan(0.1);
  });

  it('goes past someone who comes towards them after a moment', () => {
    // One goes in where the other comes out.
    const both = [DOOR.y, CURB + 1].map((y, seed, [door, curb]) => {
      const to = { x: DOOR.x, y: (seed ? door : curb)! };
      const stops = [{ to, pace: 1.6, stay: 1 }];
      return world.outings.send(neighbor({ seed, from: { x: DOOR.x, y }, stops }));
    });
    const still = [0, 0],
      last: Point[] = [];
    let most = 0;
    run(40, () => {
      for (const [i, { x, y, out, state }] of both.entries()) {
        const moves = !last[i] || dist(last[i], { x, y }) > 0.01;
        still[i] = moves || !out || state === 'there' ? 0 : still[i]! + 0.1;
        most = Math.max(most, still[i]);
        last[i] = { x, y };
      }
      return both.every(({ out, state }) => !out && state !== 'going');
    });
    expect(both.map(({ state }) => state)).toEqual(['over', 'over']);
    expect(most).toBeLessThan(1.3);
  });

  it('does not go to and fro for a place they only got near to', () => {
    const canIdle = life.canIdle.bind(life);
    life.canIdle = (g, least) => canIdle(g, least) && dist({ x: g.x / pm, y: g.y / pm }, toss.to) > 0.8; // prettier-ignore
    const how = world.outings.send(neighbor({ stops: [{ ...toss, work: undefined }, toss] }));
    finish(how, () => {
      expect([how.state, how.stop]).not.toEqual(['going', 1]);
      // What they put down lies there from then on.
      if (how.stop === 1) expect(how.bag).toBe(false);
    });
    expect([how.state, how.stop]).toEqual(['over', 1]);
  });

  it('does what comes next where they stand without a step, and from its beginning', () => {
    const how = world.outings.send(neighbor({ stops: [{ ...toss, work: undefined }, toss] }));
    const worked: number[] = [];
    finish(how, () => {
      expect([how.state, how.stop]).not.toEqual(['going', 1]);
      for (const { work, worked: by } of drawn()) if (work) worked.push(by!);
    });
    expect([how.state, how.stop]).toEqual(['over', 1]);
    expect(worked[0]).toBeLessThan(0.11);
    expect(worked.at(-1)).toBeCloseTo(toss.stay, 0);
    expect(worked).toEqual([...worked].sort((a, b) => a - b));
  });

  it('turns to step round someone, not all at once', () => {
    // One out to the curb and one in from there, a shoulder's width to the side.
    const both = [DOOR.y, CURB + 1].map((y, seed, [door, curb]) => {
      const x = DOOR.x + 0.4 * seed,
        to = { x, y: (seed ? door : curb)! };
      const stops = [{ to, pace: 1.6, stay: 1 }];
      return world.outings.send(neighbor({ seed, from: { x, y }, stops }));
    });
    let most = 0;
    const was = new Map<object, Point>();
    run(40, () => {
      for (const g of people()) {
        const before = was.get(g) ?? { x: g.hx, y: g.hy };
        most = Math.max(most, Math.acos(Math.min(1, before.x * g.hx + before.y * g.hy)));
        was.set(g, { x: g.hx, y: g.hy });
      }
      return both.every(({ out, state }) => !out && state !== 'going');
    });
    expect(both.map(({ state }) => state)).toEqual(['over', 'over']);
    expect(most).toBeGreaterThan(0.2);
    expect(most).toBeLessThan(OUTINGS.turn.most * 0.1 + 0.01);
  });

  it('is called back with the bag, or before there was anyone to see', () => {
    const how = world.outings.send(neighbor());
    run(4, () => how.y < 212);
    world.outings.recall(how);
    let near = Infinity;
    finish(how, () => {
      near = Math.min(near, how.y);
      if (how.out) expect([how.state, how.bag]).toEqual(['home', true]);
    });
    expect([how.state, near > 210]).toEqual(['over', true]);
    const never = world.outings.send(neighbor());
    world.outings.recall(never);
    run(3, () => expect(people()).toEqual([]));
    expect(never.state).toBe('over');
  });

  it('is lost once the visitor picks them up', () => {
    const how = world.outings.send(neighbor());
    run(4, () => how.y < 212);
    const who = drawn().find((a) => a.bag)!.inspectionId!;
    const hold: LifeHold = {
      ...{ id: ++holds, act: 'lift', who, at: place(330, 245), pointer: 'mouse' },
    };
    step(0.1, 19, hold);
    expect([how.state, how.out, people()]).toEqual(['lost', false, []]);
    for (let i = 0; i < 40 && world.holdReceipt?.state !== 'over'; i++)
      step(0.1, 19, { ...hold, done: 'down' });
    expect(life.movers).toHaveLength(1);
    expect(world.outings.idle).toBe(false);
  });

  it('is there again when a tile comes back, and lost when it doesn’t', () => {
    const how = world.outings.send(neighbor());
    run(4, () => how.y < 212);
    const { y } = how;
    world.sync([]);
    run(2);
    expect(how).toMatchObject({ y, out: true });
    world.sync([tile]);
    finish(how);
    expect(how.state).toBe('over');
    const other = world.outings.send(neighbor());
    run(2);
    world.sync([]);
    run(60, () => other.state === 'lost');
    expect([other.state, other.out]).toEqual(['lost', false]);
  });

  it('does the same with the same seed', () => {
    const day = (seed: number) => {
      town();
      const how = world.outings.send(neighbor({ seed }));
      const trace: unknown[] = [];
      finish(how, () => trace.push([how.x, how.y, how.hx, people()[0]?.walker]));
      return trace;
    };
    expect(day(3)).toEqual(day(3));
    expect(day(3)).not.toEqual(day(4));
  });

  it('goes on while the map is too far out for people', () => {
    const how = world.outings.send(neighbor());
    expect(run(60, () => how.state === 'over', 16)).toBeLessThan(40);
    expect([how.state, people()]).toEqual(['over', []]);
  });

  it('keeps to so many people at once', () => {
    const all = Array.from({ length: OUTINGS.most + 2 }, () => world.outings.send(neighbor()));
    expect(all.filter(({ state }) => state === 'lost')).toHaveLength(2);
    expect(world.outings.room).toBe(0);
  });
});

describe('who could come', () => {
  it('is whoever lives on that side of the street, the nearest first', () => {
    const call = world.outings.callOut(life, { x: 300, y: CURB });
    let steps = 0;
    run(10, () => {
      steps++;
      return !!call.doors;
    });
    expect(steps).toBeLessThan(30);
    const doors = call.doors!;
    expect(doors).toHaveLength(3);
    for (const { y } of doors) expect(y).toBeGreaterThan(YARDS - 1.2);
    const ways = doors.map(({ way }) => way);
    expect(ways).toEqual([...ways].sort((a, b) => a - b));
    expect(ways[0]).toBeGreaterThan(10);
    const how = world.outings.send(neighbor({ from: doors[2]! }));
    // They know the ground by now.
    run(0.2);
    expect(how.out).toBe(true);
    finish(how);
    expect(how.state).toBe('over');
  });

  it('is nobody where a wall runs along the street, or the tile has gone', () => {
    town([200, 208, 200, 1]);
    const walled = world.outings.callOut(life, { x: 300, y: CURB });
    run(10, () => !!walled.doors);
    expect(walled.doors).toEqual([]);
    const gone = world.outings.callOut(life, { x: 340, y: CURB });
    world.clearTiles();
    expect(gone.doors).toEqual([]);
  });
});

describe('some who go as one', () => {
  const looks: Outing['looks'] = [
    { lateral: -0.6, back: 0, figure: 'child' },
    { lateral: 0.6, back: 0 },
    { lateral: 0, back: 1.2 },
  ];
  it('keep their places, and are one to look at', () => {
    const to = { x: 306, y: CURB + 1.5 };
    const how = world.outings.send(
      neighbor({ looks, stops: [{ to, pace: 0.6, stay: 3 }], pace: 0.6 }),
    );
    let turned = 0,
      facing: Point | undefined;
    finish(how, () => {
      if (!how.out) return;
      const [agent, ...others] = drawn().filter((a) => a.kind === 'person');
      expect(others).toEqual([]);
      expect(agent!.stays).toBe(true);
      expect(agent!.people!.map(({ lateral, back }) => [lateral, back])).toEqual(
        looks.map(({ lateral, back }) => [lateral, back]),
      );
      expect(agent!.people!.map(({ figure }) => figure)).toEqual(['child', 'adult', 'adult']);
      const [one, two, three] = bodies() as [Body, Body, Body];
      expect(dist(one, two)).toBeCloseTo(1.2);
      expect(dist(one, three)).toBeCloseTo(Math.hypot(0.6, 1.2));
      expect(life.canIdle(people()[0]!)).toBe(true);
      if (facing) turned = Math.max(turned, Math.hypot(how.hx - facing.x, how.hy - facing.y));
      facing = { x: how.hx, y: how.hy };
    });
    expect([how.state, dist(how, DOOR) < 0.6]).toEqual(['over', true]);
    expect(turned).toBeLessThan(0.2);
  });

  it('walk backwards when told to', () => {
    const how = world.outings.send(
      neighbor({
        looks,
        stops: [{ to: { x: 304.5, y: 208 }, pace: 0.6, stay: 2, backward: true, underway: 'lean' }],
      }),
    );
    let last = { x: how.hx, y: how.hy };
    let backward = 0;
    finish(how, () => {
      if (!how.out) return;
      expect(Math.hypot(how.hx - last.x, how.hy - last.y)).toBeLessThan(0.2);
      last = { x: how.hx, y: how.hy };
      if (how.state === 'there') expect(how.hy).toBeGreaterThan(0.9);
      if (how.state !== 'going' || how.y > 212) return;
      backward++;
      expect(how.hy).toBeGreaterThan(0.9);
      expect(drawn().find((a) => a.kind === 'person')!.work).toBe('lean');
    });
    expect([how.state, backward > 10]).toEqual(['over', true]);
  });
});

describe('a crew', () => {
  /** A truck that stands at the curb, and where its crew get down. */
  const truck = () => {
    const m = vehicle(300, { vehicle: 'garbagetruck', speed: 0, v: 0, paint: 5, roadShift: 1.5 });
    const [body] = life.groundBodies(m);
    return { m, body: body! };
  };
  const crew = (from: Point, to: Point, over: Partial<OutingStop> = {}): Outing => ({
    ...{ life, seed: 5, from, pace: 1.4, who: 'crew', looks: [{ kind: 'crew', paint: 4 }] },
    ...{ stops: [{ to, pace: 1.4, stay: 3, work: 'load', ...over }], label: 'Garbage collector' },
  });
  const inside = (p: Point, b: Body) =>
    Math.abs((p.x - b.x) * b.hx + (p.y - b.y) * b.hy) < b.length / 2 &&
    Math.abs((p.y - b.y) * b.hx - (p.x - b.x) * b.hy) < b.width / 2;

  it('get down in the street, work there in a vest, and get in again', () => {
    const { body } = truck();
    const back = body.x - body.length / 2;
    const from = { x: back + 1, y: body.y + body.width / 2 + 0.4 };
    const how = world.outings.send(crew(from, { x: back - 1.3, y: body.y }));
    let worked = 0;
    const time = finish(how, () => {
      if (!how.out) return;
      const agent = drawn().find((a) => a.kind === 'person')!;
      expect(agent).toMatchObject({ stays: true, fieldLabel: 'Garbage collector' });
      expect(agent.people![0]).toMatchObject({ kind: 'crew', paint: 4, figure: 'adult' });
      if (agent.work === 'load') worked += 0.1;
      expect(inside(how, body)).toBe(false);
    });
    expect([how.state, dist(how, from) < 0.3]).toEqual(['over', true]);
    expect(worked).toBeCloseTo(3, 0);
    expect(time).toBeLessThan(15);
  });

  it('get in from as near as there is room, and one after another', () => {
    const { body } = truck();
    const cab = { x: body.x + 2, y: body.y };
    const work = { x: body.x - body.length / 2 - 1.3, y: body.y };
    const all = [0, 1].map((i) =>
      world.outings.send(crew(cab, { x: work.x, y: work.y + 1.2 * i }, { stay: Infinity })),
    );
    run(12);
    expect(all.map(({ state }) => state)).toEqual(['there', 'there']);
    for (const how of all) world.outings.recall(how);
    const time = run(30, () => all.every(({ out }) => !out));
    expect([...all.map(({ state }) => state), time < 12]).toEqual(['over', 'over', true]);
  });

  it('stay where they are held up, if that is near enough', () => {
    const ends = (near?: number) => {
      town();
      const from = { x: 300, y: STREET + 6 },
        to = { x: 306, y: STREET + 6 };
      const how = world.outings.send(crew(from, to, { stay: Infinity, ...(near && { near }) }));
      run(2, () => how.x > 301);
      // Nobody gets any further than that from now on.
      const { onFoot } = world as unknown as { onFoot: FootWorld };
      const open = onFoot.open.bind(onFoot);
      onFoot.open = (tile, p, ...rest) => open(tile, p, ...rest) && p.x < 303;
      run(40, () => how.state !== 'going');
      return [how.state, +how.x.toFixed(1)];
    };
    expect([ends(), ends(2), ends(5)]).toEqual([['lost', 303], ['lost', 303], ['there', 303]]); // prettier-ignore
  });

  it('go straight across the street, and round a truck that stands in the way', () => {
    const { body } = truck();
    const far = { x: 300, y: STREET - 3 },
      near = { x: 300, y: STREET + 6 };
    const how = world.outings.send(crew(near, far));
    finish(how, () => expect(how.out && inside(how, body)).toBe(false));
    expect(how.state).toBe('over');
    life.movers.length = 0;
    const free = world.outings.send(crew(near, far));
    let off = 0;
    finish(free, () => {
      if (free.out) off = Math.max(off, Math.abs(free.x - 300));
    });
    expect([free.state, off < 0.7]).toEqual(['over', true]);
  });

  it.each([1.1, 1.25])('get out from between a truck and a wall, %s m apart', (gap) => {
    const { y, width } = truck().body;
    // A long house right by the curb, and what they have to do is behind it.
    const wall = y + width / 2 + gap;
    town([290, wall, 20, 6]);
    truck();
    const from = { x: 301, y: wall - gap / 2 };
    // None of the meters that ways are looked for in is in the middle of that gap.
    const to = { x: 301, y: from.y + 8.5 };
    const how = world.outings.send(crew(from, to));
    const { onFoot } = world as unknown as { onFoot: FootWorld };
    finish(how, () => {
      if (how.out) expect(onFoot.open(life, how, 0.2, true)).toBe(true);
    });
    expect(how.state).toBe('over');
  });

  const drive = (seconds: number, m: Mover) => {
    let slowest = Infinity;
    run(seconds, () => {
      const [car] = life.groundBodies(m);
      for (const b of bodies()) expect(bodiesOverlap(b, car!, -0.1)).toBe(false);
      slowest = Math.min(slowest, (m.v ?? 0) / pm);
    });
    return slowest;
  };
  it('and neighbors at the curb hold nobody up, unless they are in the way', () => {
    // In the lane of the other way, beside a truck that has gone.
    const hold = (sent: () => Outing) => {
      town();
      const how = world.outings.send(sent());
      run(20, () => how.state === 'there');
      expect(how.state).toBe('there');
      return drive(12, vehicle(250));
    };
    const waits = (to: Point) => () => neighbor({ stops: [{ to, pace: 3, stay: 60 }] });
    const works = (y: number) => () => crew({ x: 305, y: STREET + 5 }, { x: 305, y }, { stay: 60 });
    const free = hold(waits({ x: 305, y: 215 }));
    expect(free).toBeGreaterThan(3);
    expect(hold(waits(toss.to))).toBeGreaterThan(free - 0.5);
    expect(hold(works(STREET - 2.6))).toBeGreaterThan(free - 0.5);
    expect(hold(works(STREET + 2))).toBeLessThan(0.2);
  });

  it('let what drives past go first', () => {
    const car = vehicle(270);
    const how = world.outings.send(crew({ x: 305, y: STREET + 5 }, { x: 305, y: STREET - 5 }));
    drive(8, car);
    finish(how);
    expect(how.state).toBe('over');
  });

  it('do not wait for one that is not out', () => {
    const over = () => {
      const from = world.outings.send(crew({ x: 305, y: STREET + 5 }, { x: 305, y: STREET - 5 }));
      let steps = 0;
      while (from.state !== 'over' && steps < 600) {
        step();
        steps++;
      }
      return steps;
    };
    const free = over(),
      car = vehicle(303);
    Object.assign(car, { rank: 2, v: 8 * life.perMeter });
    drawn();
    expect(over()).toBeLessThan(free + 5);
    expect(life.movers).toContain(car);
  });
});

it('leaves everybody else alone, and does nothing before anyone is sent', () => {
  const day = (sent: boolean) => {
    town();
    const others = [40, 60, 90].map((x) => vehicle(x));
    expect(world.outings.idle).toBe(true);
    if (sent) world.outings.send(neighbor());
    const step = world.outings.step.bind(world.outings);
    let steps = 0;
    world.outings.step = (...args) => {
      steps++;
      step(...args);
    };
    run(20);
    expect(steps > 0).toBe(sent);
    return others.map(({ x, y, v, d }: Mover) => [x, y, v, d]);
  };
  expect(day(true)).toEqual(day(false));
});
