import type { LaidGrounds } from '@atlas/shared/schemas';
import type { Feature } from 'geojson';
import { expect, it } from 'vitest';
import {
  canopyShare,
  greensOf,
  kindOf,
  smallPatches,
  strippedBy,
  Taken,
  takenBy,
  tracedFeatures,
  tracedIn,
  tracedOf,
} from './greens';
import { cellAt, Covered, GREENEST, greenThrough, unclear, type GreensGrid } from './greens-fetch';
import { toUtm } from './utm';

const green = (least: number, usual: number, most: number, cover: number = Covered.trees) => ({
  least: least * GREENEST,
  usual: usual * GREENEST,
  most: most * GREENEST,
  cover,
});

it('tells woods, fields and grass apart by how green they stay', () => {
  expect(kindOf(green(0.75, 0.82, 0.88), 0)).toBe('trees');
  // Tall trees are trees, whatever else is thought to be there, but not where nothing is green.
  expect(kindOf(green(0.4, 0.6, 0.8, Covered.built), 0.6)).toBe('trees');
  expect(kindOf(green(0.1, 0.2, 0.3), 0.6)).toBe('none');
  // Plowed once a year, in what was taken for a wood too.
  expect(kindOf(green(0.2, 0.5, 0.85, Covered.crops), 0)).toBe('farmland');
  expect(kindOf(green(0.3, 0.6, 0.85), 0)).toBe('farmland');
  expect(kindOf(green(0.5, 0.6, 0.7, Covered.grass), 0)).toBe('grass');
  expect(kindOf(green(0.2, 0.3, 0.4, Covered.grass), 0)).toBe('none');
  expect(kindOf(green(0.5, 0.6, 0.7, Covered.built), 0)).toBe('none');
  expect(kindOf(green(0.8, 0.8, 0.8, Covered.water), 1)).toBe('none');
  // No clear day.
  expect(kindOf({ least: 0, usual: 0, most: 0, cover: Covered.trees }, 1)).toBe('none');
});

it('finds the patches that are too small, by the sides of their cells', () => {
  // prettier-ignore
  const map = [1, 1, 0, 1,
               0, 0, 1, 0,
               1, 0, 1, 1];
  expect(smallPatches((i) => map[i] === 1, 12, 4, 3).sort((a, b) => a - b)).toEqual([0, 1, 3, 8]);
});

const extent = { zone: 51, left: 52900, top: 150700, width: 40, height: 40 };
const box = (x0: number, y0: number, x1: number, y1: number) => [
  [[x0, y0], [x1, y0], [x1, y1], [x0, y1], [x0, y0]].map(([x, y]) => cellAt(extent, x!, y!)), // prettier-ignore
];
const area = (cls: string, coordinates: ReturnType<typeof box>, more = {}): Feature => ({
  type: 'Feature',
  properties: { class: cls, ...more },
  geometry: { type: 'Polygon', coordinates },
});

it('keeps off houses and water, and lets no field into a mapped lawn', () => {
  const taken = takenBy(extent, [
    area('building_residential', box(10, 10, 12, 12), { height: 5 }),
    area('building_school', box(20, 20, 30, 30)),
    area('grass', box(2, 2, 4, 4)),
    area('water_river', box(0, 30, 40, 32)),
    area('water_river', box(35, 0, 40, 5), { region: true }),
    area('parking', box(2, 35, 5, 38)),
  ]);
  const at = (col: number, row: number) => taken[row * extent.width + col];
  expect(at(10, 10)).toBe(Taken.all);
  // A cell more on every side of a house, and none of a school's grounds.
  expect(at(9, 11)).toBe(Taken.all);
  expect(at(7, 11)).toBe(Taken.none);
  expect(at(25, 25)).toBe(Taken.none);
  expect([at(3, 3), at(20, 31), at(37, 2)]).toEqual([Taken.fields, Taken.all, Taken.none]);
  expect(at(3, 36)).toBe(Taken.all);
});

it('outlines a wood beside a field, with one edge between them', () => {
  const cells = extent.width * extent.height;
  const grid: GreensGrid = {
    ...extent,
    least: new Uint8Array(cells),
    usual: new Uint8Array(cells),
    most: new Uint8Array(cells),
    cover: new Uint8Array(cells).fill(Covered.trees),
  };
  for (let i = 0; i < cells; i++) {
    const [col, row] = [i % 40, Math.floor(i / 40)];
    if (row < 5 || row > 34 || col < 5 || col > 34) continue;
    const is = col < 20 ? green(0.8, 0.85, 0.9) : green(0.2, 0.6, 0.9);
    [grid.least[i], grid.usual[i], grid.most[i]] = [is.least, is.usual, is.most];
  }
  const found = greensOf(grid, canopyShare(extent, undefined), new Uint8Array(cells));
  expect(found.map(({ properties }) => properties.class).sort()).toEqual(['farmland', 'trees']);
  expect(new Set(found.map(({ properties }) => properties.id)).size).toBe(2);
  const east = (name: string, of: (...all: number[]) => number) =>
    of(...found.find((f) => f.properties.class === name)!.geometry.coordinates[0]!.map(([lng]) => lng!)); // prettier-ignore
  const cell = cellAt(extent, 21, 20)[0] - cellAt(extent, 20, 20)[0];
  expect(Math.abs(east('trees', Math.max) - east('farmland', Math.min))).toBeLessThan(cell);
});

it('reads how green it is on the clear days alone, and takes no bright roof for a cloud', () => {
  const day = (value: number, cloudy: number[]) => ({
    red: Uint16Array.from(cloudy, () => 1000),
    near: Uint16Array.from(cloudy, () => (1000 * (1 + value)) / (1 - value)),
    cloudy: Uint8Array.from(cloudy),
  });
  const wide = 12;
  const roof = (more: number[] = []) =>
    Array.from({ length: wide }, (_, i) => (i === 0 || more.includes(i) ? 1 : 0));
  const scenes = [day(0.2, roof()), day(0.5, roof()), day(0.8, roof([11]))];
  const { least, usual, most } = greenThrough(scenes, wide);
  expect([least[0], usual[0], most[0]]).toEqual([50, 125, 200]);
  // The third day's cloud hides what is within three cells of it.
  expect([most[7], most[8]]).toEqual([200, 125]);
  const hidden = unclear({ cloudy: Uint8Array.of(2, 0, 0, 0, 0) }, new Uint8Array(5).fill(1), 5);
  expect([...hidden]).toEqual([1, 1, 1, 1, 0]);
});

it('takes what looks like grass among long strips for a field that rests', () => {
  const cells = extent.width * extent.height;
  const middle = cellAt(extent, 20, 20);
  // Whole blocks, 205 m along by 102 across, running from north to south.
  const stripped = strippedBy(extent, [{ middle, bearing: 0, size: [200, 100] }]);
  const at = (col: number, row: number) => stripped[row * extent.width + col];
  expect([at(20, 11), at(20, 28), at(16, 20), at(23, 20)]).toEqual([1, 1, 1, 1]);
  expect([at(20, 8), at(20, 31), at(13, 20), at(26, 20)]).toEqual([0, 0, 0, 0]);
  expect(stripped.reduce((sum, one) => sum + one, 0)).toBeCloseTo(210, -2);
  // At a right angle it is as long the other way.
  const turned = strippedBy(extent, [{ middle, bearing: 90, size: [200, 100] }]);
  expect([turned[20 * extent.width + 11], turned[11 * extent.width + 20]]).toEqual([1, 0]);

  const lawn: GreensGrid = {
    ...extent,
    least: new Uint8Array(cells).fill(0.5 * GREENEST),
    usual: new Uint8Array(cells).fill(0.6 * GREENEST),
    most: new Uint8Array(cells).fill(0.7 * GREENEST),
    cover: new Uint8Array(cells).fill(Covered.grass),
  };
  const [bare, none] = [new Float32Array(cells), new Uint8Array(cells)];
  const kinds = (from?: Uint8Array) => new Set(greensOf(lawn, bare, none, from).map(({ properties }) => properties.class)); // prettier-ignore
  expect(kinds()).toEqual(new Set(['grass']));
  expect(kinds(stripped)).toEqual(new Set(['grass', 'farmland']));
});

it('gives way to what somebody has traced, and draws walls as wide as they are', () => {
  const [ring] = box(10, 10, 20, 20) as [[number, number][]];
  const line = [cellAt(extent, 12, 30), cellAt(extent, 12, 25), cellAt(extent, 12, 5)];
  const areas = [{ is: 'farmland' as const, ring: ring.slice(0, -1) }];
  const traced = tracedIn(extent, [ring.slice(0, -1)]);
  expect(traced.reduce((sum, on) => sum + on, 0)).toBe(100);
  expect([traced[10 * 40 + 10], traced[9 * 40 + 10], traced[19 * 40 + 20]]).toEqual([1, 0, 0]);

  const cells = extent.width * extent.height;
  const all = (value: number) => new Uint8Array(cells).fill(value * GREENEST);
  const wood = { ...extent, least: all(0.8), usual: all(0.85), most: all(0.9), cover: new Uint8Array(cells).fill(Covered.trees) }; // prettier-ignore
  const [found, ...others] = greensOf(wood, canopyShare(extent, undefined), new Uint8Array(cells), undefined, traced); // prettier-ignore
  expect(others).toEqual([]);
  // The wood has a hole there.
  expect(found!.geometry.coordinates).toHaveLength(2);

  const [field, wall] = tracedFeatures({ areas, walls: [{ line, wide_m: 18 }], source: 'Test' });
  expect(field!.properties).toEqual({ id: 'traced:area/1', class: 'farmland', traced: true });
  expect(field!.geometry.coordinates).toEqual([ring]);
  expect(wall!.properties).toEqual({ id: 'traced:wall/1', class: 'trees', traced: true, variant: 'wall' }); // prettier-ignore
  const [outline] = wall!.geometry.coordinates;
  expect(outline).toHaveLength(7);
  expect(outline!.at(-1)).toEqual(outline![0]);
  const [a, b] = [outline![0]!, outline![5]!].map((at) => toUtm(at, { zone: 51, south: false }));
  expect(Math.hypot(a![0] - b![0], a![1] - b![1])).toBeCloseTo(18, 0);

  // As wide past a right angle as before it.
  const bend = [cellAt(extent, 5, 30), cellAt(extent, 25, 30), cellAt(extent, 25, 10)];
  const [turned] = tracedFeatures({ areas: [], walls: [{ line: bend, wide_m: 20 }], source: 'Test' }); // prettier-ignore
  const [c, d] = [1, 4].map((i) => toUtm(turned!.geometry.coordinates[0]![i]!, { zone: 51, south: false })); // prettier-ignore
  expect([Math.abs(c![0] - d![0]), Math.abs(c![1] - d![1])].map(Math.round)).toEqual([20, 20]);
});

it("takes a pack's open country for what grows there, and leaves the bed of a gully open", () => {
  const field = (x: number, ...looks: string[]) => ({ ring: box(x, 0, x + 5, 5)[0], bearing_deg: 0, year: looks.map((is, i) => ({ from: `0${i + 1}-01`, is })) }); // prettier-ignore
  const line = [cellAt(extent, 12, 25), cellAt(extent, 12, 5)];
  const open = {
    fields: [field(0, 'dry', 'meadow'), field(10, 'plowed', 'meadow'), field(20, 'pale')],
    gullies: [{ line, wide_m: 10 }],
  };
  const traced = tracedOf({}, [{ open } as unknown as LaidGrounds]);
  expect(traced.open!.map(({ is }) => is)).toEqual(['grass', 'farmland']);
  expect(traced.bare).toHaveLength(1);

  const [, , ...sides] = tracedFeatures(traced);
  expect(sides.map(({ properties }) => [properties.class, properties.variant])).toEqual([['trees', 'wall'], ['trees', 'wall']]); // prettier-ignore
  const middle = toUtm(cellAt(extent, 12, 15), { zone: 51, south: false })[0];
  const off = sides.map(({ geometry }) => geometry.coordinates[0]!.map((at) => Math.round(Math.abs(toUtm(at, { zone: 51, south: false })[0] - middle)))); // prettier-ignore
  for (const side of off) expect([Math.min(...side), Math.max(...side)]).toEqual([2, 5]);
});
