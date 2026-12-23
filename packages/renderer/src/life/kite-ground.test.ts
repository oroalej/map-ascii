import { metersPerUnit, TILE_EXTENT, type TileAddress } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { LifeBuilder, LifeLine } from './geometry';
import { homeOf, KITE_GROUND, kiteSpots, standsClear } from './kite-ground';

const tile: TileAddress = { z: 16, x: 55_800, y: 30_200 };
const perMeter = 1 / metersPerUnit(tile);
const EAST = [1, 0] as const,
  WEST = [-1, 0] as const;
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
  it('takes any place in open land, away from the corners where tiles meet', () => {
    const spots = kiteSpots(tile, ground(), EAST, false);
    expect(spots.length).toBeGreaterThan(500);
    for (const { x, y } of spots) {
      const [dx, dy] = [Math.min(x, TILE_EXTENT - x), Math.min(y, TILE_EXTENT - y)];
      expect(Math.hypot(dx, dy) / perMeter).toBeGreaterThanOrEqual(KITE_GROUND.corner);
    }
    expect(kiteSpots({ ...tile, z: 15 }, ground(), EAST, false)).toEqual([]);
  });

  it('wants a hectare in one piece', () => {
    const lawn = (side: number) => {
      const half = (side / 2) * perMeter;
      const rings = box(middle - half, middle - half, middle + half, middle + half);
      return kiteSpots(tile, ground(undefined, 'grass', rings), EAST, false);
    };
    expect(lawn(90)).toEqual([]);
    expect(lawn(150).length).toBeGreaterThan(0);
    // Two of half a hectare each with a street between them.
    const half = 60 * perMeter;
    const rings = box(middle - half, middle - half, middle + half, middle + half);
    const cut = (b: LifeBuilder) => b.line(across, LifeLine.roadMid, 9);
    expect(kiteSpots(tile, ground(undefined, 'grass', rings), EAST, false)).not.toEqual([]);
    expect(kiteSpots(tile, ground(cut, 'grass', rings), EAST, false)).toEqual([]);
  });

  it('keeps clear of streets, water and houses, and of what a string downwind would catch on', () => {
    const [left, right] = [middle - 30 * perMeter, middle + 30 * perMeter];
    const strip = box(left, -100, right, TILE_EXTENT + 100);
    const street = (b: LifeBuilder) => b.line(across, LifeLine.roadMid, 8);
    for (const { y } of kiteSpots(tile, ground(street), EAST, false))
      expect(Math.abs(y - middle) / perMeter).toBeGreaterThan(4 + KITE_GROUND.street);
    const beside = (build: (b: LifeBuilder) => void, wind: readonly [number, number]) => {
      const spots = kiteSpots(tile, ground(build), wind, false);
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
    const edge = kiteSpots(tile, geo, EAST, true);
    expect(edge.length).toBeGreaterThan(0);
    for (const spot of edge) {
      expect(Math.abs(spot.y - middle)).toBeLessThan(80);
      expect(standsClear(geo, spot, true)).toBe(true);
    }
    expect(standsClear(geo, { x: middle, y: 500 }, true)).toBe(false);
    expect(standsClear(geo, { x: middle, y: 500 }, false)).toBe(true);
    expect(kiteSpots(tile, geo, EAST, false).length).toBeGreaterThan(edge.length * 4);
    // With nothing but rice there is no place to stand.
    expect(kiteSpots(tile, ground(), EAST, true)).toEqual([]);
    const graves = ground((b) => b.cemeteryArea('f', WHOLE), 'grass');
    expect(kiteSpots(tile, graves, EAST, false)).toEqual([]);
  });

  it('leaves room to run upwind, and leads home to a path near by', () => {
    const geo = ground((b) => b.line(across, LifeLine.path, 2));
    const spots = kiteSpots(tile, geo, EAST, false);
    expect(spots.every(({ run }) => KITE_GROUND.runs.some((most) => most === run))).toBe(true);
    const spot = spots.find(({ y }) => Math.abs(y - middle - 40 * perMeter) < 5 * perMeter)!;
    expect(Math.abs(homeOf(geo, spot, false).y - middle) / perMeter).toBeLessThan(8);
    // Far from any, some way off.
    const lost = { x: middle, y: middle + 200 * perMeter };
    const home = homeOf(geo, lost, false);
    expect(Math.hypot(home.x - lost.x, home.y - lost.y) / perMeter).toBeGreaterThan(50);
  });
});
