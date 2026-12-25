import { expect, it } from 'vitest';
import { sample } from '../life/exhaust';
import {
  apart,
  alongFarm,
  crossed,
  farmShape,
  inFarm,
  LAND,
  meet,
  ofFarm,
  uncrossed,
  type FarmShape,
  type Spot,
} from './land';
import { OPEN } from './lay';
import { bent, ground } from './testing';

/** So many places up to `far` m from the anchor, and dice for more. */
const dice = (i: number, tag: number) => sample(4711, i, tag);
const places = (many: number, far: number): Spot[] =>
  Array.from({ length: many }, (_, i) => [(dice(i, 1) * 2 - 1) * far, (dice(i, 2) * 2 - 1) * far]);
/** The farms along the bent road and creek, on both of their sides. */
const BENT = bent.lay
  .blocks([9000, 9000, 11_500, 11_000])
  .filter(([strip]) => strip !== OPEN)
  .flatMap((block) => ([0, 1] as const).map((half) => farmShape(bent.lay, block, half)));
const apartM = (a: Spot, b: Spot) => Math.hypot(a[0] - b[0], a[1] - b[1]);
/** Farms on both sides of the anchor. */
const FARMS: FarmShape[] = [];
for (let i = -12; i < 12; i++)
  for (let j = -12; j < 12; j++)
    for (const half of [0, 1] as const) FARMS.push(farmShape(ground.lay, [OPEN, i, j], half));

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
  const [i0, j0] = [3, -7];
  const turned = FARMS.filter((farm) => farm.turned).length / FARMS.length;
  expect(turned).toBeGreaterThan(0.4);
  expect(turned).toBeLessThan(0.6);
  for (const turned of [false, true]) {
    const farms = ([0, 1] as const).map((half) => ({
      ...farmShape(ground.lay, [OPEN, i0, j0], half),
      turned,
    }));
    for (let i = 0; i < 300; i++) {
      const at: Spot = [(i0 + dice(i, 3)) * LAND.block, (j0 + dice(i, 4)) * LAND.block];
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
    const there = ofFarm(farm, ground.meters(ground.mapIn(farm, at)));
    expect(apartM(there, at)).toBeLessThan(0.01);
  }
  for (const at of places(50, 5000))
    expect(apartM(ground.meters(ground.lngLat(at)), at)).toBeLessThan(0.001);
});

it('cuts a farm the same way every time, and no two alike', () => {
  const [one, other] = [
    farmShape(ground.lay, [OPEN, -4, 9], 1),
    farmShape(ground.lay, [OPEN, -4, 9], 0),
  ];
  expect(farmShape(ground.lay, [OPEN, -4, 9], 1)).toEqual(one);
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
            const at = apart(farmShape(ground.lay, [OPEN, i0 + i, j0 + j], half), set);
            expect(at).toBeGreaterThanOrEqual(0);
            expect(at).toBeLessThan(1);
            tenths[Math.floor(at * 10)]!++;
          }
      expect(Math.min(...tenths), `${set} ${i0}`).toBeGreaterThanOrEqual(2);
      expect(Math.max(...tenths), `${set} ${i0}`).toBeLessThanOrEqual(8);
    }
});

it('bends a farm with the road it lies by, and finds every place of it again', () => {
  expect(BENT.length).toBeGreaterThan(200);
  let checked = 0;
  for (const [i, farm] of BENT.entries()) {
    const at: Spot = [dice(i, 5) * LAND.block, dice(i, 6) * LAND.deep];
    const there = inFarm(farm, at);
    expect(meet(farm.box, [...there, ...there])).toBe(true);
    // Only where it is the nearest line's: past the middle of a bend its blocks fold over each other.
    const strip = bent.lay.find(...there);
    if (strip?.strip !== farm.block[0]) continue;
    if (String(bent.lay.blockOf(strip)) !== String(farm.block)) continue;
    // Right by the middle of a bend's circle a step is next to nothing on the ground.
    if (bent.lay.place(strip.strip, strip.u, strip.v).stretch < 0.25) continue;
    checked++;
    expect(apartM(ofFarm(farm, there), at)).toBeLessThan(0.01);
    expect(apartM(bent.meters(bent.mapIn(farm, at)), there)).toBeLessThan(0.001);
  }
  expect(checked).toBeGreaterThan(150);
});

it('goes on straight outside of a farm, so whoever leaves it walks in a line', () => {
  for (const farm of BENT.slice(0, 60)) {
    const [a, b, c] = [2, 12, 22].map((past) => inFarm(farm, [LAND.block + past, 10]));
    expect(apartM(a!, b!)).toBeCloseTo(10, 6);
    expect(apartM(a!, c!)).toBeCloseTo(20, 6);
    // And not with a jump at its edge.
    const [inner, outer] = [-0.01, 0.01].map((past) => inFarm(farm, [LAND.block + past, 10]));
    expect(apartM(inner!, outer!)).toBeLessThan(0.1);
  }
});

it('turns a way on the ground into the one a farm has it, and back', () => {
  for (const [i, farm] of BENT.slice(0, 80).entries()) {
    const way: Spot = [dice(i, 7) - 0.5, dice(i, 8) - 0.5];
    expect(apartM(uncrossed(farm, crossed(farm, way)), way)).toBeLessThan(1e-9);
    const along = alongFarm(farm);
    expect(Math.hypot(...along)).toBeCloseTo(1, 9);
    expect(crossed(farm, along)[0]).toBeCloseTo(1, 9);
    expect(farm.down).toBe(Math.abs(along[1]) > Math.abs(along[0]));
  }
});

it('has a hut on some farms, on a plot at one of the corners', () => {
  const homes = [...FARMS, ...BENT].filter(({ home }) => home);
  const share = homes.length / (FARMS.length + BENT.length);
  expect(share).toBeGreaterThan(0.15);
  expect(share).toBeLessThan(0.25);
  for (const { home, plots } of homes) {
    expect(plots).toContain(home);
    expect(home!.col).not.toBe(1);
  }
  expect(new Set(homes.map(({ home }) => `${home!.row}${home!.col}`)).size).toBe(4);
});
