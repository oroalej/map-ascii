import { lngLatToTile, metersPerUnit, TILE_EXTENT, type TileAddress } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import type { Standing } from '../fields/bare';
import { LifeBuilder, LifeLine } from './geometry';
import { homeOf, KITE_GROUND, kiteSpots, landsClear, standsClear } from './kite-ground';

const tile: TileAddress = { z: 16, x: 55_800, y: 30_200 };
const perMeter = 1 / metersPerUnit(tile);
const EAST = [1, 0] as const,
  WEST = [-1, 0] as const;
/** With a crop on none of the farmland, and on all of it. */
const BARE: Standing = { key: 'none', at: () => false };
const GROWN: Standing = { key: 'all', at: () => true };
const middle = TILE_EXTENT / 2;
const box = (x0: number, y0: number, x1: number, y1: number) => [
  [
    { x: x0, y: y0 },
    { x: x1, y: y0 },
    { x: x1, y: y1 },
    { x: x0, y: y1 },
    { x: x0, y: y0 },
  ],
];
const WHOLE = box(-200, -200, TILE_EXTENT + 200, TILE_EXTENT + 200);
const across = [
  { x: -100, y: middle },
  { x: TILE_EXTENT + 100, y: middle },
];
const ground = (
  build: (b: LifeBuilder) => void = () => {},
  kind: 'farmland' | 'grass' = 'farmland',
  rings = WHOLE,
) => {
  const b = new LifeBuilder();
  b.field('f', kind, rings);
  build(b);
  return b.finish();
};

describe('where kites fly', () => {
  it('takes any place in open land, away from the sides where tiles meet', () => {
    const spots = kiteSpots(tile, ground(), EAST, BARE);
    expect(spots.length).toBeGreaterThan(500);
    for (const { x, y } of spots) {
      const least = Math.min(x, TILE_EXTENT - x, y, TILE_EXTENT - y);
      expect(least / perMeter).toBeGreaterThanOrEqual(KITE_GROUND.side);
    }
    expect(kiteSpots({ ...tile, z: 15 }, ground(), EAST, BARE)).toEqual([]);
  });

  it('wants a hectare in one piece', () => {
    const lawn = (side: number) => {
      const half = (side / 2) * perMeter;
      const rings = box(middle - half, middle - half, middle + half, middle + half);
      return kiteSpots(tile, ground(undefined, 'grass', rings), EAST, BARE);
    };
    expect(lawn(90)).toEqual([]);
    expect(lawn(150).length).toBeGreaterThan(0);
    // Two of half a hectare each with a street between them.
    const half = 60 * perMeter;
    const rings = box(middle - half, middle - half, middle + half, middle + half);
    const cut = (b: LifeBuilder) => b.line(across, LifeLine.roadMid, 9);
    expect(kiteSpots(tile, ground(undefined, 'grass', rings), EAST, BARE)).not.toEqual([]);
    expect(kiteSpots(tile, ground(cut, 'grass', rings), EAST, BARE)).toEqual([]);
  });

  it('keeps clear of streets, water and houses, and of what a string downwind would catch on', () => {
    const [left, right] = [middle - 30 * perMeter, middle + 30 * perMeter];
    const strip = box(left, -100, right, TILE_EXTENT + 100);
    const street = (b: LifeBuilder) => b.line(across, LifeLine.roadMid, 8);
    for (const { y } of kiteSpots(tile, ground(street), EAST, BARE))
      expect(Math.abs(y - middle) / perMeter).toBeGreaterThan(4 + KITE_GROUND.street);
    const beside = (build: (b: LifeBuilder) => void, wind: readonly [number, number]) => {
      const spots = kiteSpots(tile, ground(build), wind, BARE);
      expect(spots.some(({ x }) => x > left && x < right)).toBe(false);
      const near = 30 * perMeter;
      return [spots.some(({ x }) => x > left - near && x < left), spots.some(({ x }) => x < right + near && x > right)]; // prettier-ignore
    };
    const houses = (b: LifeBuilder) => b.area('blocked', strip);
    const woods = (b: LifeBuilder) => b.area('parking-exclusion', strip);
    // A kite over the houses only where the wind blows it away from them.
    expect(beside(houses, EAST)).toEqual([false, true]);
    expect(beside(houses, WEST)).toEqual([true, false]);
    expect(beside(woods, EAST)).toEqual([false, true]);
    expect(beside((b) => b.area('grove', strip), EAST)).toEqual([false, true]);
    expect(beside((b) => b.area('blocked', strip, true), EAST)[1]).toBe(true);
  });

  it('keeps off a crop that stands, on a path beside it, and out of a graveyard', () => {
    const path = (b: LifeBuilder) => {
      b.line(across, LifeLine.path, 2);
      // The strip of grass the path is on.
      b.field('verge', 'grass', box(-100, middle - 60, TILE_EXTENT + 100, middle + 60));
    };
    const field = [
      ...box(-200, -200, TILE_EXTENT + 200, TILE_EXTENT + 200),
      ...box(-100, middle - 60, TILE_EXTENT + 100, middle + 60),
    ];
    const geo = ground(path, 'farmland', field);
    const edge = kiteSpots(tile, geo, EAST, GROWN);
    expect(edge.length).toBeGreaterThan(0);
    for (const spot of edge) {
      expect(Math.abs(spot.y - middle)).toBeLessThan(80);
      expect(standsClear(geo, spot)).toBe(true);
    }
    expect(standsClear(geo, { x: middle, y: 500 })).toBe(false);
    expect(kiteSpots(tile, geo, EAST, BARE).length).toBeGreaterThan(edge.length * 4);
    expect(standsClear(geo, { x: middle, y: 500 })).toBe(true);
    // With nothing but rice there is no place to stand.
    expect(kiteSpots(tile, ground(), EAST, GROWN)).toEqual([]);
    const graves = ground((b) => b.cemeteryArea('f', WHOLE), 'grass');
    expect(kiteSpots(tile, graves, EAST, BARE)).toEqual([]);
  });

  it('keeps to the farms that lie bare among those that do not', () => {
    // One strip across the plain is bare, as wide as a farm is deep.
    const half = 26 * perMeter;
    const bare = (y: number) => Math.abs(y - middle) < half;
    const crops = (key: string, off = 0): Standing => ({
      key,
      at: ([lng, lat]) => !bare(lngLatToTile(tile, lng, lat).y - off),
    });
    const geo = ground();
    const spots = kiteSpots(tile, geo, EAST, crops('a day'));
    expect(spots.length).toBeGreaterThan(20);
    for (const { y } of spots) expect(Math.abs(y - middle)).toBeLessThan(half + 16);
    // Another day another one is.
    const off = 100 * perMeter;
    const next = kiteSpots(tile, geo, EAST, crops('the next', off));
    expect(next.length).toBeGreaterThan(20);
    for (const { y } of next) expect(Math.abs(y - middle - off)).toBeLessThan(half + 16);
  });

  it('leads home across a crop if there is no way round it, and along its rows', () => {
    const path = (b: LifeBuilder) => b.line(across, LifeLine.path, 2);
    const far = middle + 60 * perMeter;
    // Bare from forty meters off the path on.
    const crops: Standing = {
      key: 'a day',
      at: ([lng, lat]) => lngLatToTile(tile, lng, lat).y < middle + 40 * perMeter,
    };
    const geo = ground(path);
    const spots = kiteSpots(tile, geo, EAST, crops);
    expect(spots.length).toBeGreaterThan(0);
    const home = homeOf(geo, { x: middle, y: far });
    expect(home.way).toBe(true);
    expect(home.x).toBeCloseTo(middle);
    expect(Math.abs(home.y - middle) / perMeter).toBeLessThan(8);
    // Of all the places, those from where there is one.
    for (const spot of spots) expect(homeOf(geo, spot).way).toBe(true);
    // Nobody ends up in the middle of one.
    const lost = homeOf(geo, { x: middle, y: middle + 250 * perMeter });
    expect(lost.way).toBe(false);
    expect(lost.y).toBeGreaterThan(middle + 40 * perMeter);
  });

  it('takes no path for a crop that is mapped over farmland', () => {
    // One path is nearer, across a crop; the other over bare ground alone, with crops from there on.
    const [near, far] = [middle - 40 * perMeter, middle + 60 * perMeter];
    const crops: Standing = {
      key: 'a day',
      at: ([lng, lat]) => {
        const { y } = lngLatToTile(tile, lng, lat);
        return y < middle - 20 * perMeter || y > far - 3 * perMeter;
      },
    };
    const geo = ground((b) => {
      for (const y of [near, far]) b.line(across.map(({ x }) => ({ x, y })), LifeLine.path, 2); // prettier-ignore
    });
    kiteSpots(tile, geo, EAST, crops);
    const home = homeOf(geo, { x: middle, y: middle });
    expect(home.way).toBe(true);
    expect(home.y).toBeGreaterThan(middle + 50 * perMeter);
  });

  it('leaves room to run upwind, and leads home to a path near by', () => {
    const geo = ground((b) => b.line(across, LifeLine.path, 2));
    const spots = kiteSpots(tile, geo, EAST, BARE);
    expect(spots.every(({ run }) => KITE_GROUND.runs.some((most) => most === run))).toBe(true);
    const spot = spots.find(({ y }) => Math.abs(y - middle - 40 * perMeter) < 5 * perMeter)!;
    expect(Math.abs(homeOf(geo, spot).y - middle) / perMeter).toBeLessThan(8);
    // Far from any, some way off.
    const lost = { x: middle, y: middle + 200 * perMeter };
    const home = homeOf(geo, lost);
    expect(Math.hypot(home.x - lost.x, home.y - lost.y) / perMeter).toBeGreaterThan(50);
  });
});

describe('where one comes down that has torn off', () => {
  const [from, to] = [
    { x: middle, y: middle - 60 * perMeter },
    { x: middle, y: middle + 30 * perMeter },
  ];
  const lands = (build?: (b: LifeBuilder) => void, crops = BARE, down = to) => {
    const geo = ground(build);
    kiteSpots(tile, geo, EAST, crops);
    return landsClear(geo, from, down);
  };

  it('is open ground, well inside the tile, that they get to past streets', () => {
    expect(lands()).toBe(true);
    expect(lands((b) => b.line(across, LifeLine.roadMinor, 6))).toBe(false);
    expect(lands((b) => b.line(across, LifeLine.path, 2))).toBe(true);
    expect(lands(undefined, BARE, { x: middle, y: TILE_EXTENT + 10 })).toBe(false);
    // Nobody can stand on what they have not looked at.
    expect(landsClear(ground(), from, to)).toBe(false);
  });

  it('is off a crop, which they run through if they have to', () => {
    expect(lands(undefined, GROWN)).toBe(false);
    const until = (y: number): Standing => ({
      key: `until ${y}`,
      at: ([lng, lat]) => lngLatToTile(tile, lng, lat).y < y,
    });
    expect(lands(undefined, until(middle))).toBe(true);
    expect(lands(undefined, until(to.y + 2 * perMeter))).toBe(false);
  });
});
