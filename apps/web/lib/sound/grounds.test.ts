// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { airOf } from './air';
import { loopLevels } from './mix';
import { groundCalls, groundLoops, homely, schoolDay, type LocalGrounds } from './grounds';

const scene = (over: Partial<Surroundings> = {}): Surroundings => ({
  zoom: 19,
  bounds: [-1, -1, 1, 1],
  watched: true,
  minutes: 12 * 60,
  weekday: 1,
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
const loop = (name: string, s: Surroundings, local: LocalGrounds = {}, seconds = 0) => {
  const [, level, pan] = groundLoops(s, local, airOf(s), seconds).find(([n]) => n === name)!;
  return { level, pan };
};
const rate = (name: string, s: Surroundings, local: LocalGrounds = {}) =>
  Math.max(
    ...groundCalls(s, local, airOf(s))
      .filter((c) => c.name === name)
      .map((c) => c.perMinute),
  );
const site = { id: 'a', lng: 0.5, lat: 0 };

it('hears homes among houses, less among shops', () => {
  const houses = scene({ cover: { building: 0.3 } });
  expect(homely(houses)).toBeGreaterThan(
    2 * homely({ ...houses, cover: { building: 0.3, building_market: 0.2 } }),
  );
  expect(homely({ ...houses, shops: 20 })).toBeLessThan(0.6 * homely(houses));
  expect(homely({ ...houses, shops: 60 })).toBe(0);
  expect(homely(scene())).toBe(0);
  expect(loopLevels({ ...houses, minutes: 3 * 60 }).has('homes')).toBe(false);
  expect(loop('homes', houses).level).toBeGreaterThan(0.5);
  expect(loop('homes', { ...houses, zoom: 14 }).level).toBe(0);
});

it('sweeps at dawn, cooks at mealtimes, and has children out after school and not in the rain', () => {
  const cover = { building: 0.3 } as const;
  const at = (hour: number, over: Partial<Surroundings> = {}) =>
    scene({ cover, minutes: hour * 60, ...over });
  expect(rate('broom', at(6, { sunAltitude: 2 }))).toBeGreaterThan(1);
  expect(rate('broom', at(13))).toBe(0);
  expect(rate('pots', at(18.5))).toBeGreaterThan(2 * rate('pots', at(15)));
  expect(rate('kids', at(17))).toBeGreaterThan(1);
  expect(rate('kids', at(17, { rain: 1 }))).toBe(0);
  expect(rate('kids', at(10))).toBe(0);
  expect(rate('kids', at(15.9))).toBe(0);
  expect(rate('kids', at(10, { weekday: 6 }))).toBeGreaterThan(1);
});

it('fills a school’s yard at its breaks and its rooms in between, on school days', () => {
  const school = { weekdays: [1], in: '07:30', out: '16:30' };
  const at = (hour: number, weekday = 1) => schoolDay({ minutes: hour * 60, weekday }, school);
  expect(at(7.25)).toEqual({ yard: 1, lesson: 0 });
  expect(at(9)).toEqual({ yard: 0.12, lesson: 1 });
  expect(at(12)).toEqual({ yard: 1, lesson: 0 });
  expect(at(16.75).yard).toBe(1);
  expect(at(21)).toEqual({ yard: 0, lesson: 0 });
  expect(at(9, 0)).toEqual({ yard: 0, lesson: 0 });
  const campus = scene({
    minutes: 9 * 60,
    cover: { building_school: 0.2 },
    side: { building_school: 0.4 },
  });
  expect(loop('lesson', campus).level).toBeGreaterThan(0.5);
  expect(loop('lesson', campus).pan).toBeCloseTo(0.4);
});

it('sings hymns in turns at a listed church, only during a service', () => {
  const local = { churches: [site], schedules: { worship: [{ weekdays: [0], times: ['09:00'] }] } };
  const sunday = scene({ weekday: 0, minutes: 9 * 60 + 10 });
  expect(loop('hymn', sunday, local).level).toBeGreaterThan(0.5);
  expect(loop('hymn', sunday, local).pan).toBe(0.5);
  expect(loop('hymn', sunday, local, 60).level).toBe(0);
  expect(loop('hymn', { ...sunday, weekday: 1 }, local).level).toBe(0);
  expect(loop('hymn', { ...sunday, minutes: 11 * 60 }, local).level).toBe(0);
  expect(loop('hymn', sunday, { ...local, churches: [{ ...site, lng: 3 }] }).level).toBe(0);
});

it('bustles at the market in its hours, and at malls in the shops’', () => {
  const local = { markets: { sites: [site], hours: { from: 5, to: 19 } } };
  const at = (hour: number) => scene({ minutes: hour * 60, cover: { building_market: 0.2 } });
  expect(loop('market', at(6), local).level).toBeGreaterThan(0.5);
  expect(loop('market', at(20), local).level).toBe(0);
  expect(rate('vendorCall', at(6), local)).toBeGreaterThan(2);
  expect(rate('vendorCall', { ...at(6), rain: 1 }, local)).toBeLessThan(
    0.5 * rate('vendorCall', at(6), local),
  );
  expect(rate('vendorCall', at(6))).toBe(0);
  expect(loop('mall', at(12)).level).toBeGreaterThan(loop('mall', at(12), local).level);
  expect(loop('mall', at(23)).level).toBe(0);
});

it('has videoke only in the pack’s hours, song by song', () => {
  const videoke = { hours: { from: 16, to: 21 } };
  const at = (hour: number) => scene({ minutes: hour * 60, cover: { building: 0.3 } });
  expect(loop('videoke', at(19), { videoke }).level).toBeGreaterThan(0.5);
  expect(loop('videoke', at(19), { videoke }, 100).level).toBe(0);
  expect(loop('videoke', at(22), { videoke }).level).toBe(0);
  expect(loop('videoke', at(19)).level).toBe(0);
  const service = {
    videoke,
    churches: [site],
    schedules: { worship: [{ weekdays: [1], times: ['18:00'] }] },
  };
  expect(loop('videoke', at(18.5), service).level).toBe(0);
  expect(loop('videoke', at(20), service).level).toBeGreaterThan(0.5);
});
