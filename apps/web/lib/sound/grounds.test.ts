// @vitest-environment node
import type { Surroundings } from '@atlas/renderer';
import { expect, it } from 'vitest';
import { airOf } from './air';
import { loopLevels } from './mix';
import { ground, HALF, scene } from './scene.test-utils';
import { groundCalls, groundLoops, homely, schoolDay, type LocalGrounds } from './grounds';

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
const site = { id: 'a', lng: 0.2 * HALF, lat: 0 };

it('hears homes among houses, less among shops', () => {
  const houses = scene({ ...ground({ building: 0.3 }) });
  expect(homely(houses)).toBeGreaterThan(
    2 * homely({ ...houses, ...ground({ building: 0.3, building_market: 0.2 }) }),
  );
  expect(homely({ ...houses, shops: 20 })).toBeLessThan(0.6 * homely(houses));
  expect(homely({ ...houses, shops: 60 })).toBe(0);
  expect(homely(scene())).toBe(0);
  expect(loopLevels({ ...houses, minutes: 3 * 60 }).has('homes')).toBe(false);
  expect(loop('homes', houses).level).toBeGreaterThan(0.5);
  expect(loop('homes', { ...houses, zoom: 14 }).level).toBe(0);
});

it('sweeps at dawn, cooks at mealtimes, and has children out after school and not in the rain', () => {
  const cover = ground({ building: 0.3 });
  const at = (hour: number, over: Partial<Surroundings> = {}) =>
    scene({ ...cover, minutes: hour * 60, ...over });
  expect(rate('broom', at(6, { sunAltitude: 2 }))).toBeGreaterThan(1);
  expect(rate('broom', at(13))).toBe(0);
  expect(rate('pots', at(18.5))).toBeGreaterThan(2 * rate('pots', at(15)));
  expect(rate('kids', at(17))).toBeGreaterThan(1);
  expect(rate('kids', at(17, { rain: 1 }))).toBe(0);
  expect(rate('kids', at(10))).toBe(0);
  expect(rate('kids', at(15.9))).toBe(0);
  expect(rate('kids', at(10, { weekday: 6 }))).toBeGreaterThan(1);
});

it('washes, builds and laughs at home in their hours, and drips once the rain is over', () => {
  const at = (hour: number, over: Partial<Surroundings> = {}) =>
    scene({ ...ground({ building: 0.3 }), minutes: hour * 60, ...over });
  expect(rate('pour', at(8))).toBeGreaterThan(2 * rate('pour', at(15)));
  expect(rate('saw', at(10))).toBeGreaterThan(0.1);
  expect(rate('saw', at(10, { weekday: 0 }))).toBe(0);
  expect(rate('saw', at(21))).toBe(0);
  expect(rate('laugh', at(20))).toBeGreaterThan(rate('laugh', at(10)));
  expect(rate('laugh', at(3))).toBeLessThan(0.05);
  expect(rate('drip', at(10))).toBe(0);
  expect(rate('drip', at(10, { wet: 1 }))).toBeGreaterThan(3);
  expect(rate('drip', at(10, { wet: 1, rain: 1 }))).toBe(0);
  for (const name of ['pour', 'saw', 'laugh', 'baby', 'drip'])
    expect(rate(name, scene({ minutes: 600, wet: 1 }))).toBe(0);
});

it('drips from the trees after the rain, and far more in a gust', () => {
  const park = (over: Partial<Surroundings> = {}) =>
    scene({ ...ground({ trees: 0.3 }), minutes: 600, wet: 1, ...over });
  const calm = rate('drip', park());
  expect(calm).toBeGreaterThan(10);
  expect(rate('drip', park({ gust: 1, wind: 0.6 }))).toBeGreaterThan(2 * calm);
  expect(rate('drip', park({ wet: 0.3 }))).toBeLessThan(0.5 * calm);
  expect(rate('drip', park({ rain: 1 }))).toBe(0);
  expect(rate('drip', park({ wet: 0 }))).toBe(0);
});

it('coughs in a church only during a service', () => {
  const local = { churches: [site], schedules: { worship: [{ weekdays: [0], times: ['09:00'] }] } };
  expect(rate('cough', scene({ weekday: 0, minutes: 9 * 60 + 20 }), local)).toBeGreaterThan(0);
  expect(rate('cough', scene({ weekday: 0, minutes: 12 * 60 }), local)).toBe(0);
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
    ...ground({ building_school: 0.2 }, 0.4),
  });
  expect(loop('lesson', campus).level).toBeGreaterThan(0.5);
  expect(loop('lesson', campus).pan).toBeCloseTo(0.4);
});

it('has a school’s yard go still while its flag goes up', () => {
  const yard = (of?: string) => {
    const festive = (of ? [{ of, lng: 0, lat: 0 }] : []) as unknown as Surroundings['festive'];
    const campus = scene({ minutes: 7.1 * 60, ...ground({ building_school: 0.2 }), festive });
    return loopLevels(campus, {
      schedules: { school: { weekdays: [1], in: '07:30', out: '16:30' } },
    });
  };
  const usual = yard().get('schoolyard')!.gain;
  for (const of of ['assembly-flag', 'assembly-pledge'])
    expect(yard(of).get('schoolyard')?.gain ?? 0).toBeLessThan(0.3 * usual);
  expect(yard('assembly-bell').get('schoolyard')!.gain).toBeCloseTo(usual);
  expect(yard('assembly-flag').has('paradeFlags')).toBe(true);
});

it('sings at a listed church, only during a service', () => {
  const local = { churches: [site], schedules: { worship: [{ weekdays: [0], times: ['09:00'] }] } };
  const sunday = scene({ weekday: 0, minutes: 9 * 60 + 1 });
  const hymn = (...args: Parameters<typeof groundLoops>) =>
    groundLoops(...args).find(([name]) => name === 'hymn');
  const [, level, pan] = hymn(sunday, local, airOf(sunday), 0)!;
  expect(level).toBeGreaterThan(0.5);
  expect(pan).toBeCloseTo(0.2);
  for (const [over, more] of [
    [{ weekday: 1 }, {}],
    [{ minutes: 11 * 60 }, {}],
    [{ replay: true }, {}],
    [{}, { churches: [{ ...site, lng: 0.002 }] }],
  ] as const)
    expect(hymn({ ...sunday, ...over }, { ...local, ...more }, airOf(sunday), 0)).toBeUndefined();
});

it('bustles at the market in its hours, and at malls in the shops’', () => {
  const local = { markets: { sites: [site], hours: { from: 5, to: 19 } } };
  const at = (hour: number) => scene({ minutes: hour * 60, ...ground({ building_market: 0.2 }) });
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

it('bustles less at the market as its streets empty', () => {
  const hours = { from: 5, to: 19 },
    shoppers = { per_100m: 50, hours: [[5, 0.5], [8, 1], [14, 0.2]] as [number, number][] }; // prettier-ignore
  const local = { markets: { sites: [site], hours, crowds: [{ hours, shoppers }] } };
  const at = (hour: number) => scene({ minutes: hour * 60, ...ground({ building_market: 0.2 }) });
  expect(loop('market', at(14), local).level).toBeLessThan(
    0.75 * loop('market', at(8), local).level,
  );
  expect(rate('vendorCall', at(14), local)).toBeLessThan(0.6 * rate('vendorCall', at(8), local));
  expect(loop('market', at(14), local).level).toBeGreaterThan(0.2);
});

it('has videoke only in the pack’s hours, song by song', () => {
  const videoke = { hours: { from: 16, to: 21 } };
  const at = (hour: number) => scene({ minutes: hour * 60, ...ground({ building: 0.3 }) });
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

it('hears the song of the nearest bar through its wall, where people sit outside', () => {
  const bar = { kind: 'karaoke', lng: site.lng, lat: site.lat } as const;
  const at = (houses: number, places: Surroundings['places'] = [bar]) =>
    scene({ minutes: 20 * 60, places, ...ground({ building: houses }) });
  const videoke = { hours: { from: 16, to: 21 } };
  const near = loop('videoke', at(0));
  expect(near.level).toBeGreaterThan(0.2);
  expect(loop('videoke', at(0, [])).level).toBe(0);
  // Among houses that sing too, only the louder of the two is heard.
  const both = loop('videoke', at(0.3), { videoke }).level;
  expect(both).toBeCloseTo(Math.max(near.level, loop('videoke', at(0.3, []), { videoke }).level));
});

it('has no radio, videoke, mall, pots or chimes in a brownout, while the market goes on', () => {
  const local = {
    videoke: { hours: { from: 16, to: 21 } },
    markets: { sites: [site], hours: { from: 5, to: 21 } },
  };
  const evening = scene({ minutes: 19 * 60, ...ground({ building: 0.3, building_market: 0.05 }) });
  const levels = (s: Surroundings) =>
    ['homes', 'videoke', 'mall', 'market'].map((name) => loop(name, s, local).level > 0);
  expect(levels(evening)).toEqual([true, true, true, true]);
  const out = { ...evening, dark: true };
  expect(levels(out)).toEqual([false, false, false, true]);
  const calls = (s: Surroundings) =>
    ['pots', 'chime', 'vendorCall'].map((name) => rate(name, s, local) > 0);
  expect(calls(evening)).toEqual([true, true, true]);
  expect(calls(out)).toEqual([false, false, true]);
  const station = scene(ground({ building_station: 0.1 }));
  expect(rate('chime', station)).toBeGreaterThan(0);
  expect(rate('chime', { ...station, dark: true })).toBe(0);
});
