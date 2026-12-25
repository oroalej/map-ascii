import { expect, it } from 'vitest';
import { CAR_ALARMS, CarAlarms, type AlarmWorld } from './car-alarms';
import { heardIn, loudAt, type Noise } from './noise';
import type { Parked, TileLife } from './simulate';

const life = {} as TileLife;
const cars = Array.from({ length: 40 }, (_, i) => ({
  car: { rank: i } as unknown as Parked,
  meters: 10 * i,
}));
const bolt = (more: Partial<Noise> = {}): Noise => ({
  ...{ kind: 'thunder', lng: 0, lat: 0, reach: 1500, loud: 1, passed: 0 },
  ...more,
});
/** A street of parked cars, one every 10 m from where it bangs. */
function street() {
  const rings = new Map<object, { from: number; until: number }>();
  const said: object[] = [],
    bothered: object[] = [];
  const world: AlarmWorld = {
    cars: () => cars.map((one) => ({ life, ...one })),
    ring: (car, from, until) => void rings.set(car, { from, until }),
    hush: (car) => void rings.delete(car),
    says: (_, car) => void said.push(car),
    bothers: (_, car) => void bothered.push(car),
  };
  return { world, rings, said, bothered };
}

it('sets off a few parked cars near a bolt, never while its light still flickers', () => {
  const { world, rings } = street();
  const alarms = new CarAlarms();
  alarms.hear(world, bolt(), 100);
  expect(rings.size).toBe(CAR_ALARMS.most);
  for (const { from, until } of rings.values()) {
    expect(from).toBeGreaterThanOrEqual(100 + CAR_ALARMS.after[0]);
    expect(until - from).toBeGreaterThanOrEqual(CAR_ALARMS.lasts[0]);
  }
  // They stop one by one.
  const ends = [...rings.values()].map(({ until }) => until);
  expect(new Set(ends).size).toBe(ends.length);
  // So many are enough: the next bolt adds none while they go.
  alarms.hear(world, bolt(), 101);
  expect(rings.size).toBe(CAR_ALARMS.most);
});

it('is set off by nothing but thunder, and by none far away', () => {
  const { world, rings } = street();
  const alarms = new CarAlarms();
  alarms.hear(world, bolt({ kind: 'horn' }), 0);
  const far = {
    ...world,
    cars: () => cars.map(({ car }) => ({ life, car, meters: CAR_ALARMS.reach })),
  };
  alarms.hear(far, bolt(), 0);
  expect(rings.size).toBe(0);
});

it('says so while it goes, bothers somebody once, and is over after that', () => {
  const { world, said, bothered } = street();
  const alarms = new CarAlarms();
  alarms.hear(world, bolt(), 0);
  for (let clock = 0; clock < 60; clock += 0.1) alarms.step(world, clock);
  expect(bothered).toHaveLength(CAR_ALARMS.most);
  expect(said.length).toBeGreaterThan(CAR_ALARMS.most);
  const count = said.length;
  alarms.step(world, 80);
  expect(said).toHaveLength(count);
});

it('is turned off by a click, once it has begun', () => {
  const { world, rings } = street();
  const alarms = new CarAlarms();
  alarms.hear(world, bolt(), 0);
  const [car, { from }] = [...rings][0]!;
  expect(alarms.hush(world, car, from - 0.1)).toBe(false);
  expect(alarms.hush(world, car, from + 0.1)).toBe(true);
  expect(rings.has(car)).toBe(false);
  expect(alarms.hush(world, car, from + 0.2)).toBe(false);
});

it('gets to those near by first, and is softer farther off', () => {
  const [near, far] = [50, 400];
  expect(heardIn(bolt(), near)).toBeLessThan(heardIn(bolt(), far));
  expect(heardIn(bolt({ passed: 400 }), far)).toBe(0);
  expect(loudAt(bolt(), near)).toBeGreaterThan(loudAt(bolt(), far));
  expect(loudAt(bolt(), 1500)).toBe(0);
});
