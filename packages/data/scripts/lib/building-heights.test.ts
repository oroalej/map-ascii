import type { BBox, LngLat } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { AtlasFeature, AtlasProperties } from '../03-normalize';
import {
  applyBuildingHeights,
  curatedHeights,
  LOWEST_M,
  measuredHeight,
  utmBbox,
  type HeightGrids,
} from './building-heights';
import { cellAt, emptyGrid, toUtm } from './first-seen-rasters';
import { bboxContains } from './geo';

const EPSG = 32_631;
const gridsOver = (bbox: BBox): HeightGrids => {
  const grids = {
    presence: emptyGrid(2023, EPSG, bbox, 'presence'),
    height: emptyGrid(2023, EPSG, bbox, 'height'),
  };
  for (const { values } of Object.values(grids)) values.fill(0);
  return grids;
};
/** Set a cell: presence 0–1, height in meters. */
const put = ({ presence, height }: HeightGrids, [x, y]: LngLat, sure: number, meters: number) => {
  presence.values[cellAt(presence, x, y)] = Math.round(sure * 200);
  height.values[cellAt(height, x, y)] = Math.round(meters * 2.5);
};
const cellsIn = (x0: number, y0: number, width: number, depth = width): LngLat[] =>
  Array.from({ length: width * depth }, (_, i) => [x0 + (i % width), y0 + Math.floor(i / width)]);

describe('measuredHeight', () => {
  const read = (cells: LngLat[], fill: (grids: HeightGrids) => void) => {
    const grids = gridsOver([0, 0, 40, 40]);
    fill(grids);
    return measuredHeight(grids, cells, [0, 0]);
  };
  const house = cellsIn(10, 10, 6);
  /** A house whose picture slopes from a 4 m ridge to nothing at its walls. */
  const blurred = (grids: HeightGrids, sure = 0.9) => {
    for (const cell of house) {
      const edge = Math.min(cell[0] - 9, 16 - cell[0], cell[1] - 9, 16 - cell[1]);
      put(grids, cell, [0, 0.15, sure, sure][edge]!, [0, 1.2, 3.6, 4][edge]!);
    }
  };

  it('reads a small house where it is surest, not in the blur at its walls', () => {
    expect(read(house, blurred)).toBe(3.5);
    // A house under trees is dimmer all over, and as high.
    expect(read(house, (grids) => blurred(grids, 0.4))).toBe(3.5);
  });

  it('gives a tower its roof, not the average with the podium around it', () => {
    const tower = (grids: HeightGrids) => {
      for (const cell of cellsIn(0, 0, 20)) put(grids, cell, 0.7, 8);
      for (const cell of cellsIn(3, 3, 15)) put(grids, cell, 0.9, 50);
    };
    expect(read(cellsIn(0, 0, 20), tower)).toBe(50);
  });

  it('never goes below a door', () => {
    const shed = (grids: HeightGrids) => house.forEach((cell) => put(grids, cell, 0.5, 0.8));
    expect(read(house, shed)).toBe(LOWEST_M);
  });

  it('believes a tall building only where the picture is sure of one', () => {
    const lone = (sure: number) => (grids: HeightGrids) =>
      house.forEach((cell) => put(grids, cell, sure, 20));
    expect(read(house, lone(0.5))).toBeUndefined();
    expect(read(house, lone(0.7))).toBe(20);
  });

  it('takes no lot under part of a tall block for a tower', () => {
    const block = (grids: HeightGrids) =>
      cellsIn(0, 0, 20).forEach((cell) => put(grids, cell, 0.9, 28));
    expect(read(cellsIn(4, 4, 9), block)).toBe(28);
    expect(read(cellsIn(4, 4, 5), block)).toBeUndefined();
  });

  it('says nothing where the picture shows no building, or next to none of it', () => {
    expect(read(house, (grids) => blurred(grids, 0.2))).toBeUndefined();
    expect(read(house.slice(0, 3), (grids) => blurred(grids))).toBeUndefined();
    expect(read(cellsIn(100, 100, 6), (grids) => blurred(grids))).toBeUndefined();
  });
});

describe('applyBuildingHeights', () => {
  // On the zone's central meridian (3° E), so that a UTM meter is a map meter, near enough.
  const origin: LngLat = [3, 10];
  const [east, north] = toUtm(origin, 31).map(Math.round) as [number, number];
  const perDegree = [111_320 * Math.cos((10 * Math.PI) / 180), 110_610];
  const square = (x: number, y: number, size: number) => ({
    type: 'Polygon' as const,
    coordinates: [
      [
        [x, y],
        [x + size, y],
        [x + size, y + size],
        [x, y + size],
        [x, y],
      ].map(([dx, dy]) => [origin[0] + dx! / perDegree[0]!, origin[1] + dy! / perDegree[1]!]),
    ],
  });
  const feature = (
    id: string,
    [x, y, size]: [number, number, number],
    properties: Partial<AtlasProperties> = {},
  ): AtlasFeature => ({
    type: 'Feature',
    geometry: square(x, y, size),
    properties: { id, class: 'building', height: 6, ...properties },
    tippecanoe: { layer: 'buildings', minzoom: 12, maxzoom: 16 },
  });

  it('measures the default ones only, where the shifted picture has them', () => {
    // Rows on an uneven grid, so that no other shift lines up; the last lot is empty.
    const at = (i: number): [number, number] => [
      (i % 6) * 31 + ((i * 7) % 5),
      Math.floor(i / 6) * 37 + ((i * 3) % 4),
    ];
    const special: Record<number, Partial<AtlasProperties>> = {
      0: { height_mapped: 'height', height: 2 },
      8: { height_mapped: 'levels', height: 75 },
      1: { id: 'osm:way/curated', height: 3 },
      3: { class: 'building_school', height: undefined },
      4: { end_year: 2020 },
      5: { class: 'building_religious', height: 15 },
      // No other of its class to go by, and nothing in the picture.
      28: { class: 'building_market', height: 75, height_mapped: 'levels' },
    };
    const houses = Array.from({ length: 30 }, (_, i) =>
      feature(`osm:way/${i}`, [...at(i), 10], special[i]),
    );
    const belfry = feature('plan:chapel/1', [at(2)[0] + 3, at(2)[1] + 3, 3], {
      class: 'building_part',
      height: 7,
    });
    const wing = feature('detail:site/structure-wing', [at(6)[0] + 1, at(6)[1] + 1, 4], {
      height: 7,
    });
    // Too low to be a part of the house it stands beside.
    const shed = feature('detail:site/structure-shed', [at(9)[0] + 9, at(9)[1], 4], { height: 3 });
    // The picture is so far off that next to nothing of a house is where the map has it.
    const grids = gridsOver([east - 40, north - 40, east + 240, north + 240]);
    for (let i = 0; i < 28; i++)
      for (const [x, y] of cellsIn(...at(i), 10))
        put(grids, [east + x + 9, north + y - 8], 0.8, 4.4 + (i === 7 ? 20 : 0));

    const all = [...houses, belfry, wing, shed];
    const { stats, warnings } = applyBuildingHeights(all, grids, {
      curated: new Set(['osm:way/curated']),
      mistyped: ['osm:way/8', 'osm:way/28'],
    });
    expect(warnings).toEqual([]);
    expect(stats).toEqual({
      measured: 22,
      typical: 2,
      kept: { mapped: 1, curated: 1, parts: 2, unseen: 1 },
      median: 4.5,
      highest: 24.5,
    });
    const height = (i: number) => houses[i]!.properties.height;
    expect([0, 1, 2, 3, 4, 6, 29].map(height)).toEqual([2, 3, 6, undefined, 4.5, 6, 4.5]);
    expect([5, 7, 8, 9, 28].map(height)).toEqual([4.5, 24.5, 4.5, 4.5, 8]);
    expect([belfry, wing, shed].map((f) => f.properties.height)).toEqual([7, 7, 3]);
  });

  it('tells houses from halls, high storeys from low ones, and what it was told is wrong', () => {
    // A row of 26 houses, 4 m high, and one of 27 halls, 8 m.
    const at = (i: number, size: number): [number, number, number] => [
      (i % 9) * 43 + ((i * 7) % 5),
      Math.floor(i / 9) * 47 + ((i * 3) % 4) + (size > 10 ? 160 : 0),
      size,
    ];
    const row = (kind: string, size: number, special: Record<number, Partial<AtlasProperties>>) =>
      Array.from({ length: 27 }, (_, i) =>
        feature(`osm:way/${kind}${i}`, at(i, size), special[i] ?? {}),
      );
    const houses = row('1', 10, { 26: { start_year: 2024 } });
    const halls = row('2', 21, {
      24: { start_year: 2024 },
      25: { height_mapped: 'levels', height: 3 },
      26: { height_mapped: 'levels', height: 6 },
    });
    // The only one of its size, and newer than the picture.
    const works = feature('osm:way/3', [0, -120, 50], { start_year: 2024 });
    const grids = gridsOver([east - 40, north - 140, east + 440, north + 340]);
    for (const [size, meters] of [
      [10, 4],
      [21, 8],
    ] as const)
      for (let i = 0; i < 27; i++)
        for (const [x, y] of cellsIn(...at(i, size)))
          put(grids, [east + x, north + y], 0.8, meters + (size > 10 && i === 23 ? 12 : 0));

    const { stats, warnings } = applyBuildingHeights([...houses, ...halls, works], grids, {
      curated: new Set(),
      mistyped: ['osm:way/10'],
      misread: ['osm:way/223', 'open:0123456789ab'],
    });
    expect(stats).toMatchObject({ measured: 50, typical: 4, kept: { mapped: 1 } });
    expect(warnings).toEqual([
      'building_heights: mistyped osm:way/10 is no building with a mapped height',
      'building_heights: misread open:0123456789ab is no building with a measured height',
    ]);
    expect([25, 26].map((i) => houses[i]!.properties.height)).toEqual([4, 4]);
    expect([22, 23, 24, 25, 26].map((i) => halls[i]!.properties.height)).toEqual([8, 8, 8, 8, 6]);
    // As high as a plain building is here, of any size.
    expect(works.properties.height).toBe(4);
  });
});

it('takes building overrides and standing outlines as curated heights', () => {
  const pack = { building_overrides: [{ osm_id: 'osm:way/1', height_m: 9 }] };
  const landmarks = [{ id: 'landmark/arch', height_m: 3 }, { id: 'landmark/plaza' }];
  expect(
    curatedHeights({ details: [pack], landmarks } as unknown as Parameters<
      typeof curatedHeights
    >[0]),
  ).toEqual(new Set(['osm:way/1', 'landmark/arch']));
});

it('covers a map rectangle in UTM, bent edges and all', () => {
  const box = utmBbox([123, 13.6, 123.2, 13.7], 51, false);
  for (const at of [
    [123, 13.6],
    [123.2, 13.6],
    [123.05, 13.7],
    [123.15, 13.6],
  ] as LngLat[]) {
    const [x, y] = toUtm(at, 51);
    expect(bboxContains(box, [x - 50, y - 50, x + 50, y + 50])).toBe(true);
  }
});
