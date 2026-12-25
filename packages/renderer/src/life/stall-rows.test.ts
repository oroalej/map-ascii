import type { StallRow } from '@atlas/shared';
import { expect, it } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { activityLevels, STALL_ROWS } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { hashString, LifeWorld, TileLife } from './simulate';

const tile = { z: 16, x: 55192, y: 30264 };
const perMeter = 1 / metersPerUnit(tile);
const WIDE = 6;
const row: StallRow = {
  id: 'market',
  roads: ['osm:way/7'],
  hours: { from: 5, to: 19 },
  spacing_m: 7,
};

/** Two streets of 200 m, 60 m apart, of which the first is `osm:way/7`. */
function geometry() {
  const b = new LifeBuilder();
  for (const [i, way] of ['osm:way/7', 'osm:way/8'].entries()) {
    const y = 1500 + 60 * perMeter * i;
    const ends = [1000, 1000 + 200 * perMeter].map((x) => ({ x, y }));
    b.line(ends, LifeLine.roadMajor, WIDE, hashString(way));
  }
  return b.finish();
}
const life = (rows?: StallRow[]) =>
  new TileLife(tile, geometry(), 5, undefined, false, undefined, 'standalone', undefined, rows);

it('lines both sides of a street with stalls, their goods to it, and no other street', () => {
  const stalls = life([row]).stalls.filter(({ hours }) => hours);
  // 200 m on two sides, 7 m apart, but for what stands in the way.
  expect(stalls.length).toBeGreaterThan(40);
  expect(stalls.length).toBeLessThanOrEqual(58);
  for (const { x, y, side, hours, rank } of stalls) {
    // Off the curb, and its vendor farther off still.
    const off = (y - 1500) / perMeter;
    expect(off).toBeCloseTo(side * (WIDE / 2 + STALL_ROWS.curb), 5);
    expect(hours).toEqual([5 * 60, 19 * 60]);
    expect(rank).toBeLessThan(STALL_ROWS.rank);
    const near = stalls.filter((s) => s.side === side).map((s) => Math.abs(s.x - x) / perMeter);
    expect(near.filter((by) => by > 0).every((by) => by > 5)).toBe(true);
  }
  expect(new Set(stalls.map(({ side }) => side)).size).toBe(2);
});

it('leaves everybody else in the tile as they were', () => {
  const [with_, without] = [life([row]), life()];
  expect(without.stalls.some(({ hours }) => hours)).toBe(false);
  const all = ({ movers }: TileLife) => movers.map(({ kind, x, y }) => [kind, x, y]);
  expect(all(with_)).toEqual(all(without));
});

it('has them pull their tarps out as it rains, and fold them away afterwards', () => {
  const world = new LifeWorld();
  world.setStallRows([row]);
  world.sync([{ key: '16/55192/30264', tile, life: geometry() }]);
  const see = (seconds: number, rain: number) => {
    for (let t = 0; t < seconds; t += 0.1)
      world.step(0.1, undefined, 19, undefined, undefined, { rain, minutes: 600 });
    return world
      .visible(19, activityLevels(1), [123.18, 13.62], { rain, sunAltitude: 40 })
      .filter(({ vehicle }) => vehicle === 'cart');
  };
  const dry = see(0.5, 0);
  expect(dry.length).toBeGreaterThan(30);
  expect(dry.some(({ tarp }) => tarp)).toBe(false);
  const wet = see(5, 1).map(({ tarp }) => tarp?.open ?? 0);
  // Some are out, some have yet to begin.
  expect([Math.min(...wet), Math.max(...wet)]).toEqual([0, 1]);
  expect(see(10, 1).every(({ tarp }) => tarp?.open === 1 && !tarp.folds)).toBe(true);
  expect(see(7, 0).some(({ tarp }) => tarp?.folds)).toBe(true);
  expect(see(16, 0).some(({ tarp }) => tarp)).toBe(false);
});
