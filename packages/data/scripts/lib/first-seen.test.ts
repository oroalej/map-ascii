import type { LngLat } from '@atlas/shared';
import { FirstSeen } from '@atlas/shared/schemas';
import { describe, expect, it } from 'vitest';
import {
  buildingCells,
  cellsBbox,
  firstSeenFile,
  formatFirstSeen,
  meanPresence,
  measureShifts,
  sighting,
} from './first-seen';
import { isStandaloneBuilding } from './first-seen-footprints';
import { cellAt, emptyGrid, YEARS } from './first-seen-rasters';

const square = (x: number, y: number, size: number): LngLat[] => [
  [x, y],
  [x + size, y],
  [x + size, y + size],
  [x, y + size],
  [x, y],
];
const cellsOf = (id: string, ...polygons: LngLat[][][]) =>
  buildingCells({ id, polygons }, (position) => position);

describe('sighting', () => {
  const seen = (...series: number[]) => sighting(series, YEARS);

  it('names the year a clear rise starts, whatever the level after it', () => {
    expect(seen(0, 0, 0, 0.35, 0.74, 0.83, 0.78, 0.84)).toEqual({ seen: 'later', year: 2020 });
    expect(seen(0.09, 0.1, 0.09, 0.04, 0.11, 0.7, 0.66, 0.72)).toEqual({
      seen: 'later',
      year: 2021,
    });
    expect(seen(0, 0, 0, 0, 0, 0.33, 0.46, 0.53)).toEqual({ seen: 'later', year: 2021 });
  });

  it('asks more of a rise that rests on a single year', () => {
    expect(seen(0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.02, 0.33)).toEqual({ seen: 'unseen' });
    expect(seen(0, 0, 0, 0, 0, 0, 0.01, 0.6)).toEqual({ seen: 'later', year: 2023 });
    expect(seen(0.12, 0.85, 0.86, 0.82, 0.83, 0.84, 0.81, 0.84)).toEqual({
      seen: 'later',
      year: 2017,
    });
  });

  it('leaves out wobbles, fades and faint rises', () => {
    // Gone again, or halfway back.
    expect(seen(0, 0, 0, 0, 0, 0.5, 0.78, 0)).toEqual({ seen: 'unseen' });
    expect(seen(0, 0.38, 0.51, 0.11, 0.33, 0.36, 0.39, 0.34)).toEqual({ seen: 'unseen' });
    // A neighbor's blur before, or too little after.
    expect(seen(0.25, 0.24, 0.26, 0.25, 0.6, 0.6, 0.6, 0.6)).toEqual({ seen: 'unseen' });
    expect(seen(0, 0, 0, 0, 0.2, 0.2, 0.2, 0.2)).toEqual({ seen: 'unseen' });
    expect(seen(0, 0, 0, 0, 0, 0, 0, 0)).toEqual({ seen: 'unseen' });
    expect(seen(NaN, 0, 0, 0, 0.6, 0.6, 0.6, 0.6)).toEqual({ seen: 'unseen' });
  });

  it('counts what stood in the first year, even if it was cleared since', () => {
    expect(seen(0.5, 0.55, 0.6, 0.6, 0.62, 0.65, 0.6, 0.64)).toEqual({ seen: 'first_year' });
    expect(seen(0.6, 0.6, 0.6, 0.6, 0.6, 0.6, 0, 0)).toEqual({ seen: 'first_year' });
  });
});

describe('buildingCells', () => {
  it('counts a cell once where the pieces of a cut footprint overlap, and skips courtyards', () => {
    expect(cellsOf('cut', [square(0, 0, 4)], [square(2, 0, 4)]).cells).toHaveLength(24);
    expect(cellsOf('court', [square(0, 0, 4), square(1, 1, 2)]).cells).toHaveLength(12);
  });

  it('falls back to the cell a tiny footprint is on', () => {
    expect(cellsOf('tiny', [square(7.1, 3.1, 0.2)]).cells).toEqual([[7, 3]]);
  });
});

describe('measureShifts', () => {
  it('finds the shift at each end of a city, with every third lot still empty', () => {
    // Two towns some blocks apart, on an uneven grid so that no other shift lines up.
    const town = (west: number) =>
      Array.from({ length: 420 }, (_, i) =>
        cellsOf(`${west}/${i}`, [
          square(west + (i % 21) * 31 + ((i * 7) % 5), 100 + Math.floor(i / 21) * 37, 5),
        ]),
      );
    const towns = [
      { buildings: town(100), shift: [4, 6] as const },
      { buildings: town(5100), shift: [-2, 1] as const },
    ];
    const all = towns.flatMap(({ buildings }) => buildings);
    const grid = emptyGrid(2022, 32_651, cellsBbox(all));
    grid.values.fill(0);
    for (const { buildings, shift } of towns)
      for (const [i, { cells }] of buildings.entries())
        if (i % 3)
          for (const [x, y] of cells) grid.values[cellAt(grid, x + shift[0], y + shift[1])] = 160;

    const shiftOf = measureShifts(all, grid);
    for (const { buildings, shift } of towns) {
      expect(shiftOf(buildings[1]!)).toEqual(shift);
      expect(meanPresence(grid, buildings[1]!.cells, shift)).toBeCloseTo(0.8);
      expect(meanPresence(grid, buildings[0]!.cells, shift)).toBe(0);
    }
    // A place some blocks from any building goes by the nearest town.
    expect(shiftOf(cellsOf('far', [square(8300, 900, 5)]))).toEqual(towns[1]!.shift);
  });
});

describe('isStandaloneBuilding', () => {
  it('takes mapped and machine-mapped buildings, not parts, grounds or dated ones', () => {
    expect(isStandaloneBuilding({ class: 'building', height: 6 })).toBe(true);
    expect(isStandaloneBuilding({ class: 'building_market', height: 8 })).toBe(true);
    expect(isStandaloneBuilding({ class: 'building_part', height: 8 })).toBe(false);
    expect(isStandaloneBuilding({ class: 'building_school' })).toBe(false);
    expect(isStandaloneBuilding({ class: 'building', height: 8, detail_parent: 'x' })).toBe(false);
    expect(isStandaloneBuilding({ class: 'building', height: 8, start_year: 1927 })).toBe(false);
  });
});

describe('firstSeenFile', () => {
  it('lists later buildings by year in id order, one line per year', () => {
    const file = firstSeenFile(
      new Map([
        ['osm:way/2', { seen: 'later', year: 2020 }],
        ['open:b', { seen: 'later', year: 2020 }],
        ['osm:way/1', { seen: 'later', year: 2018 }],
        ['osm:way/3', { seen: 'first_year' }],
        ['osm:way/4', { seen: 'unseen' }],
      ]),
      YEARS,
    );
    expect(file.years).toEqual([2016, 2023]);
    expect(file.buildings).toEqual({ first_year: 1, later: 3, unseen: 1 });
    const text = formatFirstSeen(file);
    expect(FirstSeen.parse(JSON.parse(text))).toEqual(file);
    expect(text).toContain('\n    "2018": ["osm:way/1"],\n    "2020": ["open:b","osm:way/2"]\n  }');
  });
});
