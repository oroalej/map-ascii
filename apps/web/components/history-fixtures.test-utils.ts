import type { CityHistory } from '@atlas/shared';

const sources = [{ title: 'Archive', url: 'https://example.com/archive' }];
const stop = (year: number, title: string, more: object = {}) => ({
  year,
  title,
  note: `${title}, as the sources tell it.`,
  sources,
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
  mapFrom: 2016,
  keep: ['water_river'],
  features: [
    {
      id: 'history/church',
      class: 'building_religious',
      start_year: 1573,
      end_year: 2016,
      geometry: { type: 'Point', coordinates: [1, 2] },
    },
  ],
  settlements: [],
  firstSeen: { '2017': ['osm:way/1'] },
};
