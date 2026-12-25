// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { Bells, numberOf } from './bells';
import { HALF, scene as anyScene } from './scene.test-utils';

const TICK = 250;
const plan = {
  towers: [
    { id: 'near', lng: 0, lat: 0 },
    { id: 'east', lng: 1.5 * HALF, lat: 0 },
  ],
  angelus: ['12:00'],
  worship: [{ weekdays: [0], times: ['12:00', '09:00'] }],
};
const scene = (minutes: number, over: Partial<Surroundings> = {}) =>
  anyScene({ zoom: 18, weekday: 0, minutes, ...over });
const bounds = (west: number, east: number): Surroundings['bounds'] => [
  west * HALF,
  -HALF,
  east * HALF,
  HALF,
];
/** Every stroke over `seconds` from `from`, with the clock held. */
const listen = (bells: Bells, s: Surroundings, seconds = 40, from = 0) => {
  const out = [];
  for (let now = from; now < from + seconds * 1000; now += TICK)
    out.push(...bells.step(s, now, TICK).map((ring) => ({ ...ring, at: now / 1000 + ring.delay })));
  return out;
};
const [NEAR, EAST] = [numberOf('near'), numberOf('east')];
const of = (who: number, rings: ReturnType<typeof listen>) => rings.filter((r) => r.who === who);

it('rings the Angelus once at its time in every church, also when a Mass starts then', () => {
  const bells = new Bells(plan);
  const rings = listen(bells, scene(12 * 60));
  expect([NEAR, EAST].map((who) => of(who, rings).length)).toEqual([9, 9]);
  expect(listen(bells, scene(12 * 60 + 1), 40, 40_000)).toHaveLength(0);
});

it('hears the farther church later, softer and duller, from its side, on the screen or not', () => {
  const rings = (east: number) => {
    const towers = [plan.towers[0]!, { id: 'east', lng: east * HALF, lat: 0 }];
    const all = listen(new Bells({ ...plan, towers }), scene(12 * 60));
    return [of(NEAR, all)[0]!, of(EAST, all)[0]!] as const;
  };
  const [near, far] = rings(9);
  // A kilometer takes about three seconds.
  expect(far.at - near.at).toBeCloseTo(1000 / 343, 1);
  expect(far.gain).toBeLessThan(0.3 * near.gain);
  expect(far.gain).toBeGreaterThan(0.02);
  expect(far.near).toBeLessThan(near.near!);
  expect(far.pan).toBeCloseTo(0.7);
  const [, farther] = rings(16);
  expect(farther.at).toBeGreaterThan(far.at);
  expect(farther.gain).toBeLessThan(far.gain);
});

it('swallows the far bells in fog, and hardly the one right here', () => {
  const towers = [plan.towers[0]!, { id: 'east', lng: 9 * HALF, lat: 0 }];
  const first = (fog: number, who: number) =>
    of(who, listen(new Bells({ ...plan, towers }), scene(12 * 60, { fog })))[0]!.gain;
  expect(first(1, NEAR)).toBeCloseTo(first(0, NEAR));
  expect(first(1, EAST)).toBeLessThan(0.5 * first(0, EAST));
});

it('rings before Mass only on its weekdays', () => {
  expect(of(NEAR, listen(new Bells(plan), scene(9 * 60)))).toHaveLength(8);
  expect(listen(new Bells(plan), scene(9 * 60, { weekday: 1 }))).toHaveLength(3);
});

it('greets softly between services, by day, and not again at once', () => {
  const bells = new Bells(plan);
  const greeting = listen(bells, scene(10 * 60));
  expect(greeting).toHaveLength(3);
  expect(new Set(greeting.map(({ who }) => who))).toEqual(new Set([NEAR]));
  expect(listen(bells, scene(10 * 60), 40, 40_000)).toHaveLength(0);
  expect(greeting[0]!.gain).toBeLessThan(listen(new Bells(plan), scene(12 * 60))[0]!.gain);
  expect(listen(new Bells(plan), scene(23 * 60))).toHaveLength(0);
});

it('follows the view: panned to the church, silent once it is far off', () => {
  const bells = new Bells(plan);
  const rings = listen(bells, scene(12 * 60, { bounds: bounds(0.2, 2.2) }), 1);
  expect(rings.find(({ who }) => who === NEAR)!.pan).toBeLessThan(0);
  expect(rings.find(({ who }) => who === EAST)!.pan).toBeGreaterThan(0);
  expect(listen(bells, scene(12 * 60 + 5, { bounds: bounds(50, 52) }), 40, 250)).toHaveLength(0);
  expect(listen(new Bells(plan), scene(12 * 60, { zoom: 13 }))).toHaveLength(0);
});

it('gives each church its own bell', () => {
  const all = listen(new Bells(plan), scene(12 * 60));
  expect(of(NEAR, all)[0]!.rate).not.toBe(of(EAST, all)[0]!.rate);
});

it('drops the strokes that fell while the map was unwatched', () => {
  const bells = new Bells(plan);
  bells.step(scene(12 * 60), 0, TICK);
  expect(bells.step(scene(12 * 60), 60_000, TICK)).toEqual([]);
});

it('rings a held time once, and no more than four churches at a time', () => {
  const bells = new Bells(plan);
  expect(of(NEAR, listen(bells, scene(12 * 60), 20 * 60))).toHaveLength(9);
  const towers = Array.from({ length: 7 }, (_, i) => ({ id: `t${i}`, lng: i * HALF, lat: 0 }));
  const rings = listen(new Bells({ ...plan, towers }), scene(12 * 60));
  expect(new Set(rings.map(({ who }) => who)).size).toBe(4);
});
