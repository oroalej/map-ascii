// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { Bells } from './bells';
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
    out.push(...bells.step(s, now, TICK));
  return out;
};

it('rings the Angelus once at its time, also when a Mass starts then', () => {
  const bells = new Bells(plan);
  expect(listen(bells, scene(12 * 60))).toHaveLength(9);
  expect(listen(bells, scene(12 * 60 + 1), 40, 40_000)).toHaveLength(0);
});

it('rings before Mass only on its weekdays', () => {
  expect(listen(new Bells(plan), scene(9 * 60))).toHaveLength(8);
  expect(listen(new Bells(plan), scene(9 * 60, { weekday: 1 }))).toHaveLength(3);
});

it('greets softly between services, by day, and not again at once', () => {
  const bells = new Bells(plan);
  const greeting = listen(bells, scene(10 * 60));
  expect(greeting).toHaveLength(3);
  expect(listen(bells, scene(10 * 60), 40, 40_000)).toHaveLength(0);
  expect(greeting[0]!.gain).toBeLessThan(listen(new Bells(plan), scene(12 * 60))[0]!.gain);
  expect(listen(new Bells(plan), scene(23 * 60))).toHaveLength(0);
});

it('follows the view: panned to the church, silent once it is far off', () => {
  const bells = new Bells(plan);
  const [first] = bells.step(scene(12 * 60, { bounds: bounds(0.5, 1.5) }), 0, TICK);
  expect(first!.pan).toBeGreaterThan(0);
  expect(listen(bells, scene(12 * 60 + 5, { bounds: bounds(50, 52) }), 40, 250)).toHaveLength(0);
  expect(listen(new Bells(plan), scene(12 * 60, { zoom: 13 }))).toHaveLength(0);
});

it('gives each church its own bell', () => {
  const [near] = listen(new Bells(plan), scene(12 * 60));
  const [east] = listen(new Bells(plan), scene(12 * 60, { bounds: bounds(1, 2) }));
  expect(near!.rate).not.toBe(east!.rate);
});

it('drops the strokes that fell while the map was unwatched', () => {
  const bells = new Bells(plan);
  bells.step(scene(12 * 60), 0, TICK);
  expect(bells.step(scene(12 * 60), 60_000, TICK)).toEqual([]);
});

it('rings a held time once, and one church at a time', () => {
  const bells = new Bells(plan);
  expect(listen(bells, scene(12 * 60), 20 * 60)).toHaveLength(9);
  const panning = new Bells(plan);
  const east = scene(12 * 60, { bounds: bounds(-0.1, 1.9) });
  const heard = [...listen(panning, scene(12 * 60), 10), ...listen(panning, east, 40, 10_000)];
  expect(heard).toHaveLength(9);
});

it('is out of earshot a kilometer off, however much of the city is in view', () => {
  const wide = (north: number): Partial<Surroundings> => ({
    zoom: 16,
    bounds: [-0.01, north - 0.006, 0.01, north + 0.006],
  });
  expect(listen(new Bells(plan), scene(12 * 60, wide(0.003)))).toHaveLength(9);
  expect(listen(new Bells(plan), scene(12 * 60, wide(0.0058)))).toHaveLength(0);
});
