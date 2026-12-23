// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { Bells } from './bells';

const TICK = 250;
const plan = {
  towers: [
    { id: 'near', lng: 0, lat: 0 },
    { id: 'east', lng: 1.5, lat: 0 },
  ],
  angelus: ['12:00'],
  worship: [{ weekdays: [0], times: ['12:00', '09:00'] }],
};
const scene = (minutes: number, over: Partial<Surroundings> = {}): Surroundings => ({
  zoom: 18,
  bounds: [-1, -1, 1, 1],
  watched: true,
  minutes,
  weekday: 0,
  month: 6,
  bursts: [],
  scene: [],
  places: [],
  sunAltitude: 60,
  rain: 0,
  wind: 0,
  gust: 0,
  storm: false,
  agents: [],
  cover: {},
  side: {},
  shops: 0,
  ...over,
});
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
  const [first] = bells.step(scene(12 * 60, { bounds: [0.5, -1, 1.5, 1] }), 0, TICK);
  expect(first!.pan).toBeGreaterThan(0);
  expect(listen(bells, scene(12 * 60 + 5, { bounds: [50, -1, 52, 1] }), 40, 250)).toHaveLength(0);
  expect(listen(new Bells(plan), scene(12 * 60, { zoom: 13 }))).toHaveLength(0);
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
  const east = scene(12 * 60, { bounds: [0.5, -1, 2.5, 1] });
  const heard = [...listen(panning, scene(12 * 60), 10), ...listen(panning, east, 40, 10_000)];
  expect(heard).toHaveLength(9);
});
