import { expect, it } from 'vitest';
import { runtimeHistory } from './history';
import type { CityPack } from './validate';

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
const pack = {
  history: {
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
    settlements: [{ id: 'history/town', name: 'Town', start_year: 1700, houses: 9, ring }],
    firstSeen: {},
  });
});

it('has nothing for a city without a timeline', () => {
  expect(runtimeHistory({} as CityPack)).toBeUndefined();
});
