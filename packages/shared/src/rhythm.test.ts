import { describe, expect, it } from 'vitest';
import {
  curveAt,
  DEFAULT_RHYTHM,
  districtFactor,
  hasDistricts,
  placeShare,
  rhythmFor,
  runtimeCityLife,
  shopHours,
  shopOpen,
  WINDOW_GROUPS,
  windowShares,
} from './rhythm';
import { CityLife } from './schemas';

describe('curveAt', () => {
  const curve = [
    [6, 0.2],
    [12, 1],
    [18, 0.4],
  ] as const;

  it('reads straight between points', () => {
    expect(curveAt(curve, 6 * 60)).toBeCloseTo(0.2);
    expect(curveAt(curve, 9 * 60)).toBeCloseTo(0.6);
    expect(curveAt(curve, 15 * 60)).toBeCloseTo(0.7);
  });

  it('wraps across midnight', () => {
    // 18:00 → 06:00 is 12 hours from 0.4 to 0.2: midnight is halfway.
    expect(curveAt(curve, 0)).toBeCloseTo(0.3);
    expect(curveAt(curve, 24 * 60)).toBeCloseTo(0.3);
    expect(curveAt(curve, 3 * 60)).toBeCloseTo(0.25);
    expect(curveAt(curve, 21 * 60)).toBeCloseTo(0.35);
  });

  it('is flat for one point', () => {
    expect(curveAt([[8, 0.5]], 100)).toBe(0.5);
  });
});

describe('the default rhythm', () => {
  it('is busier in the rush hours than at midday or in the small hours', () => {
    for (const kind of ['vehicle', 'person'] as const) {
      const at = (hour: number) => curveAt(DEFAULT_RHYTHM[kind], hour * 60);
      expect(at(8)).toBeGreaterThan(at(14));
      expect(at(17.5)).toBeGreaterThan(at(14));
      expect(at(3)).toBeLessThan(at(14));
    }
  });

  it('is replaced per kind by the city’s', () => {
    const life = { rhythm: { boat: [[0, 1]] as const }, source: 'test' };
    expect(rhythmFor(life, 'boat')).toEqual([[0, 1]]);
    expect(rhythmFor(life, 'vehicle')).toBe(DEFAULT_RHYTHM.vehicle);
  });
});

describe('CityLife', () => {
  it('checks the curves', () => {
    const ok = {
      rhythm: {
        vehicle: [
          [0, 0.2],
          [8, 1],
        ],
      },
      source: 'x',
    };
    expect(CityLife.safeParse(ok).success).toBe(true);
    const descending = {
      rhythm: {
        vehicle: [
          [8, 1],
          [0, 0.2],
        ],
      },
      source: 'x',
    };
    expect(CityLife.safeParse(descending).success).toBe(false);
    const tooMuch = { rhythm: { vehicle: [[8, 1.5]] }, source: 'x' };
    expect(CityLife.safeParse(tooMuch).success).toBe(false);
    expect(CityLife.safeParse({ rhythm: { bird: [[8, 1]] }, source: 'x' }).success).toBe(false);
  });

  it('has people wave at trains in the hours of one day, without the source at runtime', () => {
    const waving = { hours: { from: 6, to: 18 }, source: 'Practice' };
    const parse = (waving: unknown) => CityLife.safeParse({ waving, source: 'x' });
    expect(runtimeCityLife(parse(waving).data!).waving).toEqual({ hours: waving.hours });
    expect(runtimeCityLife(CityLife.parse({ source: 'x' }))).not.toHaveProperty('waving');
    for (const bad of [
      { hours: waving.hours },
      { source: 'x' },
      { ...waving, hours: { from: 18, to: 6 } },
      { ...waving, people: 7 },
    ])
      expect(parse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('checks the sounds and drops their sources at runtime', () => {
    const bells = { places: ['osm:way/1', 'osm:relation/2'], angelus: ['06:00'], source: 'Bells' };
    const roosters = { hours: { from: 22, to: 7 }, source: 'Roosters' };
    const geckos = { hours: { from: 18, to: 5 }, source: 'Geckos' };
    const cicadas = { hours: { from: 6, to: 18 }, months: [3, 4], source: 'Cicadas' };
    const market = { places: ['osm:way/3'], hours: { from: 5, to: 19 }, source: 'Market' };
    const videoke = { hours: { from: 16, to: 21 }, source: 'Videoke' };
    const parse = (sounds: unknown) => CityLife.safeParse({ sounds, source: 'x' });

    expect(runtimeCityLife(parse({ bells, roosters }).data!).sounds).toEqual({
      bells: { places: bells.places, angelus: bells.angelus },
      roosters: { hours: roosters.hours },
    });
    expect(runtimeCityLife(parse({ roosters }).data!).sounds).toEqual({
      roosters: { hours: roosters.hours },
    });
    expect(runtimeCityLife(parse({ geckos, cicadas }).data!).sounds).toEqual({
      geckos: { hours: geckos.hours },
      cicadas: { hours: cicadas.hours, months: cicadas.months },
    });
    expect(runtimeCityLife(parse({ market, videoke }).data!).sounds).toEqual({
      market: { places: market.places, hours: market.hours },
      videoke: { hours: videoke.hours },
    });
    const allYear = { hours: cicadas.hours, source: cicadas.source };
    expect(runtimeCityLife(parse({ cicadas: allYear }).data!).sounds).toEqual({
      cicadas: { hours: cicadas.hours },
    });
    for (const bad of [
      { bells: { ...bells, places: ['osm:way/1', 'osm:way/1'] } },
      { bells: { ...bells, places: [] } },
      { bells: { ...bells, places: ['osm:node/1'] } },
      { bells: { ...bells, angelus: ['6:00'] } },
      { bells: { places: bells.places } },
      { roosters: { ...roosters, hours: { from: 5, to: 5 } } },
      { geckos: { hours: geckos.hours } },
      { geckos: { ...geckos, months: [3] } },
      { cicadas: { ...cicadas, months: [] } },
      { cicadas: { ...cicadas, months: [3, 3] } },
      { cicadas: { ...cicadas, months: [0] } },
      { cicadas: { ...cicadas, months: [13] } },
      { cicadas: { ...cicadas, months: [3.5] } },
      { market: { ...market, places: [] } },
      { market: { places: market.places, source: 'x' } },
      { videoke: { hours: videoke.hours } },
      { crickets: roosters },
    ])
      expect(parse(bad).success, JSON.stringify(bad)).toBe(false);
  });
});

describe('placeShare', () => {
  const monday = (hour: number) => ({ minutes: hour * 60, weekday: 1 });
  const sunday = (hour: number) => ({ minutes: hour * 60, weekday: 0 });

  it('fills school gates before classes and after, on school days only', () => {
    expect(placeShare('school', monday(6.75), undefined)).toBe(1);
    expect(placeShare('school', monday(16.5), undefined)).toBe(1);
    expect(placeShare('school', monday(10.5), undefined)).toBeLessThan(0.2);
    expect(placeShare('school', monday(3), undefined)).toBeLessThan(0.05);
    expect(placeShare('school', sunday(6.75), undefined)).toBeLessThan(0.05);
    // By the school calendar, where there is one.
    expect(placeShare('school', { ...monday(6.75), classes: false }, undefined)).toBeLessThan(0.05);
    expect(placeShare('school', { ...sunday(6.75), classes: true }, undefined)).toBe(1);
  });

  it('follows the city’s school hours', () => {
    const life = {
      schedules: { school: { weekdays: [1, 2, 3, 4, 5, 6], in: '08:00', out: '17:00' } },
      source: 'test',
    };
    expect(placeShare('school', monday(7.5), life)).toBe(1);
    expect(placeShare('school', monday(6.25), life)).toBeLessThan(0.2);
    expect(placeShare('school', { minutes: 450, weekday: 6 }, life)).toBe(1);
  });

  it('crowds places of worship only around the city’s services', () => {
    const at = (hour: number, weekday = 0, life?: Parameters<typeof placeShare>[2]) =>
      placeShare('worship', { minutes: hour * 60, weekday }, life);
    // No services given: a few visitors all day.
    expect(at(9)).toBeLessThan(0.2);
    const life = { schedules: { worship: [{ weekdays: [0], times: ['09:00'] }] }, source: 't' };
    expect(at(8.75, 0, life)).toBe(1);
    expect(at(9.9, 0, life)).toBe(1);
    expect(at(11, 0, life)).toBeLessThan(0.2);
    expect(at(9, 1, life)).toBeLessThan(0.2);
  });

  it('works the fields in two shifts', () => {
    expect(placeShare('farm', monday(7), undefined)).toBeGreaterThan(0.8);
    expect(placeShare('farm', monday(13), undefined)).toBeLessThan(0.2);
    expect(placeShare('farm', monday(22), undefined)).toBe(0);
  });
});

describe('shopHours', () => {
  const hours = Array.from({ length: 5000 }, (_, seed) => shopHours(seed));
  const openAt = (hour: number) =>
    hours.filter((h) => shopOpen(h, hour * 60)).length / hours.length;

  it('keeps each shop’s own hours, fixed by its seed', () => {
    expect(shopHours(42)).toEqual(shopHours(42));
    expect(new Set(hours.map((h) => h.close)).size).toBeGreaterThan(100);
  });

  it('has nearly every shop open at midday, and about nine in ten closed by 21:00', () => {
    expect(openAt(12)).toBeGreaterThan(0.95);
    expect(1 - openAt(21)).toBeGreaterThan(0.85);
    expect(1 - openAt(21)).toBeLessThan(0.95);
    // A few stay open late, and fewer all night.
    expect(openAt(22)).toBeGreaterThan(0.02);
    expect(openAt(3)).toBeLessThan(0.05);
  });

  it('shifts with the city’s own typical hours', () => {
    const late = { source: 'test', schedules: { shops: { open: '10:00', close: '22:00' } } };
    const share = (hour: number) =>
      Array.from({ length: 2000 }, (_, seed) => shopHours(seed, late)).filter((h) =>
        shopOpen(h, hour * 60),
      ).length / 2000;
    expect(share(21)).toBeGreaterThan(0.5);
  });

  it('opens a bakery before dawn only when the city gives its hours', () => {
    const shops = { open: '08:00', close: '20:00' };
    const bakery = { open: '04:00', close: '18:00' };
    const seeds = Array.from({ length: 2000 }, (_, seed) => seed);
    const openAt = (hour: number, hours: ReturnType<typeof shopHours>[]) =>
      hours.filter((h) => shopOpen(h, hour * 60)).length / hours.length;
    const life = { source: 'test', schedules: { shops, bakery } };
    const bakeries = seeds.map((seed) => shopHours(seed, life, true));
    expect(openAt(5.5, bakeries)).toBeGreaterThan(0.9);
    expect(openAt(19.5, bakeries)).toBeLessThan(0.15);
    // Other shops, and a city without bakery hours, are as before.
    expect(seeds.map((seed) => shopHours(seed, life))).toEqual(
      seeds.map((seed) => shopHours(seed, { schedules: { shops } })),
    );
    expect(seeds.map((seed) => shopHours(seed, { schedules: { shops } }, true))).toEqual(
      seeds.map((seed) => shopHours(seed, { schedules: { shops } })),
    );
    expect(shopHours(7)).toEqual(shopHours(7, undefined, true));
  });

  it('handles hours that run past midnight', () => {
    const h = { open: 18 * 60, close: 2 * 60, allNight: false };
    expect(shopOpen(h, 23 * 60)).toBe(true);
    expect(shopOpen(h, 60)).toBe(true);
    expect(shopOpen(h, 12 * 60)).toBe(false);
  });
});

describe('rhythm by weekday and district', () => {
  const sunday = [
    [0, 0.2],
    [9, 0.4],
  ] as const;
  const everyday = [
    [0, 0.2],
    [9, 1],
  ] as const;
  const life = {
    rhythm: { person: everyday, home: everyday },
    rhythm_days: [{ weekdays: [0], rhythm: { person: sunday } }],
  };

  it("reads a day's own curve, then the everyday one, then the default", () => {
    expect(rhythmFor(life, 'person', 0)).toBe(sunday);
    expect(rhythmFor(life, 'person', 1)).toBe(everyday);
    expect(rhythmFor(life, 'person')).toBe(everyday);
    expect(rhythmFor(life, 'vehicle', 0)).toBe(DEFAULT_RHYTHM.vehicle);
  });

  it("has benches follow the day's curve", () => {
    const at = (weekday: number) => placeShare('bench', { minutes: 540, weekday }, life);
    expect(at(0)).toBeCloseTo(0.8 * 0.4);
    expect(at(1)).toBeCloseTo(0.8);
  });

  it('reads a factor of 1 for a district without a curve', () => {
    const clock = { minutes: 540, weekday: 1 };
    expect(districtFactor(life, 'home', clock)).toBeCloseTo(1);
    expect(districtFactor(life, 'centre', clock)).toBe(1);
    expect(districtFactor(undefined, 'home', clock)).toBe(1);
  });

  it('knows whether a city tells districts apart', () => {
    expect(hasDistricts(undefined)).toBe(false);
    expect(hasDistricts({ rhythm: { person: everyday } })).toBe(false);
    expect(hasDistricts({ rhythm: { home: everyday } })).toBe(true);
    expect(hasDistricts({ rhythm_days: [{ weekdays: [0], rhythm: { centre: sunday } }] })).toBe(
      true,
    );
  });

  const parse = (rhythm_days: unknown, rhythm: unknown = { person: [[0, 0.5]] }) =>
    CityLife.safeParse({ rhythm, rhythm_days, source: 'test' }).success;

  it('accepts days that meet the everyday curve at midnight', () => {
    expect(
      parse([
        {
          weekdays: [0, 6],
          rhythm: {
            person: [
              [0, 0.5],
              [9, 1],
            ],
          },
        },
      ]),
    ).toBe(true);
  });

  it('rejects a jump at midnight, against the default too', () => {
    expect(parse([{ weekdays: [0], rhythm: { person: [[0, 0.9]] } }])).toBe(false);
    expect(parse([{ weekdays: [0], rhythm: { vehicle: [[0, 0.9]] } }])).toBe(false);
    expect(parse([{ weekdays: [0], rhythm: { centre: [[0, 0.5]] } }])).toBe(false);
  });

  it('rejects a weekday given two rhythms', () => {
    const day = { weekdays: [0], rhythm: { person: [[0, 0.5]] } };
    expect(parse([day, day])).toBe(false);
  });
});

describe('parking', () => {
  const curve = [
    [6, 0.1],
    [18, 1],
  ];
  const parking = { lot: curve, centre: curve, home: curve, source: 'test' };
  const mall = { ...parking, mall: curve };
  const attendant = { hours: { from: 10, to: 21 }, source: 'test' };
  const parse = (parking: unknown) => CityLife.safeParse({ parking, source: 'test' });

  it('accepts hours of their own for malls, their busy days and an attendant', () => {
    const full = { ...mall, mall_days: [{ weekdays: [0, 6], factor: 1.2 }], attendant };
    expect(parse(parking).success).toBe(true);
    expect(parse({ ...parking, attendant }).success).toBe(true);
    expect(parse(full).data!.parking).toEqual(full);
    expect(runtimeCityLife(parse(full).data!).parking).toEqual(full);
  });

  it('rejects what a mall or an attendant cannot have', () => {
    const days = (...mall_days: unknown[]) => ({ ...mall, mall_days });
    for (const bad of [
      { ...parking, mall: [] },
      { ...parking, mall: [[8, 1.2]] },
      { ...parking, mall_days: [{ weekdays: [6], factor: 1.2 }] },
      { ...parking, malls: curve },
      days(),
      days({ weekdays: [], factor: 1.2 }),
      days({ weekdays: [7], factor: 1.2 }),
      days({ weekdays: [6, 6], factor: 1.2 }),
      days({ weekdays: [0, 6], factor: 1.2 }, { weekdays: [6], factor: 1.1 }),
      days({ weekdays: [6], factor: 0.4 }),
      days({ weekdays: [6], factor: 1.6 }),
      days({ weekdays: [6] }),
      { ...parking, attendant: { hours: attendant.hours } },
      { ...parking, attendant: { ...attendant, source: '' } },
      { ...parking, attendant: { ...attendant, hours: { from: 9, to: 9 } } },
      { ...parking, attendant: { ...attendant, hours: { from: '10:00', to: '21:00' } } },
    ])
      expect(parse(bad).success, JSON.stringify(bad)).toBe(false);
  });

  it('says which weekday has two factors', () => {
    const day = { weekdays: [6], factor: 1.2 };
    const { error } = parse({ ...mall, mall_days: [day, day] });
    expect(error!.issues.map((issue) => issue.message)).toEqual(['weekday 6 has two factors']);
    expect(error!.issues[0]!.path).toEqual(['parking', 'mall_days', 1, 'weekdays']);
  });
});

describe('windowShares', () => {
  const windows = {
    home: [
      [19, 0.12],
      [23, 0.04],
    ],
    daytime: [[0, 0.01]],
    market: [[0, 0.02]],
    worship: [[0, 0.03]],
    hospital: [[0, 0.25]],
    station: [[0, 0.12]],
    source: 'test',
  } as const;

  it('gives every group the same share without a pack option', () => {
    for (const minutes of [0, 300, 1230])
      for (const group of WINDOW_GROUPS) expect(windowShares(minutes)[group]).toBe(0.12);
    expect(windowShares(0, {})).toEqual(windowShares(1000));
  });

  it('follows each group through its curve, past midnight too', () => {
    const at = (hour: number) => windowShares(hour * 60, { windows });
    expect(at(19).home).toBeCloseTo(0.12);
    expect(at(21).home).toBeCloseTo(0.08);
    expect(at(23).home).toBeCloseTo(0.04);
    expect(at(1).home).toBeCloseTo(0.04 + (0.08 * 2) / 20);
    expect(at(1).hospital).toBe(0.25);
    expect(at(1).daytime).toBe(0.01);
  });
});
