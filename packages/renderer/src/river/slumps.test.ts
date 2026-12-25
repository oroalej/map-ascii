import { expect, it } from 'vitest';
import { BANK_KIND, BANK_STRIDE, BankKind } from '../life/river-look';
import type { LngLatBounds } from '../life/procession';
import type { LifeTile } from '../life/simulate';
import { EXTENT, metersPerUnit } from '../raster/tile-space';
import type { Pen } from '../touch/touches';
import { cutsOf, drawSlump, SLUMPS, Slumps, type Slump } from './slumps';

const tile = { z: 16, x: 55188, y: 30275 };
const unit = 1 / metersPerUnit(tile);
const WORLD: LngLatBounds = [-180, -90, 180, 90];
const seen = { bounds: WORLD, wide: 0.6 };
/** A tile with a bank that runs east, the river south of it, and all of it of one kind. */
function bank(kind: number): LifeTile {
  const banks = new Float32Array(40 * BANK_STRIDE);
  for (let i = 0; i < 40; i++) {
    const [x, y] = [400 + i * 6 * unit, EXTENT / 2];
    banks.set([x, y, x, y + 5 * unit, x, y - 3 * unit], i * BANK_STRIDE);
    banks[i * BANK_STRIDE + BANK_KIND] = kind;
  }
  return { key: 'bank', tile, life: { banks } } as unknown as LifeTile;
}
const run = (slumps: Slumps, from: number, seconds: number, high: number, river = 1) => {
  const gone: Slump[] = [];
  for (let t = 0; t < seconds; t += 0.25) {
    const one = slumps.step(from + t, 0.25, high, river, seen);
    if (one) gone.push(one);
  }
  return gone;
};

it('knows the steep cuts alone, and where the water is from there', () => {
  expect(cutsOf(bank(BankKind.grass))).toEqual([]);
  const cuts = cutsOf(bank(BankKind.cut));
  expect(cuts).toHaveLength(40);
  expect(cuts[0]!.south).toBeCloseTo(1);
  expect(cuts[0]!.high).toBeCloseTo(3, 1);
});

it('lets a piece go now and then once the water has soaked them, each at a place of its own', () => {
  const slumps = new Slumps();
  slumps.update([bank(BankKind.cut)]);
  expect(run(slumps, 0, 120, 0)).toEqual([]);
  const gone = run(slumps, 200, 200, 1);
  expect(gone.length).toBeGreaterThan(2);
  expect(gone.length).toBeLessThanOrEqual(SLUMPS.most);
  expect(new Set(gone.map(({ seed }) => seed)).size).toBe(gone.length);
  expect(slumps.touches(400, seen)).toHaveLength(2 * gone.length);
  // From afar there is nothing to see, and in the end nothing at all.
  expect(slumps.touches(400, { ...seen, wide: 4 })).toEqual([]);
  run(slumps, 400, SLUMPS.dries + SLUMPS.closes + 5, 0);
  expect(slumps.touches(400 + SLUMPS.dries + SLUMPS.closes, seen)).toEqual([]);
});

it('hides them while the river stands on its banks, and has none where nothing is cut', () => {
  const [over, grass] = [new Slumps(), new Slumps()];
  over.update([bank(BankKind.cut)]);
  grass.update([bank(BankKind.grass)]);
  expect(run(over, 0, 200, 1, SLUMPS.over + 0.2)).toEqual([]);
  expect(run(grass, 0, 200, 1)).toEqual([]);
});

it('bites into the land, leaves clods in the water, and closes again', () => {
  const slump: Slump = { ...cutsOf(bank(BankKind.cut))[3]!, born: 0, wide: 8, deep: 2.6 };
  const drawn = (age: number, wet: boolean) => {
    const marks: { row: number; glyph: string }[] = [];
    const pen = { wide: 0.5, tall: 0.9, mark: (glyph: string, _: number, row: number) => marks.push({ row, glyph }) }; // prettier-ignore
    drawSlump(pen as unknown as Pen, slump, age, wet);
    return marks;
  };
  const bite = drawn(5, false);
  expect(bite.length).toBeGreaterThan(20);
  // South of the bank is the river.
  expect(Math.max(...bite.map(({ row }) => row))).toBeLessThanOrEqual(0);
  expect(Math.min(...drawn(5, true).map(({ row }) => row))).toBeGreaterThanOrEqual(0);
  expect(drawn(SLUMPS.closes - 1, false).length).toBeLessThan(bite.length / 4);
  expect(drawn(SLUMPS.heap + 1, true).length).toBeLessThan(drawn(5, true).length / 3);
});

it('knows for the legend whether there is a bank in the view', () => {
  const slumps = new Slumps();
  expect(slumps.banked(WORLD)).toBe(false);
  slumps.update([bank(BankKind.grass)]);
  expect(slumps.banked(WORLD)).toBe(true);
  expect(slumps.banked([0, 0, 1, 1])).toBe(false);
});
