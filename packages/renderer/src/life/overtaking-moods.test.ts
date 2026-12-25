import { describe, expect, it } from 'vitest';
import { packAgents, unpackAgents } from './agent-frame';
import { FLASH, flashLit } from './lamps';
import { flashOf, OVERTAKING, OvertakingMoods, type Asked } from './overtaking-moods';
import type { Mover } from './simulate';
import {
  driver,
  place,
  placeOf,
  streetGeometry,
  stepStreet,
  streetWorld,
} from './testing/narrow-street';

const crowd = () => Array.from({ length: 400 }, (_, i) => ({ rank: (i + 0.5) / 400 }) as Mover);
/** What so many drivers show, each after the same thing. */
const shown = (happens: (moods: OvertakingMoods, m: Mover) => void) => {
  const moods = new OvertakingMoods();
  for (const m of crowd()) happens(moods, m);
  return moods.drain(0);
};
const share = (asked: readonly Asked[]) => asked.length / 400;

it('has most of them sound their horn as they pull out, and few on a street with more lanes', () => {
  const middle = shown((moods, m) => moods.out(m)),
    lane = shown((moods, m) => moods.out(m, true));
  expect(new Set([...middle, ...lane].map(({ mood }) => mood))).toEqual(new Set(['honk']));
  expect(share(middle)).toBeCloseTo(OVERTAKING.horn.middle, 1);
  expect(share(lane)).toBeCloseTo(OVERTAKING.horn.lane, 1);
});

it('leaves a driver who overtakes one after the other at one horn for a while', () => {
  const moods = new OvertakingMoods(),
    m = crowd()[7]!,
    horns: number[] = [];
  for (let clock = 0; clock < 300; clock += 3) {
    moods.out(m);
    if (moods.drain(clock).length) horns.push(clock);
  }
  expect(horns.length).toBeGreaterThan(5);
  for (const [i, at] of horns.entries())
    if (i) expect(at - horns[i - 1]!).toBeGreaterThanOrEqual(OVERTAKING.every);
});

it('shows now and then what one of the two thinks of it, and never both', () => {
  const other = { rank: 0.5 } as Mover;
  const asked = shown((moods, m) => moods.past(m, other)),
    theirs = asked.filter(({ owner }) => owner === other);
  expect(share(theirs)).toBeCloseTo(OVERTAKING.passed, 1);
  expect(share(asked)).toBeCloseTo(OVERTAKING.past + OVERTAKING.passed, 1);
  expect(theirs.every(({ after }) => after > 0)).toBe(true);
  // Whoever stands at the curb doesn't mind.
  expect(share(shown((moods, m) => moods.past(m)))).toBeCloseTo(OVERTAKING.past, 1);
  // One that has to fall back had a fright.
  const back = new Set(shown((moods, m) => moods.back(m)).map(({ mood }) => mood));
  expect(back).toEqual(new Set(OVERTAKING.moods.back));
});

it('has a rider before a red light, or whoever lets others go first, show something once in a stop', () => {
  const other = { rank: 0.5 } as Mover;
  const front = shown((moods, m) => moods.front(m, other)),
    theirs = front.filter(({ owner }) => owner === other);
  expect(share(theirs)).toBeCloseTo(OVERTAKING.behind, 1);
  expect(share(front)).toBeCloseTo(OVERTAKING.front + OVERTAKING.behind, 1);
  expect(share(shown((moods, m) => moods.yields(m)))).toBeCloseTo(OVERTAKING.yields, 1);
  // They are told of it for as long as they stand there, and again the next time.
  const moods = new OvertakingMoods(),
    riders = crowd().slice(0, 20),
    stops: number[] = [];
  for (let clock = 0; clock < 3000; clock += 0.5)
    if (clock % 60 < 20) {
      for (const m of riders) moods.front(m);
      if (moods.drain(clock).length) stops.push(clock % 60);
    }
  expect(new Set(stops)).toEqual(new Set([0]));
  expect(stops.length).toBeGreaterThan(20);
});
it('has one of two at a narrow place show something now and then, and who backs up more often', () => {
  const other = { rank: 0.5 } as Mover;
  const asked = shown((moods, m) => moods.turn(m, other)),
    theirs = asked.filter(({ owner }) => owner === other);
  expect(share(theirs)).toBeCloseTo(OVERTAKING.waited, 1);
  expect(share(asked)).toBeCloseTo(OVERTAKING.turn + OVERTAKING.waited, 1);
  const backs = shown((moods, m) => moods.retreat(m));
  expect(share(backs)).toBeCloseTo(OVERTAKING.retreat, 1);
  // Backing up bit by bit, it shows that once.
  const moods = new OvertakingMoods(),
    m = crowd()[7]!;
  let times = 0;
  for (let clock = 0; clock < 100; clock += 5) {
    moods.retreat(m);
    times += moods.drain(clock).length;
  }
  expect(times).toBeLessThanOrEqual(1);
  expect(new Set(backs.map(({ mood }) => mood))).toEqual(new Set(OVERTAKING.moods.retreat));
});

it('sounds a horn on the street as it pulls out, and nothing where nobody is overtaken', () => {
  const horns = (theirs: number) => {
    let heard = 0;
    for (let i = 0; i < 6; i++) {
      const { world, life } = streetWorld();
      const m = driver(life, 'car', -130, 1, 8);
      m.rank = i / 6;
      life.movers.push(driver(life, 'car', -110, 1, theirs), m);
      for (let step = 0; step < 240 && placeOf(life, m).x < 100; step++) {
        stepStreet(world);
        const cue = life.emoji.memory.cue(m);
        if (cue?.mood !== 'honk') continue;
        expect(cue.subject).toBe('driver');
        expect(m.maneuver?.kind).toBe('pass');
        heard++;
        break;
      }
    }
    return heard;
  };
  expect(horns(3)).toBeGreaterThan(1);
  expect(horns(8)).toBe(0);
});

describe('at night', () => {
  /** Who blinks and who sounds the horn, each driver by themselves. */
  const night = (over: Partial<Mover> = {}, lane = false) => {
    const all = crowd().map((m): Mover => ({ ...m, vehicle: 'car', ...over }));
    const horns = all.filter((m) => {
      const moods = new OvertakingMoods();
      moods.out(m, lane);
      return moods.drain(100, 40).some(({ mood }) => mood === 'honk');
    });
    return { all, horns, blinks: all.filter((m) => flashOf(m, 40) !== undefined) };
  };

  it('has nine in ten of them blink their headlights instead, and none do both', () => {
    for (const [lane, often] of [
      [false, OVERTAKING.horn.middle],
      [true, OVERTAKING.horn.lane],
    ] as const) {
      const { horns, blinks } = night({}, lane);
      expect((horns.length + blinks.length) / 400).toBeCloseTo(often, 1);
      expect(horns.length / (horns.length + blinks.length)).toBeGreaterThan(0.03);
      expect(horns.length / (horns.length + blinks.length)).toBeLessThan(0.2);
      expect(horns.filter((m) => blinks.includes(m))).toEqual([]);
    }
    // One without headlights has only its bell, and an ambulance its beacon.
    expect(night({ vehicle: 'bicycle' }).blinks).toEqual([]);
    expect(night({ emergency: {} as NonNullable<Mover['emergency']> }).blinks).toEqual([]);
  });

  it('never blinks by day', () => {
    const all = crowd().map((m): Mover => ({ ...m, vehicle: 'car' })),
      moods = new OvertakingMoods();
    for (const m of all) moods.out(m);
    expect(share(moods.drain(0))).toBeCloseTo(OVERTAKING.horn.middle, 1);
    expect(all.filter((m) => flashOf(m, 0) !== undefined)).toEqual([]);
  });

  it('blinks no sooner again than it would sound the horn, and no two at a time', () => {
    const moods = new OvertakingMoods(),
      m: Mover = { ...crowd()[7]!, vehicle: 'car' },
      began: number[] = [];
    for (let clock = 0; clock < 300; clock += 3) {
      moods.out(m);
      moods.drain(clock, clock);
      if (flashOf(m, clock) === 0) began.push(clock);
    }
    expect(began.length).toBeGreaterThan(5);
    for (const [i, at] of began.entries())
      if (i) expect(at - began[i - 1]!).toBeGreaterThanOrEqual(OVERTAKING.every);
    const many = crowd().map((m): Mover => ({ ...m, vehicle: 'car' }));
    for (const m of many) moods.out(m);
    moods.drain(400, 400);
    expect(many.filter((m) => flashOf(m, 400) !== undefined)).toHaveLength(1);
  });

  /** A car that gets past a slow one, seen after each step of it. */
  const pass = (sunAltitude: number, hold = false) => {
    const { world, life, center } = streetWorld(streetGeometry(), undefined, true);
    const m = driver(life, 'car', -130, 1, 8);
    // This one is quick to blink.
    m.rank = 0.3;
    life.movers.push(driver(life, 'car', -110, 1, 3), m);
    const seen: { flash?: number; honks: boolean; out: boolean; at: number[] }[] = [];
    let held = false,
      since = 0;
    for (let step = 0; step < 240 && placeOf(life, m).x < 100; step++) {
      world.step(0.05, undefined, 19, undefined, undefined, {
        minutes: 1200,
        rain: 0,
        sunAltitude,
      });
      const agents = world.visible(19, 1, center),
        agent = agents.find(({ lng }) => Math.abs(lng - place(placeOf(life, m).x)[0]) < 1e-9)!;
      expect(unpackAgents(packAgents(agents))).toEqual(agents);
      const { x, y } = placeOf(life, m);
      seen.push({
        flash: agent.flash,
        honks: life.emoji.memory.cue(m)?.mood === 'honk',
        out: m.maneuver?.kind === 'pass',
        at: [x, y],
      });
      if (hold && !held && agent.flash !== undefined) {
        held = true;
        world.inspection!.select(
          { id: agent.inspectionId!, revision: 1, time: 0 },
          world.signalClock,
        );
        expect(world.visible(19, 1, center).some(({ flash }) => flash !== undefined)).toBe(false);
      }
      // Let go before it would have been over.
      if (held && ++since === 4)
        world.inspection!.select({ id: null, revision: 2, time: 0 }, world.signalClock);
    }
    return seen;
  };

  it('blinks on the street right as it pulls out, and drives as it does by day', () => {
    const [day, dark] = [pass(60), pass(-30)];
    expect(day.some(({ flash }) => flash !== undefined)).toBe(false);
    expect(day.some(({ honks }) => honks)).toBe(true);
    expect(dark.some(({ honks }) => honks)).toBe(false);
    const from = dark.findIndex(({ flash }) => flash !== undefined);
    // The step that tells of it is the next one.
    expect(from).toBe(dark.findIndex(({ out }) => out) + 1);
    expect(dark[from]!.flash).toBe(0);
    const lit = dark.map(({ flash }) => flashLit(flash));
    expect(lit.filter((on, i) => on && !lit[i - 1])).toHaveLength(FLASH.times);
    expect(dark.map(({ at }) => at)).toEqual(day.map(({ at }) => at));
  });

  it('stops while it is held, and does not go on after', () => {
    const seen = pass(-30, true);
    expect(seen.filter(({ flash }) => flash !== undefined)).toHaveLength(1);
  });
});
