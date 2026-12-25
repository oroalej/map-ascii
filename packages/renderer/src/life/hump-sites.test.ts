import { metersPerUnit, TILE_EXTENT } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { TilePoint } from '../raster/geometry';
import { LifeLine } from './geometry';
import { HUMP_STRIDE, HUMPS, humpSites, type HumpLines, type HumpPlaces } from './hump-sites';

const TILE = { z: 16, x: 55192, y: 30266 };
const pm = 1 / metersPerUnit(TILE);
const MIDDLE = TILE_EXTENT / 2;
const at = (x: number, y: number) => ({ x: MIDDLE + x * pm, y: MIDDLE + y * pm });

type Street = { points: TilePoint[]; id?: number; kind?: LifeLine; width?: number };
const linesOf = (streets: readonly Street[]): HumpLines => {
  const starts = [0];
  for (const { points } of streets) starts.push(starts.at(-1)! + points.length);
  return {
    coords: streets.flatMap(({ points }) => points.flatMap(({ x, y }) => [x, y])),
    starts,
    kinds: streets.map(({ kind = LifeLine.roadMinor }) => kind),
    widths: streets.map(({ width = 6 }) => width),
    lineIds: streets.map(({ id = 1 }) => id),
  };
};
const sitesOf = (streets: readonly Street[], places: Partial<HumpPlaces> = {}) => {
  const flat = humpSites(TILE, linesOf(streets), {
    streets: new Map(streets.map(({ id = 1 }) => [id, 'homes'])),
    schools: [],
    homes: () => 5,
    marks: [],
    signals: [],
    ...places,
  });
  return Array.from({ length: flat.length / HUMP_STRIDE }, (_, i) => {
    const [x = 0, y = 0, hx = 0, hy = 0, width = 0, line = 0, along = 0] = flat.subarray(
      i * HUMP_STRIDE,
      (i + 1) * HUMP_STRIDE,
    );
    return { x: (x - MIDDLE) / pm, y: (y - MIDDLE) / pm, hx, hy, width, line, along: along / pm };
  });
};
const long = (id: number, y = 0): Street => ({ points: [at(-150, y), at(150, y)], id });
const box = (x0: number, y0: number, x1: number, y1: number) => [
  at(x0, y0),
  at(x1, y0),
  at(x1, y1),
  at(x0, y1),
  at(x0, y0),
];

describe('humpSites', () => {
  it('has some of the streets between homes keep their humps apart and off their ends', () => {
    let with_ = 0;
    for (let id = 1; id <= 200; id++) {
      const sites = sitesOf([long(id)]);
      if (sites.length) with_++;
      for (const [i, site] of sites.entries()) {
        expect(Math.abs(site.x)).toBeLessThan(150 - HUMPS.junction + 0.1);
        expect(site.y).toBeCloseTo(0, 1);
        expect(site.along).toBeCloseTo(site.x + 150, 0);
        for (const other of sites.slice(i + 1))
          expect(Math.abs(site.x - other.x)).toBeGreaterThan(HUMPS.homes.spacing - 0.1);
      }
    }
    expect(with_ / 200).toBeCloseTo(HUMPS.homes.share, 0);
    expect(with_).toBeGreaterThan(60);
    expect(with_).toBeLessThan(140);
  });

  it('puts them before and behind a school that a street runs by, on a busier street too', () => {
    const places = {
      schools: [box(-60, 10, 60, 80)],
      streets: new Map([[1, 'through' as const]]),
    };
    const sites = sitesOf([long(1)], places);
    expect(sites.map(({ x }) => Math.sign(x)).sort()).toEqual([-1, 1]);
    for (const { x } of sites) expect(Math.abs(x)).toBeLessThan(90);
    // A short stretch gets one.
    expect(sitesOf([long(1)], { ...places, schools: [box(-15, 10, 15, 40)] })).toHaveLength(1);
    // Without a school a street that others drive through has none.
    expect(sitesOf([long(1)], { ...places, schools: [] })).toHaveLength(0);
  });

  it('keeps off crosswalks, traffic lights, railways, bends and the edge of the tile', () => {
    const school = { schools: [box(-15, 10, 15, 40)], streets: new Map([[1, 'through' as const]]) };
    expect(sitesOf([long(1)], school)).toHaveLength(1);
    expect(sitesOf([long(1)], { ...school, marks: [at(5, 0)] })).toHaveLength(0);
    expect(sitesOf([long(1)], { ...school, signals: [at(25, 0)] })).toHaveLength(0);
    const rail = { points: [at(20, -90), at(20, 90)], id: 2, kind: LifeLine.rail };
    expect(sitesOf([long(1), rail], school)).toHaveLength(0);
    const bent = { points: [at(-150, 0), at(0, 0), at(110, 100)], id: 1 };
    for (const { x } of sitesOf([bent], school)) expect(Math.abs(x)).toBeGreaterThan(6);
    const edge = MIDDLE / pm;
    const beyond = { points: [at(edge - 60, 0), at(edge + 60, 0)], id: 1 };
    expect(sitesOf([beyond], { ...school, schools: [box(edge - 12, 10, edge + 12, 40)] })).toEqual(
      [],
    );
  });

  it('has none among empty lots, in alleys, or on a street that is none of its kind', () => {
    const ids = Array.from({ length: 40 }, (_, i) => i + 1);
    const count = (street: (id: number) => Street, places: Partial<HumpPlaces> = {}) =>
      ids.reduce((sum, id) => sum + sitesOf([street(id)], places).length, 0);
    expect(count(long)).toBeGreaterThan(10);
    expect(count(long, { homes: () => HUMPS.homes.least - 1 })).toBe(0);
    expect(count((id) => ({ ...long(id), width: 2.5 }))).toBe(0);
    expect(count(long, { streets: new Map() })).toBe(0);
  });

  it('puts them where they were, every time', () => {
    const streets = [1, 2, 3, 4, 5].map((id) => long(id, id * 50 - 150));
    expect(sitesOf(streets)).toEqual(sitesOf(streets));
  });
});
