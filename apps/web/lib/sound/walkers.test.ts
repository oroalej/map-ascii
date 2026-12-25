// @vitest-environment node
import type { SoundingAgent, Surroundings, Underfoot } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { ground, scene } from './scene.test-utils';
import { FEET, SHOES } from './takes';
import { stepOn, Walkers } from './walkers';

const METER = 1 / 111_200;
const look = { figure: 'adult', paint: 0, lateral: 0, back: 0, flap: 1 } as const;
const person = (id: number, meters: number, over: Partial<SoundingAgent> = {}): SoundingAgent => ({
  ...{ kind: 'person', inspectionId: id, people: [look], lng: 0, lat: meters * METER },
  ...over,
});
const on = (cls: Underfoot['cls'], street = false) => ({ underfoot: () => ({ cls, street }) });

/** Everyone's footfalls over `seconds`, a quarter of a second at a time. */
function listen(at: (t: number) => Partial<Surroundings>, seconds = 10) {
  const walkers = new Walkers();
  const feet = [];
  for (let t = 0; t < seconds; t += 0.25)
    for (const foot of walkers.step(scene({ ...on('path', true), ...at(t) }), t, 0.25))
      feet.push({ ...foot, at: t + foot.delay });
  return feet.sort((a, b) => a.at - b.at);
}
const strolling = (speed: number) => (t: number) => ({ agents: [person(1, speed * t - 5)] });

it('steps as often as the walker is drawn to, and never when they stand still', () => {
  const feet = listen(strolling(1.4));
  expect(feet.length).toBeGreaterThan(16);
  expect(feet.length).toBeLessThan(22);
  const gaps = feet.slice(3).map((foot, i) => foot.at - feet[i + 2]!.at);
  for (const gap of gaps) expect(gap).toBeCloseTo(0.5, 1);
  expect(listen(strolling(0.8)).length).toBeLessThan(0.7 * feet.length);
  expect(listen(strolling(0))).toEqual([]);
  // Nobody runs to where they are put next.
  expect(listen((t) => ({ agents: [person(1, t < 5 ? 0 : 20)] }))).toEqual([]);
});

it('keeps everyone in their own shoes, one foot after the other', () => {
  const feet = listen(strolling(1.4));
  const shoes = new Set(feet.map(({ take }) => Math.floor(take / FEET)));
  expect(shoes.size).toBe(1);
  feet.slice(1).forEach(({ take }, i) => expect(take % FEET).toBe((feet[i]!.take + 1) % FEET));
  const worn = (over: object) =>
    Array.from({ length: 40 }, (_, id) => {
      const agent = (t: number) =>
        person(id, 1.4 * t - 5, { people: [{ ...look, ...over }] as SoundingAgent['people'] });
      return Math.floor(listen((t) => ({ agents: [agent(t)] }), 3)[0]!.take / FEET);
    });
  // Slippers or sneakers, never a hard sole.
  expect(new Set(worn({}).map((shoe) => SHOES[shoe]))).toEqual(new Set(['slippers', 'sneakers']));
  for (const kind of ['worker', 'crew'])
    expect(new Set(worn({ kind }))).toEqual(new Set([SHOES.indexOf('sneakers')]));
});

it('changes with the ground on the way', () => {
  const crossing = listen((t) => ({
    ...strolling(1.4)(t),
    underfoot: (_, lat) => ({ cls: lat < 0 ? 'path' : 'grass', street: lat < 0 }),
  }));
  const names = crossing.map(({ name }) => name);
  expect(new Set(names)).toEqual(new Set(['stepConcrete', 'stepGrass']));
  expect(names.lastIndexOf('stepConcrete')).toBeLessThan(names.indexOf('stepGrass'));
  // Off the edge of what is known of the ground there is nothing to hear.
  expect(listen((t) => ({ ...strolling(1.4)(t), underfoot: () => undefined }))).toEqual([]);
});

it('hears the nearest two, the closer the louder, and from their side', () => {
  const agents = (t: number) =>
    Array.from({ length: 9 }, (_, i) => person(i, 1.4 * t, { lng: (6 * i - 8) * METER }));
  const feet = listen((t) => ({ agents: agents(t) }), 4);
  expect(new Set(feet.map(({ level }) => Math.round(level.pan * 50))).size).toBe(2);
  const loudness = (meters: number) => {
    const heard = listen((t) => ({ agents: [person(1, 1.4 * t, { lng: meters * METER })] }), 4);
    return heard.reduce((sum, { level }) => sum + level.gain, 0) / heard.length;
  };
  expect(loudness(0)).toBeGreaterThan(2 * loudness(20));
  expect(listen((t) => ({ ...strolling(1.4)(t), zoom: 16 }))).toEqual([]);
});

it('knows the ground by its class, its surroundings and the rain', () => {
  const step = (cls: Underfoot['cls'], over: Partial<Surroundings> = {}, street = false) =>
    stepOn({ cls, street }, scene(over));
  const town = ground({ building: 0.3 });
  const wet = { wet: 1 };
  expect(step('road_minor')).toBe('stepAsphalt');
  expect(step('path')).toBe('stepGravel');
  expect(step('path', town)).toBe('stepConcrete');
  expect(step('path', {}, true)).toBe('stepConcrete');
  expect(step('paving')).toBe('stepTile');
  expect(step('trees')).toBe('stepLeaves');
  expect(step('trees', wet)).toBe('stepGrass');
  expect(step('water_stream')).toBe('stepWood');
  expect(step(undefined)).toBe('stepEarth');
  expect(step(undefined, {}, true)).toBe('stepConcrete');
  expect(step(undefined, wet)).toBe('stepMud');
  expect(step('farmland', wet)).toBe('stepMud');
  expect(step('road_major', wet)).toBe('stepWet');
});

it('wades where the flood stands over the street, and further up only once it is deeper', () => {
  const flooded = (depth: number) =>
    new Set(
      listen((t) => ({ ...strolling(0.7)(t), wet: 1, flooded: () => depth })).map(
        ({ name }) => name,
      ),
    );
  expect(flooded(0.1)).toEqual(new Set(['stepWet']));
  expect(flooded(0.3)).toEqual(new Set(['stepWade']));
  const step = (cls: Underfoot['cls'], depth: number) =>
    stepOn({ cls, street: true }, scene(), depth);
  expect([step('road_minor', 0.1), step('road_minor', 0.02)]).toEqual(['stepWade', 'stepAsphalt']);
  // Floors and footbridges are over it.
  expect(step('building_market', 0.4)).toBe('stepTile');
  expect(step('water_stream', 0.4)).toBe('stepWood');
});

it('squelches through the mud that the flood has left, for as long as the streets are wet', () => {
  const muddy = (over: Partial<Surroundings>) =>
    new Set(listen((t) => ({ ...strolling(1.4)(t), ...over })).map(({ name }) => name));
  expect(muddy({ wet: 1, muddy: () => true })).toEqual(new Set(['stepMud']));
  expect(muddy({ wet: 1 })).toEqual(new Set(['stepWet']));
  expect(muddy({ wet: 0.1, muddy: () => true })).toEqual(new Set(['stepEarth']));
  // Beside the street there is less of it.
  const street = (cls: Underfoot['cls']) =>
    muddy({ wet: 1, muddy: (_lng, _lat, beside) => !beside, ...on(cls, true) });
  expect(street('road_minor')).toEqual(new Set(['stepMud']));
  expect(street('path')).toEqual(new Set(['stepWet']));
  const step = (cls: Underfoot['cls'], depth = 0) =>
    stepOn({ cls, street: true }, scene({ wet: 1 }), depth, true);
  expect([step('road_minor', 0.2), step('building_market')]).toEqual(['stepWade', 'stepTile']);
});
