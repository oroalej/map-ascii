import type { TreePlace } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { treePlaces } from '../species-dice';
import {
  placedSeed,
  STREET_TREES,
  streetTrees,
  vergeOf,
  type PlantingGround,
} from './street-trees';
import { EXTENT, insidePolygon, metersPerUnit, tileToLngLat, type TilePoint } from './tile-space';

const TILE = { z: 16, x: 55200, y: 30180 };
const UNIT = metersPerUnit(TILE);
const m = (meters: number) => meters / UNIT;
const PLACES = treePlaces({
  mix: { dome: 2, spreading: 1, palm: 1 },
  kinds: [{ name: 'Acacia', look: 'spreading', share: 0.5, source: 'Synthetic' }],
  places: {
    highway: { of: { Acacia: 0.6, dome: 0.1 }, planted: 1, source: 'Synthetic' },
    estate: { of: { palm: 1 }, planted: 1, source: 'Synthetic' },
    yard: { of: { dome: 0.5 }, planted: 1, source: 'Synthetic' },
  },
  source: 'Synthetic',
});
const dice = (seed: number) => (seed & 1023) / 1024;
const kindsOf = (place: TreePlace) => PLACES[place]!.kinds;

const box = (x: number, y: number, side: number): TilePoint[] => [
  { x, y },
  { x: x + side, y },
  { x: x + side, y: y + side },
  { x, y: y + side },
  { x, y },
];
const street = (y: number) => ({ line: [{ x: -200, y }, { x: EXTENT + 200, y }], half: m(4) }); // prettier-ignore
const HOUSES = Array.from({ length: 12 }, (_, i) => [box(200 + 320 * i, 2000 + m(9), m(9))]);
function planted(
  place: TreePlace,
  more: Partial<PlantingGround> = {},
  places = PLACES,
  tile = TILE,
) {
  const ways = [street(2000)];
  const houses = more.houses ?? [];
  const ground = {
    ways,
    creeks: [],
    taken: [],
    trees: [],
    houses,
    near: () => houses as never,
    ...more,
  };
  const rows = { highways: place === 'highway' ? ways : [], streets: place === 'estate' ? ways : [] }; // prettier-ignore
  return streetTrees(rows, ground, places, () => place, (hash) => hash, tile); // prettier-ignore
}

describe('the kinds of a place', () => {
  it('has the shares of its pack, and any tree for what they leave over', () => {
    const seeds = Array.from({ length: 1024 }, (_, i) => (7 << 10) | i);
    const [acacia, dome] = kindsOf('highway');
    const placed = seeds.map((seed) => placedSeed(seed, PLACES.highway!, false));
    const share = ({ from, until }: { from: number; until: number }) =>
      placed.filter((seed) => dice(seed) >= from && dice(seed) < until).length / seeds.length;
    // Its own share and what comes of the rest.
    expect(share(acacia!)).toBeGreaterThan(0.6);
    expect(share(acacia!)).toBeLessThan(0.7);
    expect(share(dome!)).toBeGreaterThan(0.1);
    // The rest of the seed stays as it was.
    expect(placed.every((seed) => seed >>> 10 === 7)).toBe(true);
    const own = seeds.map((seed) => placedSeed(seed, PLACES.highway!, true));
    expect(own.every((seed) => kindsOf('highway').some(({ from, until }) => dice(seed) >= from - 0.001 && dice(seed) < until + 0.001))).toBe(true); // prettier-ignore
  });
  it('is on the verge only close by a highway', () => {
    const on = vergeOf([street(2000)], UNIT);
    expect(on({ x: 900, y: 2000 + m(4 + STREET_TREES.verge - 0.5) })).toBe(true);
    expect(on({ x: 900, y: 2000 + m(4 + STREET_TREES.verge + 0.5) })).toBe(false);
  });
});

describe('what is planted', () => {
  it('stands along both kerbs of a highway, wide, and not in the street', () => {
    const trees = planted('highway');
    expect(trees.length).toBeGreaterThan(40);
    const off = trees.map(({ y }) => (Math.abs(y - 2000) * UNIT) - 4); // prettier-ignore
    expect(Math.min(...off)).toBeGreaterThan(1);
    expect(Math.max(...off)).toBeLessThan(STREET_TREES.verge);
    expect(trees.some(({ y }) => y > 2000) && trees.some(({ y }) => y < 2000)).toBe(true);
    for (const { radius } of trees) expect(radius * UNIT).toBeGreaterThan(5);
  });
  it('is palms in a subdivision, small ones', () => {
    const trees = planted('estate');
    expect(trees.length).toBeGreaterThan(40);
    const [palm] = kindsOf('estate');
    for (const { seed, radius } of trees) {
      expect(dice(seed)).toBeGreaterThanOrEqual(palm!.from);
      expect(radius * UNIT).toBeLessThan(4);
    }
  });
  it('stands by the houses of an old yard, never in one', () => {
    const trees = planted('yard', { houses: HOUSES });
    expect(trees.length).toBeGreaterThan(6);
    expect(trees.length).toBeLessThanOrEqual(HOUSES.length);
    for (const tree of trees) expect(HOUSES.some((house) => insidePolygon(house, tree))).toBe(false); // prettier-ignore
  });
  it('gives way to mapped trees, woods, creeks and other streets', () => {
    const all = planted('highway').length;
    const [tree] = planted('highway');
    expect(planted('highway', { trees: [{ ...tree!, radius: m(4) }] })).not.toContainEqual(tree);
    expect(planted('highway', { taken: [[box(-300, 0, 5000)]] })).toEqual([]);
    const crossed = planted('highway', {
      ways: [
        street(2000),
        {
          line: [
            { x: tree!.x, y: 0 },
            { x: tree!.x, y: 4000 },
          ],
          half: m(5),
        },
      ],
    });
    expect(crossed.length).toBeLessThan(all);
    expect(planted('highway', { creeks: [[{ x: tree!.x, y: 0 }, { x: tree!.x, y: 4000 }]] }).length).toBeLessThan(all); // prettier-ignore
  });
  it('knows of the trees across the border of its tile, and stands on in the same rows there', () => {
    // A street from one tile down into the next.
    const ways = [{ line: [{ x: 900, y: -200 }, { x: 900, y: EXTENT + 200 }], half: m(4) }]; // prettier-ignore
    for (let row = 0; row < 8; row++) {
      const tile = { ...TILE, y: TILE.y + row };
      const own = planted('highway', { ways }, PLACES, tile);
      const next = planted('highway', { ways }, PLACES, { ...tile, y: tile.y + 1 });
      const below = next.map((tree) => ({ ...tree, y: tree.y + EXTENT }));
      expect(own.length * below.length).toBeGreaterThan(0);
      for (const a of own)
        for (const b of below)
          expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0.8 * (a.radius + b.radius));
    }
  });
  it('hides no billboard from its front, and grows on behind it', () => {
    const [x, y] = [2048, 2000 - m(4 + STREET_TREES.verge + 5)];
    const at = tileToLngLat(TILE, { x, y });
    const before = (facing: number) => {
      const trees = planted('highway', { hoardings: [{ at, facing, width: 15 }] });
      return trees.filter((tree) => tree.y < 2000 && Math.abs(tree.x - x) < m(7.5));
    };
    // To the south, across the verge and the street; or away from both.
    expect(before(180)).toEqual([]);
    expect(before(0).length).toBeGreaterThan(0);
  });
  it('is none where the pack plants none', () => {
    const none = { highway: { ...PLACES.highway!, planted: 0 } };
    expect(planted('highway', {}, none)).toEqual([]);
  });
});
