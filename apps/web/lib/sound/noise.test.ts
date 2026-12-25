import { expect, it } from 'vitest';
import type { SoundingAgent, Surroundings } from '@atlas/renderer';
import { Alarms } from './alarms';
import { Crickets } from './crickets';
import { Dogs, toldOf } from './dogs';
import { scene } from './scene.test-utils';

const M = 1 / 111_200;
const at = (east: number, north = 0) => ({ lng: east * M, lat: north * M });
/** Some 220 m of night, with its middle at 0° 0'. */
const night = (more: Partial<Surroundings> = {}): Surroundings =>
  scene({ zoom: 19, bounds: [-110 * M, -110 * M, 110 * M, 110 * M], ...more });
const agent = (more: Partial<SoundingAgent>): SoundingAgent => ({
  kind: 'person',
  ...at(0),
  ...more,
});
const car = (id: number, east: number) =>
  agent({ kind: 'vehicle', vehicle: 'car', parked: true, inspectionId: id, wails: true, ...at(east) }); // prettier-ignore

it('lets a car wail bar after bar for as long as its alarm goes, the nearest of many', () => {
  const alarms = new Alarms();
  const s = night({ agents: [car(1, 5), car(2, 40), car(3, 60), car(4, 90)] });
  const bars: ReturnType<Alarms['step']>['bars'] = [];
  for (let now = 0; now < 6; now += 0.25) bars.push(...alarms.step(s, now, 0.25, new Map()).bars);
  expect(new Set(bars.map(({ whose }) => whose))).toEqual(new Set([1, 2, 3]));
  const [first, second] = bars.filter(({ whose }) => whose === 1);
  // The same voice each time, over some 1.5 s of it.
  expect(second).toMatchObject({ who: first!.who, rate: first!.rate, name: 'carAlarm' });
  const each = bars.filter(({ whose }) => whose === 1).length;
  expect(each).toBeGreaterThanOrEqual(4);
  expect(each).toBeLessThanOrEqual(5);
  const loud = (id: number) => bars.find(({ whose }) => whose === id)!.level.gain;
  expect(loud(1)).toBeGreaterThan(loud(3));
  // Somebody turned them off.
  expect(alarms.step(night(), 6, 0.25, new Map())).toEqual({ bars: [], ended: [1, 2, 3] });
});

it('leaves a car that has just answered a click to its answer, and one that only blinks alone', () => {
  const alarms = new Alarms();
  const s = night({
    agents: [
      car(1, 5),
      agent({ ...car(2, 5), wails: undefined, lamps: { kind: 'hazard', on: true } } as never),
    ],
  });
  expect(alarms.step(s, 0, 0.25, new Map([[1, 0]])).bars).toEqual([]);
  expect(alarms.step(s, 0.25, 0.25, new Map()).bars.map(({ whose }) => whose)).toEqual([1]);
});

it('hears dogs near and far, later and softer from farther off, and each only once', () => {
  const dogs = new Dogs();
  dogs.step(night(), 0, 250);
  const [near, far] = [
    { id: 1, who: 5, does: 'bark', ...at(8) } as const,
    { id: 2, who: 9, does: 'howl', unseen: true, ...at(160) } as const,
  ];
  const s = night({ dogs: [near, far] });
  const heard = [250, 500, 750, 1000, 1250].flatMap((now) => dogs.step(s, now, 250));
  expect(heard.map(({ name }) => name)).toEqual(['bark', 'howl']);
  expect(heard[0]!.level.gain).toBeGreaterThan(heard[1]!.level.gain);
  // Its bubble is no second bark, but another dog's is one.
  expect(toldOf(s, agent({ kind: 'dog', ...at(9) }))).toBe(true);
  expect(toldOf(s, agent({ kind: 'dog', ...at(30) }))).toBe(false);
  expect(toldOf(s, agent({ ...at(9) }))).toBe(false);
});

it('silences the crickets where somebody walks, and lets them begin again behind them', () => {
  const crickets = new Crickets();
  const run = (from: number, seconds: number, agents: SoundingAgent[]) => {
    let singing = crickets.step(night({ agents }), from);
    for (let now = from + 0.25; now < from + seconds; now += 0.25)
      singing = crickets.step(night({ agents }), now);
    return singing;
  };
  expect(run(0, 2, []).level).toBe(1);
  const walker = agent(at(-14));
  const hushed = run(2, 2, [walker]);
  expect(hushed.level).toBeLessThan(0.85);
  // Those to the right are left.
  expect(hushed.pan).toBeGreaterThan(0.02);
  const { level } = run(4, 2, [agent({ kind: 'vehicle', vehicle: 'jeepney', speed: 6, ...at(0) })]);
  expect(level).toBeLessThan(hushed.level);
  expect(run(6, 15, []).level).toBe(1);
});

it('leaves them be for whoever sits, for a parked car, and from high up', () => {
  const crickets = new Crickets();
  const agents = [
    agent({ resting: true }),
    agent({ kind: 'vehicle', vehicle: 'car', parked: true }),
  ];
  crickets.step(night({ agents }), 0);
  expect(crickets.step(night({ agents }), 1).level).toBe(1);
  crickets.step(night({ agents: [agent({})] }), 2);
  expect(crickets.step(night({ zoom: 15.5, agents: [agent({})] }), 3).level).toBe(1);
});
