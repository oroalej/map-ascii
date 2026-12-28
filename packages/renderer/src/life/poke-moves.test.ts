import type { DialogueChoice } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { lngLatToTile, metersPerUnit, tileToLngLat } from '../raster/geometry';
import { CAR_ALARMS } from './car-alarms';
import { LifeBuilder, LifeLine } from './geometry';
import type { Visit } from './interactions';
import { askAside, IN_THE_WAY } from './in-the-way';
import { bodiesOverlap } from './occupancy';
import { POKED } from './pokes';
import { signalState } from './signals';
import { LifeWorld, type Gatherer, type Mover, type VisibleAgent, type Walker } from './simulate';
import { ASIDE } from './step-aside';
import { continuityMover, left } from './testing/continuity';
import { VEHICLES } from './vehicles';
import { alarmWorld } from './world/noise';
import { peddlerConfig, peddlerGeometry } from './testing/peddlers';

const pm = 1 / metersPerUnit(left);
/** Everything is laid out around the middle of the tile, in meters. */
const m = (value: number) => 2048 + value * pm;
const BOLT = { kind: 'thunder', lng: 0, lat: 0, reach: 1500, loud: 1, passed: 1500 } as const;
const ROAD = 0;
const PATH = 1;
/** Half the carriageway, and how far a sidewalk runs beside it. */
const HALF = 7;
const CURB = 0.65;
const member = (figure: Walker['figure'] = 'adult'): Walker => ({
  figure,
  shirt: 0,
  umbrella: 0.1,
  canopy: 0,
  lateral: 0,
  back: 0,
  step: 0,
});

const greeting: DialogueChoice = {
  id: 'greet',
  kind: 'greet',
  profile: 'greeting',
  period: 'afternoon',
  delivery: 'utterance',
  speakers: [0],
  turns: 1,
};

/** A road along y = 0 with a path `path` m from its middle, a river further off, and nobody about. */
function street({ signal = false, path = HALF + CURB, speaks = false, cell = 1 } = {}) {
  const b = new LifeBuilder();
  const line = (y: number, kind: LifeLine, width?: number) =>
    b.line(
      [
        { x: -100, y: m(y) },
        { x: 4196, y: m(y) },
      ],
      kind,
      width,
    );
  line(0, LifeLine.roadMajor, 2 * HALF);
  line(path, LifeLine.path);
  line(80, LifeLine.river, 20);
  if (signal) {
    b.line(
      [
        { x: m(0), y: 0 },
        { x: m(0), y: 4096 },
      ],
      LifeLine.roadMinor,
      6,
    );
    b.signal({ x: m(0), y: m(0) }, 8, 90, 0, true, undefined, { seed: 0 });
  }
  const moments = speaks ? { dialogue: [greeting] } : { enabled: false };
  const world = new LifeWorld(undefined, undefined, moments, false);
  world.enableTaps();
  world.sync([{ key: 'street', tile: left, life: b.finish() }]);
  const life = world.resident('street')!;
  for (const all of [life.movers, life.gatherers, life.flocks, life.parked, life.stalls])
    all.length = 0;
  const at = tileToLngLat(left, { x: m(0), y: m(0) });
  world.setEmojiView([19, 1, at]);
  let id = 0;
  const step = (dt: number, tapped?: object) => {
    const target = world.tapSources!.latest().findIndex((t) => t?.owner === tapped);
    if (tapped) expect(target).toBeGreaterThanOrEqual(0);
    world.step(
      dt,
      undefined,
      19,
      undefined,
      undefined,
      { rain: 0, minutes: 780 },
      cell,
      1.8,
      1,
      undefined,
      undefined,
      undefined,
      tapped && [
        {
          id: ++id,
          generation: 1,
          frame: world.tapSources!.frame,
          at,
          pointer: 'touch',
          cellMeters: 1,
          agent: target,
        },
      ],
    );
    return world.visible(19, 1, at);
  };
  const show = (owner: object): VisibleAgent | undefined => {
    const agents = world.visible(19, 1, at);
    return agents[world.tapSources!.latest().findIndex((t) => t?.owner === owner)];
  };
  return {
    world,
    life,
    step,
    /** Clicks someone, and gives their answer. */
    poke(owner: object) {
      world.visible(19, 1, at);
      step(0.05, owner);
      return world.tapReceipts![0]!.reply;
    },
    run(seconds: number, each?: (agents: VisibleAgent[]) => void) {
      for (let t = 0; t < seconds; t += 0.05) {
        const agents = step(0.05);
        each?.(agents);
      }
    },
    bubble: (owner: object) => show(owner)?.emoji?.mood,
    says: (owner: object) => show(owner)?.speech?.exchangeId,
    /** Where something is drawn, in meters from the middle. */
    place(owner: object) {
      const { lng, lat } = show(owner)!;
      const { x, y } = lngLatToTile(left, lng, lat);
      return { x: (x - 2048) / pm, y: (y - 2048) / pm };
    },
    walker(x: number, over: Partial<Mover> = {}) {
      const person = continuityMover(life, m(x), 'person');
      const speed = 1.2 * pm;
      const from = life.geo.starts[PATH]!;
      Object.assign(
        person,
        { line: PATH, from, y: m(path), speed, v: speed, group: [member()] },
        over,
      );
      life.movers.push(person);
      return person;
    },
    vehicle(x: number, over: Partial<Mover> = {}) {
      const car = continuityMover(life, m(x));
      Object.assign(car, { line: ROAD, y: m(0), v: 0, vehicle: 'jeepney' }, over);
      life.movers.push(car);
      return car;
    },
    /** Someone standing about at a place, `y` from the middle of the road. */
    stander(x: number, y: number, over: Partial<Gatherer> = {}) {
      const g: Gatherer = {
        place: 'monument',
        behavior: 'gather',
        cx: m(x),
        cy: m(y + 20),
        inner: 2 * pm,
        outer: 25 * pm,
        x: m(x),
        y: m(y),
        hx: 1,
        hy: 0,
        tx: m(x),
        ty: m(y),
        speed: 0.8 * pm,
        pause: 1000,
        walked: 0,
        rank: 0,
        walker: member(),
        rx: 0,
        ry: 0,
        sign: 1,
        ...over,
      };
      life.gatherers.push(g);
      return g;
    },
  };
}
/** Others all round someone who stands at a place beside the road. */
const wallIn = (f: ReturnType<typeof street>, x: number, y: number) => {
  for (const [dx, dy] of [
    [-1.2, 0.4],
    [1.2, 0.4],
    [-0.7, 1.2],
    [0.7, 1.2],
    [0, 1.6],
    [-1.9, 1.2],
    [1.9, 1.2],
    [-1, 2.2],
    [1, 2.2],
    [0, 2.6],
    [-2.2, 0.2],
    [2.2, 0.2],
  ] as const)
    f.stander(x + dx, y + dy);
};
const apart = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y) / pm;

describe('poking someone on foot', () => {
  it('gets a wave from a walker once, and then sends them off faster and crosser', () => {
    const f = street({ path: 20 });
    const person = f.walker(0);
    const walked = (seconds: number) => {
      const from = { ...person };
      f.run(seconds);
      return apart(person, from) / seconds;
    };
    f.run(1);
    const pace = walked(1);
    expect(f.poke(person)).toEqual({ mood: 'wave', temper: 0 });
    expect(walked(0.5)).toBeLessThan(pace * 1.2);
    for (const [mood, temper] of [
      ['sideeye', 1],
      ['angry', 2],
      ['furious', 3],
      ['furious', 3],
    ] as const) {
      expect(f.poke(person)).toEqual({ mood, temper });
      expect(f.bubble(person)).toBe(mood);
      expect(walked(1)).toBeGreaterThan(pace * 1.2);
    }
    f.run(4 * POKED.coolS + 1);
    expect(f.poke(person)).toEqual({ mood: 'wave', temper: 0 });
  });

  it('breaks off what they were saying once they are annoyed', () => {
    const f = street({ path: 20, speaks: true });
    const person = f.walker(0);
    f.run(0.5);
    expect(f.poke(person)).toEqual({ mood: 'wave', temper: 0 });
    expect(f.says(person)).toBe('greet');
    expect(f.poke(person)).toEqual({ mood: 'sideeye', temper: 1 });
    expect([f.says(person), f.bubble(person)]).toEqual([undefined, 'sideeye']);
    f.run(1);
    expect(f.bubble(person)).toBe('sideeye');
  });

  it('gets someone who stopped in the way of the traffic going at once', () => {
    const f = street();
    const person = f.walker(0, { pause: 60, v: 0 });
    f.run(0.5);
    const from = { ...person };
    expect(f.life.canIdle(person)).toBe(true);
    expect(f.poke(person)).toEqual({ mood: 'angry', temper: 1 });
    expect(f.bubble(person)).toBe('angry');
    f.run(2);
    expect(person.pause).toBe(0);
    expect(apart(person, from)).toBeGreaterThan(2 * 1.2 * 1.1);
    expect(f.poke(person)).toEqual({ mood: 'angry', temper: 2 });
    expect(f.poke(person)).toEqual({ mood: 'furious', temper: 3 });
  });

  it('greets first where nobody is in the way, and frightens a child', () => {
    const f = street({ path: 20 });
    const [person, child] = [0, 5].map((x) => f.walker(x, { pause: 60, v: 0 }));
    child!.group = [member('child')];
    f.run(0.5);
    expect(f.poke(person!)).toEqual({ mood: 'wave', temper: 0 });
    expect(person!.pause).toBeGreaterThan(50);
    expect(f.poke(person!)).toEqual({ mood: 'sideeye', temper: 1 });
    expect(person!.pause).toBe(0);
    expect([1, 2, 3, 4].map(() => f.poke(child!)!.mood)).toEqual([
      'wave',
      'sideeye',
      'scared',
      'crying',
    ]);
  });

  it.each([0, 1, 2.5, 4])(
    'has someone at the edge of the road step off it, on foot, and come back when left alone (%s)',
    (facing) => {
      const f = street({ path: 40 });
      const g = f.stander(0, HALF + CURB, { hx: Math.cos(facing), hy: Math.sin(facing) });
      f.run(0.5);
      const from = { ...g };
      expect(f.life.canIdle(g, POKED.roadM)).toBe(false);
      expect(f.poke(g)).toEqual({ mood: 'angry', temper: 1 });
      let most = 0,
        last = { ...g };
      f.run(2.5, () => {
        const by = apart(g, last);
        most = Math.max(most, by);
        // They face the way they go.
        if (by > 0.01)
          expect(((g.x - last.x) * g.hx + (g.y - last.y) * g.hy) / pm / by).toBeGreaterThan(0.95);
        last = { ...g };
      });
      // A walk, not a jump.
      expect(most).toBeLessThan(ASIDE.pace * 0.05 * 1.1);
      expect(apart(g, from)).toBeGreaterThan(1.4);
      expect(apart(g, from)).toBeLessThan(2.6);
      expect(g.walked).toBeGreaterThan(from.walked + 1);
      expect(f.life.canIdle(g, POKED.roadM)).toBe(true);
      const there = { ...g };
      f.run(4);
      expect(apart(g, there)).toBeLessThan(0.1);
      f.run(ASIDE.stay);
      expect(apart(g, from)).toBeLessThan(0.3);
    },
  );

  it('keeps someone where they are when there is nowhere to go', () => {
    const f = street({ path: 40 });
    const g = f.stander(0, HALF + CURB);
    wallIn(f, 0, HALF + CURB);
    f.run(0.5);
    const from = { ...g };
    expect(f.poke(g)).toEqual({ mood: 'angry', temper: 1 });
    f.run(3);
    expect(apart(g, from)).toBeLessThan(0.1);
  });

  it('has nobody hurry on for good who is clicked again with no way left', () => {
    const f = street({ path: 40 });
    const g = f.stander(0, HALF + CURB);
    f.run(0.5);
    const { drive } = g;
    f.poke(g);
    f.run(0.4);
    expect(g.drive).not.toBe(drive);
    wallIn(f, (g.x - 2048) / pm, (g.y - 2048) / pm);
    f.poke(g);
    f.run(ASIDE.stay + 2);
    expect(g.drive).toBe(drive);
  });

  it.each([
    ['seated', { behavior: 'sit' }],
    ['at work', { behavior: 'work' }],
    ['at church', { place: 'worship' }],
  ] as const)('only annoys someone %s, who stays put', (_, over) => {
    const f = street({ path: 40 });
    const g = f.stander(0, HALF + CURB, over);
    f.run(0.5);
    const from = { ...g };
    expect([1, 2, 3, 4].map(() => f.poke(g)!.mood)).toEqual([
      'wave',
      'sideeye',
      'angry',
      'furious',
    ]);
    f.run(3);
    expect(apart(g, from)).toBeLessThan(0.01);
  });

  it('only annoys a vendor, who stays at the stall', () => {
    const f = street({ path: 40 });
    const stall = {
      x: m(0),
      y: m(12),
      hx: 1,
      hy: 0,
      paint: 0,
      shirt: 0,
      side: 1 as const,
      rank: 0,
      open: true,
    };
    f.life.stalls.push(stall);
    f.life.scenes.addStall(stall);
    f.run(0.5);
    const before = { ...stall };
    expect([1, 2, 3, 4].map(() => f.poke(stall)!.mood)).toEqual([
      'wave',
      'sideeye',
      'angry',
      'furious',
    ]);
    expect(f.bubble(stall)).toBe('furious');
    f.run(2);
    expect(stall).toEqual(before);
  });

  it('has a peddler call, and only amuses them', () => {
    const world = new LifeWorld(undefined, undefined, { enabled: false }, false);
    world.enableTaps();
    world.setPeddlers([{ ...peddlerConfig, perTile: 1 }]);
    world.sync([{ key: 'path', tile: left, life: peddlerGeometry() }]);
    const at = tileToLngLat(left, { x: 1500, y: 1500 });
    const step = (id?: number) => {
      const agent = world.visible(19, 1, at).findIndex((a) => a.peddler);
      const frame = world.tapSources!.frame;
      const env = { rain: 0, minutes: 480 };
      // prettier-ignore
      world.step(0.05, undefined, 19, undefined, undefined, env, 1, 1.8, 1, undefined, undefined, undefined,
        id === undefined ? undefined : [{ id, generation: 1, frame, at, agent, pointer: 'touch', cellMeters: 1 }]);
      const shows = world.visible(19, 1, at).find((a) => a.peddler);
      return [world.tapReceipts?.[0]?.reply?.mood, shows?.emoji?.mood];
    };
    step();
    expect([1, 2, 3, 4].map(step)).toEqual(
      ['happy', 'playful', 'silly', 'silly'].map((mood) => [mood, mood]),
    );
  });

  it('leaves alone who waits at a curb, and who visits a grave', () => {
    const f = street();
    const person = f.walker(0);
    const visitor = f.stander(0, 20);
    expect([person, visitor].map((one) => f.life.engaged(one))).toEqual([false, false]);
    person.crossingWait = { waiting: true } as unknown as Mover['crossingWait'];
    visitor.seasonal = 'visitors';
    expect([person, visitor].map((one) => f.life.engaged(one))).toEqual([true, true]);
  });
});

describe('poking whoever drives', () => {
  const stopAt = (car: Mover): Visit['site'] => ({
    x: car.x,
    y: car.y,
    kind: 'terminal',
    modes: 3,
    covered: false,
    queue: [],
    capacity: 3,
    hx: 1,
    hy: 0,
    road: ROAD,
    roadWidth: 2 * HALF,
    direction: 1,
  });
  const dwell = (f: ReturnType<typeof street>, car: Mover) => {
    f.life.scenes.services.set(car, { site: stopAt(car), time: 40, boarded: 0, arriving: false });
    car.pause = 40;
  };

  it('has a moving one honk, and then lose patience', () => {
    const f = street();
    const car = f.vehicle(-20, { v: 8 * pm });
    f.run(0.2);
    expect([1, 2, 3, 4].map(() => f.poke(car))).toEqual([
      { mood: 'honk', temper: 0 },
      { mood: 'impatient', temper: 1 },
      { mood: 'angry', temper: 2 },
      { mood: 'furious', temper: 3 },
    ]);
    expect(f.bubble(car)).toBe('furious');
  });

  it('gets a wave from whoever is in a boat, and then no more than looks', () => {
    const f = street();
    const boat = continuityMover(f.life, m(0), 'boat');
    const speed = 1 * pm;
    Object.assign(boat, { line: 2, from: f.life.geo.starts[2], y: m(80), speed, v: speed });
    f.life.movers.push(boat);
    f.run(0.5);
    expect([1, 2, 3, 4].map(() => [f.poke(boat)?.mood, f.bubble(boat)])).toEqual(
      ['wave', 'sideeye', 'angry', 'furious'].map((mood) => [mood, mood]),
    );
    expect(boat.v).toBeGreaterThan(speed * 0.9);
  });

  it('has one that waits at a stop pull away early', () => {
    const f = street();
    const car = f.vehicle(-20);
    dwell(f, car);
    f.run(1);
    const from = { ...car };
    expect(car.v).toBe(0);
    expect(f.poke(car)).toEqual({ mood: 'impatient', temper: 1 });
    f.run(4);
    expect(apart(car, from)).toBeGreaterThan(5);
    expect(f.life.scenes.services.has(car)).toBe(false);
  });

  it('lets someone get in first', () => {
    const f = street();
    const car = f.vehicle(-20);
    dwell(f, car);
    const passenger = f.walker(-20);
    f.life.scenes.services.get(car)!.passenger = passenger;
    f.life.scenes.cutShort(car);
    expect(f.life.scenes.services.has(car)).toBe(true);
  });

  it('keeps it behind a red light all the same', () => {
    const f = street({ signal: true });
    const { seed } = f.life.signals.signals[0]!;
    const light = () => signalState(seed, f.world.signalClock).a;
    while (light() !== 'red') f.step(0.5);
    const car = f.vehicle(-14);
    dwell(f, car);
    f.run(0.5);
    f.poke(car);
    let drove = false;
    f.run(8, () => {
      if (light() !== 'red') return;
      drove ||= car.v! > 0;
      expect(car.x).toBeLessThan(m(-3));
    });
    expect(drove).toBe(true);
  });

  it('keeps it behind whoever is in front of it', () => {
    const f = street({ path: 40 });
    const car = f.vehicle(-20);
    dwell(f, car);
    f.run(0.5);
    const g = f.stander(-12, f.place(car).y, { behavior: 'sit' });
    const from = { ...car };
    expect(f.poke(car)).toEqual({ mood: 'impatient', temper: 1 });
    f.run(6);
    expect(car.x).toBeGreaterThan(from.x);
    expect(car.x).toBeLessThan(g.x - 3 * pm);
    expect(car.v).toBeLessThan(0.1 * pm);
  });

  it('has one that is stuck back up a little and try again, but never into what is behind it', () => {
    const f = street({ path: 40 });
    const car = f.vehicle(-20);
    f.run(0.1);
    const lane = f.place(car).y;
    f.stander(-15.5, lane, { behavior: 'sit' });
    f.run(3);
    const poked = (guardWait: number) => {
      const from = car.x;
      let back = 0;
      car.guardWait = guardWait;
      expect(f.poke(car)?.temper).toBeGreaterThan(0);
      f.run(3, () => (back = Math.max(back, (from - car.x) / pm)));
      return back;
    };
    expect(poked(0)).toBeLessThan(0.1);
    expect(poked(5)).toBeGreaterThan(1);
    f.run(3);
    const behind = f.vehicle(-20, { x: car.x - 7 * pm, d: car.d - 7 * pm, pause: 1000 });
    f.life.scenes.services.set(behind, {
      site: stopAt(behind),
      time: 1000,
      boarded: 0,
      arriving: false,
    });
    f.run(0.5);
    poked(5);
    expect((car.x - behind.x) / pm).toBeGreaterThan(5);
  });

  it('honks at who stands about where it has to pass, and they step aside for good', () => {
    const f = street({ path: 40, cell: 2.3 });
    const car = f.vehicle(-12, { lane: 1.5, chosenLane: 1.5 });
    const g = f.stander(0, HALF + CURB - 0.05);
    f.run(6);
    // Its characters are wider than it, so it would never have got past them.
    expect(f.place(car).x).toBeLessThan(-3);
    const moods = new Set<string | undefined>();
    f.run(IN_THE_WAY.after + 3, () => moods.add(f.bubble(g)));
    expect(f.place(car).x).toBeGreaterThan(0);
    expect([...moods]).toContain('rushing');
    f.run(ASIDE.stay + 2);
    expect(f.place(g).y).toBeGreaterThan(HALF + CURB + 1);
  });

  it('squeezes by whoever stays beside its lane, without touching them', () => {
    const f = street({ path: 40, cell: 2.3 });
    const car = f.vehicle(-12, { lane: 1.5, chosenLane: 1.5 });
    const g = f.stander(0, HALF + CURB - 0.05);
    g.buys = {};
    const from = { ...f.place(g) };
    f.run(6);
    expect(f.place(car).x).toBeLessThan(-3);
    f.run(IN_THE_WAY.after + IN_THE_WAY.past, () =>
      expect(bodiesOverlap(f.life.groundBodies(car)[0]!, f.life.groundBodies(g)[0]!)).toBe(false),
    );
    expect(f.place(car).x).toBeGreaterThan(2);
    expect(f.place(g)).toEqual(from);
  });

  /** Somebody who waits there, and how they do after a driver has stood before them for a while. */
  const waiting = (y: number, over: Partial<Visit['site']> = {}) => {
    const f = street({ path: 40 });
    const car = f.vehicle(-6, { lane: 1.5, chosenLane: 1.5, roadShift: 1 });
    const { visits, services } = f.life.scenes;
    const wait = (y: number, x = 0) => {
      const person = f.walker(x, { y: m(y), v: 0 }),
        at = { x: person.x, y: person.y },
        back = { x: at.x, y: m(HALF + 3) };
      visits.set(person, {
        ...{ state: 'wait', path: [back, at], trail: [back], next: 2, time: 1000, seat: 0 },
        ...{ blocked: 0, sheltering: false },
        ...{ site: { ...at, kind: 'curb', queue: [person], capacity: 4, modes: 0, hx: 1, hy: 0, ...over } }, // prettier-ignore
      } as unknown as Visit);
      return () => visits.get(person)?.state;
    };
    const state = wait(y),
      { site } = [...visits.values()][0]!;
    const held = (seconds: number, stands = true) => {
      car.v = stands ? 0 : 4 * pm;
      for (let t = 0; t < seconds; t += 0.1) askAside(f.life, car, stands, 0.1, 1);
      return state();
    };
    return { car, held, wait, visits, site, services };
  };
  /** Where a jeepney that far to the side can't get by. */
  const OUT = HALF + CURB;
  it('has whoever waits for a ride give it up where a driver cannot even squeeze by', () => {
    const { car, held } = waiting(OUT);
    expect(held(IN_THE_WAY.after + 1)).toBe('wait');
    expect(car.squeezes).toBeGreaterThan(0);
    expect(held(IN_THE_WAY.again)).toBe('return');
  });
  it('sends nobody off at the first honk, however lately it squeezed by someone else', () => {
    const { car, held } = waiting(OUT);
    held(IN_THE_WAY.after + 1);
    held(1, false);
    expect(car.squeezes).toBeGreaterThan(0);
    expect(held(IN_THE_WAY.after + 1)).toBe('wait');
    expect(held(IN_THE_WAY.again)).toBe('return');
  });
  it('honks at the next one twice too, though it has only crept on to them', () => {
    const { held, wait, visits } = waiting(OUT);
    held(IN_THE_WAY.after + 1);
    visits.clear();
    const next = wait(OUT);
    held(IN_THE_WAY.again);
    expect(next()).toBe('wait');
    held(IN_THE_WAY.again);
    expect(next()).toBe('return');
  });
  it('sends off the one it brakes for, not whoever waits nearer beside its way', () => {
    const { held, wait } = waiting(OUT);
    const beside = wait(OUT + 0.8, -1.5);
    expect(held(IN_THE_WAY.after + IN_THE_WAY.again + 1)).toBe('return');
    expect(beside()).toBe('wait');
  });
  it('leaves those alone who queue at a stall, or whose ride is pulling over', () => {
    const long = IN_THE_WAY.after + 3 * IN_THE_WAY.again;
    expect(waiting(OUT, { kind: 'vendor' }).held(long)).toBe('wait');
    const { held, site, services, car } = waiting(OUT);
    services.set({ ...car }, { site, time: 9, boarded: 0, arriving: true });
    expect(held(long)).toBe('wait');
  });

  it('gets by a dog that goes to and fro beside its front, as it would cross right there', () => {
    const f = street({ path: 40 });
    const car = f.vehicle(-12, { lane: 1.5, chosenLane: 1.5 });
    const { x, y } = f.place(car);
    const dog = f.stander(0, y - 1.55);
    dog.buys = {};
    let t = 0;
    f.run(20, () => {
      t += 0.05;
      const by = (f.place(car).x - x) * pm;
      // It stays beside its front, sometimes near enough to hold it, until that has gone past.
      if (f.place(car).x < x + 3) Object.assign(dog, { x: m(x + 2) + by, y: m(y - 1.55 - (t % 3 > 2 ? 0.8 : 0)) }); // prettier-ignore
    });
    expect(f.place(car).x).toBeGreaterThan(x + 10);
  });

  it('brakes for people while it slows down to stop in its lane by itself', () => {
    const f = street({ path: 40 });
    const car = f.vehicle(-40, { lane: 1.5, chosenLane: 1.5, v: 9 * pm, speed: 9 * pm });
    const g = f.stander(0, 5.2);
    g.buys = {};
    f.world.service.paces.set(car, 9);
    let least = Infinity;
    f.run(10, () => (least = Math.min(least, f.place(g).x - f.place(car).x)));
    // From its middle: as far off as any other stays, and it has stopped there.
    expect(least).toBeGreaterThan(VEHICLES.jeepney.length / 2 + 1.5);
    expect(car.v).toBeLessThan(0.1 * pm);
    f.world.service.paces.clear();
    const { x } = f.place(car);
    f.run(3);
    expect(Math.abs(f.place(car).x - x)).toBeLessThan(0.5);
  });

  it('hurries those on foot before a horn, wherever it sounds', () => {
    const f = street({ path: 20 });
    const near = f.stander(5, 12);
    const far = f.stander(20, 12);
    const behind = f.stander(-3, 12);
    const beside = f.stander(5, 17);
    f.run(0.5);
    const from = [near, far, behind, beside].map((g) => ({ ...g }));
    f.world.hurryAhead(f.life, { x: m(0), y: m(12) }, { hx: 1, hy: 0 });
    f.run(3);
    const moved = [near, far, behind, beside].map((g, i) => apart(g, from[i]!) > 1);
    expect(moved).toEqual([true, false, false, false]);
  });

  it('sets off the alarm of a parked car, for longer the second time, and not of a tricycle', () => {
    const f = street();
    const park = (vehicle: 'car' | 'tricycle' | 'bicycle', x: number) => {
      const at = { x: m(x), y: m(5), hx: 1, hy: 0, paint: 0, rank: 0, vehicle, share: 0, slot: 0 };
      f.life.parked.push(at as unknown as (typeof f.life.parked)[number]);
      return at;
    };
    const [car, tricycle, bicycle] = [park('car', 0), park('tricycle', 8), park('bicycle', 12)];
    const flashing = (agents: VisibleAgent[]) => agents.find((a) => a.vehicle === 'car')?.lamps;
    f.run(0.5, (agents) => expect(flashing(agents)).toBeUndefined());
    for (const seconds of POKED.alarmS) {
      expect(f.poke(car)).toEqual({ mood: 'honk', temper: 1 });
      expect(f.bubble(car)).toBe('honk');
      const seen = new Set<boolean | undefined>();
      let t = 0,
        until = 0;
      f.run(seconds + 1, (agents) => {
        t += 0.05;
        const lamps = flashing(agents);
        if (!lamps) return;
        until = t;
        seen.add(lamps.kind === 'hazard' && lamps.on);
      });
      expect(seen).toEqual(new Set([true, false]));
      expect(until).toBeGreaterThan(seconds - 0.3);
      expect(until).toBeLessThan(seconds + 0.1);
    }
    expect([tricycle, bicycle].map((one) => f.poke(one))).toEqual([undefined, undefined]);
  });

  it('has the alarm that thunder sets off wail with its bubble over it until a click turns it off', () => {
    const f = street();
    const car = { x: 0, y: m(5), hx: 1, hy: 0, paint: 0, rank: 0, vehicle: 'car', share: 0 };
    f.life.parked.push(car as unknown as (typeof f.life.parked)[number]);
    const wails = (agents: VisibleAgent[]) => agents.find((a) => a.vehicle === 'car');
    f.run(0.5, (agents) => expect(wails(agents)?.wails).toBeUndefined());
    const cars = alarmWorld(f.world, undefined);
    const { emojiClock } = f.world;
    const found = { life: f.life, car: car as never, meters: 0 };
    // The die of each is its own: one of many bolts sets it off.
    for (let i = 0; i < 20 && !f.world.carAlarms.going; i++)
      f.world.carAlarms.hear({ ...cars, cars: () => [found] }, BOLT, emojiClock);
    let seen: VisibleAgent | undefined;
    f.run(CAR_ALARMS.after[1] + 1, (agents) => (seen = wails(agents)));
    expect(seen).toMatchObject({
      wails: true,
      emoji: { mood: 'alarm' },
      lamps: { kind: 'hazard' },
    });
    expect(f.poke(car)).toEqual({ mood: 'hush', temper: 0 });
    f.run(0.2, (agents) => expect(wails(agents)?.wails).toBeUndefined());
  });
});
