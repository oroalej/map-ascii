import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { momentIssues } from '@atlas/shared/schemas';
import { expect, it } from 'vitest';
import { runtimeHistory } from './history';
import { loadCityPacks, type CityPack } from './validate';

const fixtureRoot = fileURLToPath(new URL('./__fixtures__/event-references', import.meta.url));
import.meta.glob('./__fixtures__/event-references/**/*.json');

const sources = [{ title: 'A plan', url: 'https://example.com/plan', note: 'page 4' }];
const line = {
  type: 'LineString' as const,
  coordinates: [
    [0, 0],
    [1, 1],
  ] as [number, number][],
};
const ring: [number, number][] = [
  [0, 0],
  [1, 0],
  [1, 1],
  [0, 0],
];
const street = {
  id: 'history/street',
  class: 'path' as const,
  start_year: 1700,
  certainty: 'exact' as const,
  geometry: line,
  sources,
};
const ground = { years: [1990, 2000], west: 123, north: 13, cell: 0.001, rows: ['0.', '10'] };
const builtUp = {
  ...ground,
  source: { title: 'A survey', url: 'https://example.com/survey', license: 'CC BY 4.0' },
  method: 'Measured',
};
const moment = {
  id: 'moment/fair',
  stop: 1700,
  year: 1698,
  certainty: 'circa' as const,
  title: { en: 'A fair', fil: 'Perya' },
  text: { en: 'People came from far away.' },
  feature: 'history/inn',
  at: [1, 2] as [number, number],
  zoom: 17,
  sources,
};
const life = { still: 4, acts: [{ kind: 'smoke' as const, spots: [[1, 2] as [number, number]] }] };
const pack = {
  history: {
    builtUp,
    moments: { moments: [moment] },
    scenes: { scenes: {}, life: { 1700: life } },
    timeline: {
      map_from: 2016,
      keep: ['water_river'],
      stops: [
        {
          year: 1700,
          title: { en: 'Then', fil: 'Noon' },
          note: { en: 'A note' },
          view: { at: [1, 2], zoom: 15 },
          sources,
        },
      ],
      features: [
        { ...street, placement: 'mapped' },
        { ...street, id: 'history/guess', placement: 'approximate', end_year: 1800 },
        {
          ...street,
          id: 'history/inn',
          name: { en: 'Inn' },
          certainty: 'circa',
          placement: 'mapped',
        },
      ],
      settlements: [
        {
          id: 'history/town',
          name: { en: 'Town' },
          start_year: 1700,
          houses: 9,
          iron: 0.5,
          geometry: { type: 'Polygon', coordinates: [ring] },
          sources,
        },
      ],
    },
  },
} as unknown as CityPack;

it('gives the browser English text, one mark for estimates, and notes where a dialog cites them', () => {
  expect(runtimeHistory(pack)).toEqual({
    stops: [
      {
        year: 1700,
        title: 'Then',
        note: 'A note',
        view: { at: [1, 2], zoom: 15 },
        life,
        sources: [{ title: 'A plan', url: 'https://example.com/plan' }],
      },
    ],
    moments: [
      {
        id: 'moment/fair',
        stop: 1700,
        when: '1698',
        circa: true,
        title: 'A fair',
        text: 'People came from far away.',
        feature: 'history/inn',
        at: [1, 2],
        zoom: 17,
        sources,
      },
    ],
    mapFrom: 2016,
    keep: ['water_river'],
    features: [
      { id: 'history/street', class: 'path', start_year: 1700, geometry: line },
      {
        id: 'history/guess',
        class: 'path',
        start_year: 1700,
        end_year: 1800,
        approximate: true,
        geometry: line,
      },
      {
        id: 'history/inn',
        class: 'path',
        name: 'Inn',
        start_year: 1700,
        approximate: true,
        about: { circa: true, sources },
        geometry: line,
      },
    ],
    settlements: [
      { id: 'history/town', name: 'Town', start_year: 1700, houses: 9, iron: 0.5, ring },
    ],
    builtUp: ground,
    firstSeen: {},
  });
});

it('has nothing for a city without a timeline', () => {
  expect(runtimeHistory({} as CityPack)).toBeUndefined();
});

it('refuses moments that the map of their stop cannot show', () => {
  const { timeline } = pack.history!;
  const stops = [...timeline.stops, { ...timeline.stops[0]!, year: 1750 }];
  const issues = (...moments: Partial<typeof moment>[]) =>
    momentIssues({ ...timeline, stops }, { moments: moments.map((m) => ({ ...moment, ...m })) });
  expect(issues({}, { id: 'moment/later', stop: 1750, year: 1701 })).toEqual([]);
  expect(issues({}, {})).toEqual(['moment/fair: duplicate id']);
  expect(issues({ stop: 1750, year: 1750 }, { id: 'moment/early' })).toEqual([
    'moment/early: moments must be in the order of their stops',
  ]);
  expect(issues({ stop: 1720 })).toEqual(['moment/fair: the timeline has no stop 1720']);
  expect(issues({ year: 1701 })).toEqual([
    'moment/fair: 1701 is not between the stop before and 1700',
  ]);
  expect(issues({ stop: 1750, year: 1700 })).toEqual([
    'moment/fair: 1700 is not between the stop before and 1750',
  ]);
  expect(issues({ feature: 'history/none' })).toEqual([
    'moment/fair: history/none is not shown in 1700',
  ]);
});

/** A city pack on disk with these files in its `history/`, and what loading it finds wrong. */
async function withHistory(
  check: (
    save: (file: string, value: object) => Promise<void>,
    load: () => ReturnType<typeof loadCityPacks>,
  ) => Promise<void>,
) {
  const root = await mkdtemp(join(tmpdir(), 'history-'));
  try {
    await cp(join(fixtureRoot, 'cities/fixture/city.json'), join(root, 'cities/fixture/city.json'));
    await mkdir(join(root, 'cities/fixture/history'));
    await check(
      (file, value) => writeFile(join(root, 'cities/fixture/history', file), JSON.stringify(value)),
      () => loadCityPacks(root),
    );
  } finally {
    await rm(root, { recursive: true });
  }
}
const timelineFrom = (map_from: number, ...years: number[]) => {
  const { stops, keep } = pack.history!.timeline;
  return {
    map_from,
    keep,
    stops: [1700, ...years].map((year) => ({
      ...stops[0]!,
      title: { en: stops[0]!.title.en },
      year,
    })),
    features: [],
    settlements: [],
  };
};

it('takes built-up ground from the pack, measured before the present map begins', () =>
  withHistory(async (save, load) => {
    await save('built-up.json', builtUp);
    await save('timeline.json', timelineFrom(2016));
    const { packs, errors } = await load();
    expect(errors).toEqual([]);
    expect(packs[0]!.history!.builtUp).toEqual(builtUp);

    await save('timeline.json', timelineFrom(2000));
    expect((await load()).errors).toEqual([
      {
        file: 'cities/fixture/history/built-up.json',
        message: "years: 2000 must be before the timeline's map_from, 2000",
      },
    ]);
  }));

it('refuses everyday life in a year that has no stop, or has the present-day map', () =>
  withHistory(async (save, load) => {
    await save('timeline.json', timelineFrom(2016, 2016));
    await save('scenes.json', { scenes: {}, life: { 1700: life } });
    expect((await load()).errors).toEqual([]);

    await save('scenes.json', { scenes: {}, life: { 1700: life, 1720: life, 2016: life } });
    const refused = (year: number) => ({
      file: 'cities/fixture/history/scenes.json',
      message: `life.${year}: the timeline has no such stop before the present-day map`,
    });
    expect((await load()).errors).toEqual([refused(1720), refused(2016)]);

    const acts = [{ ...life.acts[0], from: 5, to: 9, again: 3 }];
    await save('scenes.json', { scenes: {}, life: { 1700: { ...life, acts } } });
    expect((await load()).errors).toEqual([
      {
        file: 'cities/fixture/history/scenes.json',
        message:
          'life.1700.acts.0.again: again must be longer than the act lasts, which has to say to',
      },
    ]);
  }));
