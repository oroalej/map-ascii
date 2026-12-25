import type { DialogueChoice } from '@atlas/shared';
import { describe, expect, it, onTestFinished, vi } from 'vitest';
import { tileToLngLat } from '../../raster/tile-space';
import type { MotionLimit } from '../motion';
import type { LngLatBounds } from '../procession';
import type { LifeWeather } from '../simulate';
import { Stroll } from './afoot';
import type { LotLine } from './bubbles';
import { LOT_LABELS, LOT_PEOPLE, LotPeople } from './people';
import { at, drive, mall, outOf, parkIn, perMeter, worldOf } from './on-foot.test-utils';
import type { Lot, LotCar, TileLife } from './types';

const DT = 1 / 20;
const dry: LifeWeather = { rain: 0, sunAltitude: 5 };
type Seen = { x: number; y: number; label?: string | undefined; figure?: string | undefined };

/** A lot with cars in most of its bays, and a way to let time pass. */
function setUp({ near = false, levels = 0.7 } = {}) {
  const { life, lot } = mall(near);
  const cars = lot.bays.filter(({ share }) => share < levels).map((bay) => parkIn(life, bay));
  const world = worldOf(life);
  const people = new LotPeople(world);
  const none: ReadonlySet<Lot> = new Set();
  const state: { bounds?: LngLatBounds } = {};
  const look = (weather = dry): Seen[] =>
    people.show(weather, undefined, 100).map(({ owner, agent }) => {
      const { x, y } = (owner as { walk: { x: number; y: number } }).walk;
      return { x, y, label: agent.fieldLabel, figure: agent.people?.[0]?.figure };
    });
  const pass = (seconds: number, each?: (seen: Seen[]) => boolean | void, weather = dry) => {
    for (let t = 0; t < seconds; t += DT) {
      world.now += DT;
      people.step(DT, 19, state.bounds, 720, none);
      if (each?.(look(weather))) return t;
    }
    return Infinity;
  };
  return { life, lot, cars, world, people, state, look, pass };
}
const metric = (car: LotCar) => ({ ...car, x: car.x / perMeter, y: car.y / perMeter });
const doorOf = ({ door }: Lot) => ({ x: door!.x / perMeter, y: door!.y / perMeter });
const far = (a: { x: number; y: number }, b: { x: number; y: number }) =>
  Math.hypot(a.x - b.x, a.y - b.y);
/** Someone far from the door, on the other side of the aisle. */
const farthest = (life: TileLife, lot: Lot, cars: readonly LotCar[]) =>
  cars.filter(({ hy }) => hy > 0).reduce((a, b) => (far(a, lot.door!) > far(b, lot.door!) ? a : b));

describe('LotPeople', () => {
  it.each([false, true])('get out and walk to the door, past the parked cars', (near) => {
    const { life, lot, cars, people, pass } = setUp({ near });
    const standing = cars.map(metric),
      door = doorOf(lot);
    const car = farthest(life, lot, cars);
    people.getOut(life, lot, car);
    const before = new Map<number, Seen>();
    let first: Seen | undefined,
      last: Seen | undefined,
      most = 0,
      closest = Infinity;
    const time = pass(90, (seen) => {
      first ??= seen[0];
      last = seen[0] ?? last;
      most = Math.max(most, seen.length);
      for (const p of seen) {
        expect(p.label).toBe(LOT_LABELS.in);
        closest = Math.min(closest, ...standing.map((other) => outOf(other, p)));
      }
      // Nobody jumps: whoever is still there has moved a step at most.
      seen.forEach((p, i) => {
        const was = before.get(i);
        if (was && seen.length === before.size) expect(far(p, was)).toBeLessThan(3 * DT);
      });
      before.clear();
      seen.forEach((p, i) => before.set(i, p));
      return !!first && !seen.length;
    });
    expect(closest).toBeGreaterThan(0);
    expect(outOf(metric(car), first!)).toBeLessThan(0.6);
    expect(far(last!, door)).toBeLessThan(0.5);
    expect(time).toBeLessThan(far(first!, door) * 1.6 + 15);
    expect(most).toBeLessThanOrEqual(3);
    expect(people.aboard(car)).toBe(true);
  });

  it('come back out of the door to their car, and it waits for them', () => {
    const { life, lot, cars, people, pass } = setUp();
    const car = farthest(life, lot, cars);
    expect(people.aboard(car)).toBe(true);
    people.fetch(life, lot, car);
    expect(people.aboard(car)).toBe(false);
    let first: Seen | undefined, last: Seen | undefined;
    const time = pass(90, (seen) => {
      first ??= seen[0];
      last = seen[0] ?? last;
      return people.aboard(car);
    });
    expect(first!.label).toBe(LOT_LABELS.out);
    expect(far(first!, doorOf(lot))).toBeLessThan(0.5);
    expect(outOf(metric(car), last!)).toBeLessThan(0.6);
    expect(time).toBeLessThan(90);
  });

  it('lets a car go without them after a while', () => {
    const { life, lot, cars, people, pass } = setUp();
    const car = farthest(life, lot, cars);
    // Somebody stands before the door and won't let anyone out.
    const { x, y } = doorOf(lot);
    drive(life, { x, y: y + 1.5, hx: 1, hy: 0 });
    people.fetch(life, lot, car);
    const time = pass(120, () => people.aboard(car));
    expect(time).toBeGreaterThanOrEqual(LOT_PEOPLE.waits - 1);
    expect(time).toBeLessThan(80);
  });

  it('squeeze by in the end where a car that stands leaves them no way', () => {
    const { life, lot, cars, people, pass } = setUp();
    const car = farthest(life, lot, cars);
    people.getOut(life, lot, car);
    // Two stand across the end of their bay, as if each waited for the other.
    const { x, y } = metric(car);
    for (const aside of [-2.3, 2.3]) drive(life, { x: x + aside, y: y - 3.4, hx: 1, hy: 0 });
    let out = false;
    const time = pass(90, (seen) => {
      out ||= seen.length > 0;
      return out && !seen.length;
    });
    expect(time).toBeLessThan(90);
  });

  it('makes no car wait where nobody can walk, or nobody looks', () => {
    const { life, lot, cars, people, world } = setUp();
    const { door: _door, ...open } = lot;
    people.fetch(life, open, cars[0]!);
    expect(people.aboard(cars[0]!)).toBe(true);
    const none: ReadonlySet<Lot> = new Set();
    people.fetch(life, lot, cars[0]!);
    people.step(DT, 15, undefined, 720, none);
    expect(people.aboard(cars[0]!)).toBe(true);
    // Far from all that is in view.
    people.step(DT, 19, [0, 0, 0.001, 0.001], 720, none);
    people.fetch(life, lot, cars[1]!);
    expect(people.aboard(cars[1]!)).toBe(true);
    expect(people.show(dry, undefined, 100)).toEqual([]);
    expect(world.now).toBe(0);
  });

  it('walk on for as long as they are in view themselves, not only their car', () => {
    const { life, lot, cars, people, pass, look, state } = setUp();
    const door = doorOf(lot);
    const car = cars.reduce((a, b) => (a.x < b.x ? a : b));
    // East of the door: from here the car is too far off, and they are not once they come near.
    const [from, to] = [at(door.x + 22, 90), at(door.x + 50, 130)].map((p) => tileToLngLat(life.tile, p)); // prettier-ignore
    const bounds: LngLatBounds = [from![0], to![1], to![0], from![1]];
    expect(door.x + 22 - car.x / perMeter).toBeGreaterThan(LOT_PEOPLE.about);
    people.getOut(life, lot, car);
    pass(60, (seen) => !!seen.length && seen.every(({ x }) => x > door.x + 22 - LOT_PEOPLE.about));
    expect(look().length).toBeGreaterThan(0);
    state.bounds = bounds;
    let last: Seen | undefined;
    pass(60, (seen) => {
      last = seen[0] ?? last;
      return !seen.length;
    });
    expect(far(last!, door)).toBeLessThan(0.5);
    // Back where only their car could be seen.
    people.fetch(life, lot, car);
    expect(people.aboard(car)).toBe(true);
  });

  it('turn back all the way to their car, also after a detour', () => {
    const { life, lot, cars, people, pass, look } = setUp();
    const car = farthest(life, lot, cars);
    people.getOut(life, lot, car);
    const goes = vi.spyOn(Stroll.prototype, 'goes');
    onTestFinished(() => goes.mockRestore());
    pass(4);
    // Somebody stops right before them, for long.
    const { x, y } = look()[0]!;
    drive(life, { x: x - 2.4, y: y - 1.6, hx: 0, hy: 1 });
    pass(20, () => goes.mock.calls.length > 0);
    expect(goes).toHaveBeenCalled();
    pass(2);
    people.fetch(life, lot, car);
    const last = new Map<object, { x: number; y: number }>();
    pass(60, () => {
      for (const { owner } of people.show(dry, undefined, 100)) {
        const { x, y } = (owner as { walk: Stroll }).walk;
        last.set(owner, { x, y });
      }
      return people.aboard(car);
    });
    expect(last.size).toBeGreaterThan(0);
    for (const p of last.values()) expect(outOf(metric(car), p)).toBeLessThan(0.6);
  });

  it('are gone with their tile, and with the car they go to', () => {
    const { life, lot, cars, people, pass, look, world } = setUp();
    people.fetch(life, lot, cars[0]!);
    people.fetch(life, lot, cars[1]!);
    pass(3);
    expect(people.aboard(cars[0]!)).toBe(false);
    life.parked.splice(life.parked.indexOf(cars[0]!), 1);
    pass(DT);
    expect(people.aboard(cars[0]!)).toBe(true);
    expect(people.aboard(cars[1]!)).toBe(false);
    expect(look().length).toBeGreaterThan(0);
    world.tiles = () => [];
    pass(DT);
    expect(people.aboard(cars[1]!)).toBe(true);
    expect(look()).toEqual([]);
  });

  it('never has more than a few cars’ people on foot', () => {
    const { life, lot, cars, people, pass, look } = setUp();
    for (const car of cars) people.getOut(life, lot, car);
    pass(4);
    const seen = look().length;
    expect(seen).toBeGreaterThan(LOT_PEOPLE.perLot);
    expect(seen).toBeLessThanOrEqual(LOT_PEOPLE.perLot * 3);
    expect(cars.filter((car) => !people.aboard(car))).toEqual([]);
  });

  it('is the same again', () => {
    const run = () => {
      const { life, lot, cars, people, pass } = setUp();
      const path: Seen[][] = [];
      cars.slice(0, 4).forEach((car, i) => people[i % 2 ? 'fetch' : 'getOut'](life, lot, car));
      pass(20, (seen) => void path.push(seen));
      return path;
    };
    expect(run()).toEqual(run());
  });

  it('go under their umbrellas in the rain', () => {
    const { life, lot, cars, people, pass } = setUp();
    for (const car of cars.slice(0, 6)) people.getOut(life, lot, car);
    let under = 0;
    const count = (seen: Seen[]) =>
      void (under = seen.filter(({ figure }) => figure === 'umbrella').length);
    pass(5, count);
    const before = under;
    pass(3, count, { rain: 1, sunAltitude: 5 });
    expect(under).toBeGreaterThan(before + 1);
  });

  describe('and a car on the aisle', () => {
    const limitFor = (gap: number, aside = 0) => {
      const { life, lot, cars, people, pass } = setUp();
      const car = farthest(life, lot, cars);
      people.getOut(life, lot, car);
      let walker: Seen | undefined;
      pass(8, (seen) => {
        walker = seen[0];
        return !!walker && Math.abs(walker.y - 115) < 2;
      });
      // In a straight line west of them.
      const { car: mover } = drive(life, { x: walker!.x - gap - 2.5, y: walker!.y + aside, hx: 1, hy: 0 }); // prettier-ignore
      delete mover.offRoad;
      mover.lane = 0;
      const out: MotionLimit = { target: Infinity, cap: Infinity };
      const { x, y } = life.pose(mover);
      Object.assign(mover, { y: mover.y + (walker!.y + aside) * perMeter - y });
      expect(x / perMeter).toBeCloseTo(walker!.x - gap - 2.5, 0);
      people.limit(life, mover, DT, 3 * perMeter, out);
      return { target: out.target / perMeter, cap: (out.cap * DT) / perMeter };
    };
    it('brakes for whoever is ahead of it, and stops before them', () => {
      const close = limitFor(0.8),
        there = limitFor(6),
        away = limitFor(30);
      expect(close.target).toBeLessThan(0.6);
      expect(close.cap).toBeLessThan(0.8);
      expect(there.target).toBeGreaterThan(close.target);
      expect(there.target).toBeLessThan(8);
      expect(away.target).toBe(Infinity);
      expect(limitFor(6, 3).target).toBe(Infinity);
    });

    it('drives for the people of every lot it passes', () => {
      const { life, lot, cars, people, pass } = setUp();
      people.getOut(life, lot, cars[0]!);
      people.getOut(life, { ...lot }, cars[1]!);
      const pose = { x: 95, y: 113.6, hx: 1, hy: 0 };
      const { to } = drive(life, pose);
      const step = vi.spyOn(Stroll.prototype, 'step');
      onTestFinished(() => step.mockRestore());
      pass(4, () => void to({ ...pose, x: (pose.x += 3 * DT) }));
      const speeds = step.mock.calls.map(([, , { cars }]) => cars[0]!.vx);
      expect(new Set(step.mock.contexts).size).toBeGreaterThan(1);
      expect(Math.min(...speeds)).toBeCloseTo(3);
    });

    it('never drives over anyone: they wait, or step aside', () => {
      const { life, lot, cars, people, pass } = setUp();
      for (const car of cars.filter(({ hy }) => hy > 0).slice(0, 5)) people.getOut(life, lot, car);
      const standing = cars.map(metric);
      // It goes up and down the aisle, and stops for nobody but those right before it.
      const pose = { x: 95, y: 113.6, hx: 1, hy: 0 };
      const { to } = drive(life, pose);
      let met = Infinity,
        walked = 0;
      pass(60, (seen) => {
        walked += seen.length;
        for (const p of seen) {
          met = Math.min(met, outOf(pose, p), ...standing.map((other) => outOf(other, p)));
        }
        const ahead = (p: Seen) => (p.x - pose.x) * pose.hx - 2.2;
        const blocked = seen.some(
          (p) => Math.abs(p.y - pose.y) < 1.2 && ahead(p) > 0 && ahead(p) < 1.5,
        );
        if (!blocked) pose.x += pose.hx * 3 * DT;
        if (pose.x > 165 || pose.x < 95) {
          pose.hx = -pose.hx;
          pose.y = 115 - 1.4 * pose.hx;
        }
        to(pose);
      });
      expect(walked).toBeGreaterThan(200);
      expect(met).toBeGreaterThan(0);
    });
  });

  it('tell on the way what they think, aloud only to those who are with them', () => {
    const { life, lot } = mall();
    const cars = lot.bays.filter(({ share }) => share < 0.7).map((bay) => parkIn(life, bay));
    const line = (profile: LotLine): DialogueChoice => ({
      ...{ id: profile, kind: 'talk', turns: 1, profile, delivery: 'utterance' },
    });
    const world = worldOf(life, (['parking-in', 'parking-out', 'parking-bags'] as const).map(line));
    const people = new LotPeople(world);
    const told = { in: new Set<string>(), out: new Set<string>() };
    const none: ReadonlySet<Lot> = new Set();
    for (const goes of ['in', 'out'] as const)
      for (const car of cars.slice(0, 24)) {
        if (goes === 'in') people.getOut(life, lot, car);
        else people.fetch(life, lot, car);
        for (let t = 0; t < 90 && (t < 1 || people.show(dry, undefined, 9).length); t += DT) {
          world.now += DT;
          people.step(DT, 19, undefined, 720, none);
          const shown = people.show(dry, undefined, 9).map(({ agent }) => agent);
          for (const { speech, emoji } of shown) {
            if (speech) expect(shown.length).toBeGreaterThan(1);
            if (speech) told[goes].add(speech.exchangeId);
            if (emoji) told[goes].add(emoji.mood);
          }
        }
      }
    expect([...told.in]).toEqual(expect.arrayContaining(['parking-in', 'happy']));
    expect([...told.out]).toEqual(expect.arrayContaining(['parking-out', 'parking-bags', 'tired']));
    expect(told.in).not.toContain('parking-out');
  });

  it('answer whoever clicks them, for as long as they are there', () => {
    const { life, lot, cars, people, pass } = setUp();
    people.getOut(life, lot, cars[0]!);
    pass(2);
    const seen = () => people.show(dry, undefined, 100)[0]!;
    const { owner } = seen();
    expect(people.wave(owner)).toBeDefined();
    expect(seen().agent.emoji).toMatchObject({ subject: 'person', poke: true });
    people.clear();
    expect(people.wave(owner)).toBeUndefined();
    expect(people.wave({})).toBeUndefined();
  });
});
