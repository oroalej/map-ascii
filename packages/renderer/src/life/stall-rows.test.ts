import type { StallRow } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { metersPerUnit } from '../raster/geometry';
import { activityLevels, STALL_ROWS } from './config';
import { LifeBuilder, LifeLine } from './geometry';
import { closeIn, marketPace, MARKET_STREET, sideOf } from './market-street';
import { hashString, LifeWorld, type Mover, TileLife } from './simulate';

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

it('keeps to one side of the street where the pack says so, whichever way that runs', () => {
  const sides = (side: StallRow['side']) =>
    new Set(life([{ ...row, side }]).stalls.filter(({ hours }) => hours).map((s) => Math.sign(s.y - 1500))); // prettier-ignore
  expect(sides('north')).toEqual(new Set([-1]));
  expect(sides('south')).toEqual(new Set([1]));
  expect([[1, 0], [-1, 0], [0, 1], [0, -1]].map(([hx, hy]) => sideOf('west', { hx: hx!, hy: hy! })).slice(2)).toEqual([1, -1]); // prettier-ignore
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

describe('a market street', () => {
  const market: StallRow = {
    ...row,
    spacing_m: 4,
    shoppers: {
      per_100m: 60,
      hours: [
        [5, 0],
        [8, 1],
        [19, 0],
      ],
    },
  };
  it('has uneven stalls, under umbrellas, sheets or only their awnings', () => {
    const stalls = life([market]).stalls.filter(({ hours }) => hours);
    expect(stalls.length).toBeGreaterThan(60);
    const forms = stalls.map(({ cover }) => cover?.form);
    for (const form of ['umbrella', 'sheet', undefined])
      expect(forms.filter((one) => one === form).length).toBeGreaterThan(stalls.length / 12);
    const back = stalls.map(({ y, side }) => ((y - 1500) / perMeter) * side - WIDE / 2);
    expect(Math.min(...back)).toBeGreaterThanOrEqual(STALL_ROWS.curb - 1e-6);
    expect(Math.max(...back) - Math.min(...back)).toBeGreaterThan(0.5);
    expect(life([row]).stalls.some(({ cover, room }) => cover ?? room)).toBe(false);
  });

  it('has a stall come nearer to the curb where a wall is behind it, or lose its place', () => {
    const [stall] = life([market]).stalls.filter(({ hours }) => hours);
    const { x, y } = stall!;
    const off = () => ((stall!.y - 1500) / perMeter) * stall!.side;
    expect(closeIn(stall!, () => false)).toBe(false);
    expect([stall!.x, stall!.y]).toEqual([x, y]);
    expect(closeIn(stall!, () => !!stall!.tucked && off() < WIDE / 2 + 0.6)).toBe(true);
    expect(off()).toBeCloseTo(WIDE / 2 + MARKET_STREET.close, 5);
  });

  it('slows whoever drives there the more the fuller it is, but for a siren', () => {
    const tile = life([market]);
    const [[line, full]] = [...tile.marketLines] as unknown as [[number, { full: number }]];
    const on = { line } as Mover,
      fast = 9 * perMeter,
      pace = (m = on) => marketPace(tile, m, fast) / perMeter;
    expect(pace()).toBeCloseTo(9);
    full.full = 0.5;
    const half = pace();
    full.full = 1;
    expect(pace()).toBeCloseTo(MARKET_STREET.pace.full);
    expect(half).toBeGreaterThan(pace());
    expect(pace({ line: line + 1 } as Mover)).toBeCloseTo(9);
    // People who are only out for the evening leave more of the street, and the pack says how much.
    const [evening] = [...life([{ ...market, shoppers: { per_100m: 40, evening: { tables: [] }, stroll: { pace_mps: 2.8 } } }]).marketLines.values()]; // prettier-ignore
    tile.marketLines.set(line, { ...evening!, full: 1 });
    expect(pace()).toBeCloseTo(2.8);
    expect(pace({ line, vehicle: 'ambulance', emergency: { lights: true } } as never)).toBeCloseTo(9); // prettier-ignore
  });
});
