import type { CityHistory, HistoryMoment } from '@atlas/shared';

const sources = [{ title: 'Archive', url: 'https://example.com/archive' }];
const stop = (year: number, title: string, more: object = {}) => ({
  year,
  title,
  note: `${title}, as the sources tell it.`,
  sources,
  ...more,
});

const moment = (slug: string, year: number, more: Partial<HistoryMoment>): HistoryMoment => ({
  id: `moment/${slug}`,
  stop: year,
  when: String(year),
  title: slug,
  text: `The story of the ${slug}.`,
  at: [1, 2],
  zoom: 18,
  sources: [{ ...sources[0]!, note: `Tells of the ${slug}.` }],
  ...more,
});

export const historyFixture: CityHistory = {
  stops: [
    stop(1573, 'The first village', { approximate: true }),
    stop(1845, 'The river is straightened', { label: '1840s', approximate: true }),
    stop(1887, 'The city is mapped'),
    stop(2016, 'Seen from above'),
    stop(2017, 'More roofs'),
    stop(2018, 'And more'),
    stop(2025, 'Today', { sources: [] }),
  ],
  moments: [
    moment('flood', 1845, {
      title: 'The river floods',
      when: 'About 1840',
      circa: true,
      scene: { still: 3, acts: [{ kind: 'shower', of: 'petals', at: [1, 2], radius: 40 }] },
    }),
    moment('church-burns', 1845, { title: 'The church burns', feature: 'history/church' }),
    moment('mall', 2025, { title: 'A mall opens', feature: 'osm:way/1' }),
  ],
  mapFrom: 2016,
  keep: ['water_river'],
  features: [
    {
      id: 'history/church',
      class: 'building_religious',
      name: 'Old Church',
      start_year: 1573,
      end_year: 2016,
      about: {
        circa: true,
        placed: 'approximate',
        sources: [
          { title: 'Archive', url: 'https://example.com/archive', note: 'Built of bamboo.' },
        ],
      },
      geometry: { type: 'Point', coordinates: [1, 2] },
    },
  ],
  settlements: [],
  firstSeen: { '2017': ['osm:way/1'] },
};
