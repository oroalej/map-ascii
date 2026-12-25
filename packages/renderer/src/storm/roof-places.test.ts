import { describe, expect, it, vi } from 'vitest';
import type { FeatureInfo } from '../raster/geometry';
import type { Patch } from '../touch/ground';
import { patchFrom } from '../touch/testing';
import type { Lie } from './below';
import { housesIn, landingFor, PLACES } from './roof-places';
import type { Size } from './sheet';

const SIZE: Size = [0.72, 1.2];
/** 80 m by 60 m of street, with a house of 14 m by 10 m in the middle whose ridge runs up the screen. */
const plan = (letter = '.') =>
  Array.from({ length: 60 }, (_, y) =>
    Array.from({ length: 80 }, (_, x) =>
      Math.abs(x - 40) < 7 && Math.abs(y - 30) < 5 ? '#' : letter,
    ).join(''),
  );
const lieOf = (rows: readonly string[], house: Partial<FeatureInfo> = {}, paint = 0): Lie => {
  const drawn = patchFrom(rows);
  const patch: Patch = {
    ...drawn,
    featureAt: (x, y) =>
      drawn.kindAt(x, y) === 'building'
        ? { id: 'osm:way/1', class: 'building', height: 4, ...house }
        : null,
    slopeAt: (x, y) =>
      drawn.kindAt(x, y) === 'building' ? { paint, across: Math.max(-1, Math.min(1, x / 7)) } : undefined, // prettier-ignore
  };
  return { at: [1000, 500], reach: [40, 30], patch, serial: 1 };
};

describe('a roof that a storm can take a sheet of', () => {
  it('has room for the hole on one of its slopes, and an eave to climb up at', () => {
    const houses = housesIn(lieOf(plan()), SIZE, 0);
    expect(houses.length).toBeGreaterThan(3);
    for (const { at, way, edge } of houses) {
      const x = at[0] - 1000;
      // Whole on the one side of the ridge, whose eave is the nearer.
      expect(Math.abs(x)).toBeGreaterThan(2);
      expect(Math.sign(x)).toBe(way);
      expect(Math.abs(x + way * edge)).toBeGreaterThan(5);
      expect(Math.abs(x + way * edge)).toBeLessThan(7.5);
    }
  });

  it('is a small house of iron that the map has no name for', () => {
    const count = (house: Partial<FeatureInfo>, paint = 0, slabs = 0) =>
      housesIn(lieOf(plan(), house, paint), SIZE, slabs).length;
    expect(count({ name: 'Somebody' })).toBe(0);
    expect(count({ landmarkId: 'landmark/one' })).toBe(0);
    expect(count({ parentId: 'osm:way/2' })).toBe(0);
    expect(count({ class: 'building_religious' })).toBe(0);
    expect(count({ height: 14 })).toBe(0);
    expect(count({}, 2, 1 << 2)).toBe(0);
    expect(count({}, 2, 1 << 3)).toBeGreaterThan(0);
  });

  it('is looked for at no more places from farther up than close by', () => {
    const lie = lieOf(plan());
    const slopeAt = vi.fn(() => undefined);
    housesIn({ ...lie, reach: [325, 280], patch: { ...lie.patch, slopeAt } }, SIZE, 0);
    expect(slopeAt.mock.calls.length).toBeLessThan(1.1 * PLACES.most);
  });

  it('is well inside the view', () => {
    const aside = plan().map((row) => row.slice(30) + '.'.repeat(30));
    expect(housesIn(lieOf(aside), SIZE, 0)).toEqual([]);
  });
});

describe('where the sheet comes down', () => {
  const from = [1000, 500] as const;
  const free = () => false;
  const landing = (rows: readonly string[], taken: Parameters<typeof landingFor>[3] = free) =>
    landingFor(lieOf(rows), [...from], [1, 0], taken);

  it('is on open ground downwind, 15 to 35 m away', () => {
    const { dir, distance } = landing(plan())!;
    expect(dir[0]).toBeGreaterThan(0.85);
    expect(distance).toBeGreaterThanOrEqual(PLACES.far[0]);
    expect(distance).toBeLessThanOrEqual(PLACES.far[1]);
    for (const letter of ['w', 't']) expect(landing(plan(letter))).toBeUndefined();
  });

  it("is a neighbor's roof where there is no such ground", () => {
    const water = plan('w');
    const next = water.map((row, y) =>
      Math.abs(y - 30) < 6 ? row.slice(0, 58) + '#'.repeat(14) + 'w'.repeat(8) : row,
    );
    const lie = lieOf(next);
    const { featureAt } = lie.patch;
    const of = (x: number) => (x > 10 ? 'osm:way/2' : 'osm:way/1');
    const patch: Patch = {
      ...lie.patch,
      featureAt: (x, y) => {
        const house = featureAt(x, y);
        return house && { ...house, id: of(x) };
      },
    };
    const roof = landingFor({ ...lie, patch }, [...from], [1, 0], () => true)!;
    expect(roof.onRoof).toBe(true);
    expect(roof.dir[0] * roof.distance).toBeGreaterThan(18);
    // Its own does not count.
    expect(landingFor(lie, [...from], [1, 0], free)).toBeUndefined();
    expect(landing(plan())!.onRoof).toBe(false);
  });

  it('is where nobody is, and beside a street rather than on it', () => {
    const { distance } = landing(plan(), ([x]) => x < 1028)!;
    expect(distance).toBeGreaterThan(25);
    expect(landing(plan(), () => true)).toBeUndefined();
    // Street but for a lawn that begins 27 m to the east.
    const lawn = plan().map((row) => row.slice(0, 67) + 'g'.repeat(13));
    const { dir, distance: far } = landing(lawn)!;
    expect(dir[0] * far).toBeGreaterThan(26.9);
  });
});
