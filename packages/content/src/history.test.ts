import { cp, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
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
const pack = {
  history: {
    builtUp,
    timeline: {
      map_from: 2016,
      keep: ['water_river'],
      stops: [{ year: 1700, title: { en: 'Then', fil: 'Noon' }, note: { en: 'A note' }, sources }],
      features: [
        { ...street, placement: 'mapped' },
        { ...street, id: 'history/guess', placement: 'approximate', end_year: 1800 },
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

it('gives the browser English text, short sources and one mark for estimates', () => {
  expect(runtimeHistory(pack)).toEqual({
    stops: [
      {
        year: 1700,
        title: 'Then',
        note: 'A note',
        sources: [{ title: 'A plan', url: 'https://example.com/plan' }],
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

it('takes built-up ground from the pack, measured before the present map begins', async () => {
  const root = await mkdtemp(join(tmpdir(), 'history-'));
  const { stops, keep } = pack.history!.timeline;
  const save = (file: string, value: object) =>
    writeFile(join(root, 'cities/fixture/history', file), JSON.stringify(value));
  const timeline = (map_from: number) => ({
    map_from,
    keep,
    stops: stops.map(({ title, ...stop }) => ({ ...stop, title: { en: title.en } })),
    features: [],
    settlements: [],
  });
  try {
    await cp(join(fixtureRoot, 'cities/fixture/city.json'), join(root, 'cities/fixture/city.json'));
    await mkdir(join(root, 'cities/fixture/history'));
    await save('built-up.json', builtUp);
    await save('timeline.json', timeline(2016));
    const { packs, errors } = await loadCityPacks(root);
    expect(errors).toEqual([]);
    expect(packs[0]!.history!.builtUp).toEqual(builtUp);

    await save('timeline.json', timeline(2000));
    expect((await loadCityPacks(root)).errors).toEqual([
      {
        file: 'cities/fixture/history/built-up.json',
        message: "years: 2000 must be before the timeline's map_from, 2000",
      },
    ]);
  } finally {
    await rm(root, { recursive: true });
  }
});
