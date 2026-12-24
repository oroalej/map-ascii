import { expect, it } from 'vitest';
import { sample } from '../life/exhaust';
import { SKY } from '../life/sky';
import {
  apart,
  farmShape,
  fromLand,
  inFarm,
  LAND,
  ofFarm,
  toLand,
  type FarmShape,
  type Spot,
} from './land';
import { ground } from './testing';

/** So many places up to `far` m from the anchor, and dice for more. */
const dice = (i: number, tag: number) => sample(4711, i, tag);
const places = (many: number, far: number): Spot[] =>
  Array.from({ length: many }, (_, i) => [(dice(i, 1) * 2 - 1) * far, (dice(i, 2) * 2 - 1) * far]);
const apartM = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Farms on both sides of the anchor. */
const FARMS: FarmShape[] = [];
for (let i = -12; i < 12; i++)
  for (let j = -12; j < 12; j++) FARMS.push(farmShape([i, j], 0), farmShape([i, j], 1));

it('finds the way from the ground to the land and back to the centimeter, far out too', () => {
  for (const at of places(2000, 20_000)) {
    expect(apartM(fromLand(toLand(at)), at)).toBeLessThan(0.01);
    expect(apartM(toLand(fromLand(at)), at)).toBeLessThan(0.01);
    // Never far from each other, or whoever looks for the farms in view would miss some.
    expect(apartM(toLand(at), at)).toBeLessThanOrEqual(LAND.sway * Math.SQRT2);
  }
});

it('goes on where the sky wraps round: whole blocks, and the same sway', () => {
  expect(LAND.block * LAND.around).toBeCloseTo(SKY.wrap, 9);
  expect(LAND.deep * 2).toBe(LAND.block);
  for (const [x, y] of places(200, 5000)) {
    const [u, v] = toLand([x, y]);
    for (const [i, j] of [
      [1, 0],
      [0, -1],
      [-2, 3],
    ] as const) {
      const [along, down] = toLand([x + i * SKY.wrap, y + j * SKY.wrap]);
      expect(along - i * SKY.wrap).toBeCloseTo(u, 6);
      expect(down - j * SKY.wrap).toBeCloseTo(v, 6);
    }
  }
});

it('lays six plots over a farm, each place of it in one of them', () => {
  for (const { plots, border, cuts } of FARMS) {
    expect(plots.map(({ row, col }) => row * 3 + col)).toEqual([0, 1, 2, 3, 4, 5]);
    const area = plots.reduce((sum, { size }) => sum + size[0] * size[1], 0);
    expect(area).toBeCloseTo(LAND.block * LAND.deep, 6);
    // Each starts where the last one ends.
    for (const { row, col, at, size, own } of plots) {
      expect(at[0]).toBe(col ? cuts[row]![col - 1] : 0);
      expect(at[1]).toBe(row ? border : 0);
      expect(at[0] + size[0]).toBeCloseTo([...cuts[row]!, LAND.block][col]!, 9);
      expect(at[1] + size[1]).toBeCloseTo(row ? LAND.deep : border, 9);
      expect(Math.min(...size)).toBeGreaterThan(15);
      expect(own).toBeGreaterThanOrEqual(0);
      expect(own).toBeLessThan(1);
    }
    // To the half meter, which is as fine as the ground's texture has them.
    for (const meters of [border, ...cuts.flat()]) expect(Number.isInteger(meters * 2)).toBe(true);
  }
});

it('has both farms of a block cover it, whichever way they run', () => {
  const block = farmShape([3, -7], 0).block;
  const turned = FARMS.filter((farm) => farm.turned).length / FARMS.length;
  expect(turned).toBeGreaterThan(0.4);
  expect(turned).toBeLessThan(0.6);
  for (const turned of [false, true]) {
    const farms = ([0, 1] as const).map((half) => ({ ...farmShape(block, half), turned }));
    for (let i = 0; i < 300; i++) {
      const at: Spot = [(block[0] + dice(i, 3)) * LAND.block, (block[1] + dice(i, 4)) * LAND.block];
      const inside = farms.filter((farm) => {
        const [along, across] = ofFarm(farm, at);
        return along >= 0 && along < LAND.block && across >= 0 && across < LAND.deep;
      });
      expect(inside).toHaveLength(1);
      expect(apartM(inFarm(inside[0]!, ofFarm(inside[0]!, at)), at)).toBeLessThan(1e-6);
    }
  }
});

it('finds a place of a farm again after a way over the map', () => {
  for (const [i, farm] of FARMS.entries()) {
    const at: Spot = [dice(i, 5) * LAND.block, dice(i, 6) * LAND.deep];
    const there = ofFarm(farm, ground.land(ground.mapIn(farm, at)));
    expect(apartM(there, at)).toBeLessThan(0.01);
  }
  for (const at of places(50, 5000))
    expect(apartM(ground.meters(ground.lngLat(at)), at)).toBeLessThan(0.001);
});

it('cuts a farm the same way every time, and no two alike', () => {
  const [one, other] = [farmShape([-4, 9], 1), farmShape([-4, 9], 0)];
  expect(farmShape([-4, 9], 1)).toEqual(one);
  // They share a block, and so the way they run.
  expect(other.turned).toBe(one.turned);
  expect(other.seed).not.toBe(one.seed);
  const cut = FARMS.map(({ border, cuts }) => `${border} ${cuts.join(' ')}`);
  expect(new Set(cut).size).toBeGreaterThan(FARMS.length * 0.95);
});

it('rolls dice for a farm that spread evenly over any few of them', () => {
  for (const set of [0, 1] as const)
    for (const [i0, j0] of [
      [0, 0],
      [-300, 41],
      [1234, -987],
    ] as const) {
      // Of 50 farms side by side as many have each tenth of the dice, give or take three.
      const tenths = Array<number>(10).fill(0);
      for (let i = 0; i < 5; i++)
        for (let j = 0; j < 5; j++)
          for (const half of [0, 1] as const) {
            const at = apart(farmShape([i0 + i, j0 + j], half), set);
            expect(at).toBeGreaterThanOrEqual(0);
            expect(at).toBeLessThan(1);
            tenths[Math.floor(at * 10)]!++;
          }
      expect(Math.min(...tenths), `${set} ${i0}`).toBeGreaterThanOrEqual(2);
      expect(Math.max(...tenths), `${set} ${i0}`).toBeLessThanOrEqual(8);
    }
});
