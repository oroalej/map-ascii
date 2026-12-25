import type { Relief } from '@atlas/shared';
import { describe, expect, it } from 'vitest';
import { POUR, pourAt, pourField, pourIn, pourWind, type PourField } from './pour';

/** A ridge of 1,500 m from north to south, in the middle of some 11 km, that falls evenly to both sides. */
const cols = 48,
  rows = 12;
const high = (col: number) => Math.max(0, 1500 - 80 * Math.abs(col - 24));
const relief: Relief = {
  bounds: [123, 13.6, 123.1, 13.62],
  cols,
  rows,
  unit: 10,
  heights: Array.from({ length: cols * rows }, (_, i) => Math.round(high(i % cols) / 10)),
};
const at = (col: number) => [123 + (0.1 * (col + 0.5)) / cols, 13.61] as const;
const [EAST, WEST] = [90, 270];
/** How much comes there on average, while its tongues come and go. */
const pours = (field: PourField, amount: number, place: readonly [number, number]) => {
  const all = Array.from({ length: 60 }, (_, i) => pourAt(relief, field, amount, place, 47 * i));
  return all.reduce((sum, one) => sum + one, 0) / all.length;
};

describe('where it pours', () => {
  const field = pourField(relief, EAST, 1000);
  it('is whole at the ridge and gone some way down the far side, with none on the near one', () => {
    const down = [24, 21, 18, 10].map((col) => pours(field, 1, at(col)));
    expect(down[0]).toBeGreaterThan(0.85);
    for (let i = 1; i < down.length; i++) expect(down[i]!).toBeLessThan(down[i - 1]!);
    expect(down.at(-1)).toBe(0);
    // Upwind of the ridge each place is the highest so far, and only that of its last few is high.
    expect(pours(field, 1, at(40))).toBe(0);
  });
  it('goes the way of the wind and down the slope', () => {
    const cell = 6 * cols + 18;
    expect(field.data[4 * cell + 2]).toBeLessThan(10);
    expect(Math.abs(field.data[4 * cell + 3]! - 128)).toBeLessThan(3);
    const back = pourField(relief, WEST, 1000);
    expect(back.data[4 * (6 * cols + 30) + 2]).toBeGreaterThan(245);
    expect(pours(back, 1, at(28))).toBeGreaterThan(0.2);
    expect(pours(back, 1, at(20))).toBeCloseTo(pours(field, 1, at(28)), 1);
  });
  it('comes less far with less of it, and needs a ridge that is high enough', () => {
    expect(pours(field, 0.4, at(21))).toBeLessThan(pours(field, 1, at(21)));
    expect(pours(field, POUR.least / 2, at(24))).toBe(0);
    expect(pours(pourField(relief, EAST, 1500 + POUR.brim), 1, at(24))).toBe(0);
    expect(pours(field, 1, [122.9, 13.61])).toBe(0);
  });
  it('comes and goes in tongues', () => {
    const reach = (clock: number) => pourAt(relief, field, 1, at(22), clock);
    const all = Array.from({ length: 60 }, (_, i) => reach(47 * i));
    expect(Math.max(...all)).toBeGreaterThan(0.6);
    expect(Math.min(...all)).toBe(0);
    // They move on slowly.
    expect(Math.abs(reach(100) - reach(101))).toBeLessThan(0.05);
  });
  it('tells which views have any', () => {
    expect(pourIn(relief, field, [...at(20), ...at(24)] as [number, number, number, number])).toBe(
      true,
    );
    expect(pourIn(relief, field, [122.8, 13.6, 122.9, 13.62])).toBe(false);
  });
});

it('takes a wind to drive it over', () => {
  expect([0, 0.3, 0.5, 0.7, 1].map(pourWind).map((v) => Math.round(v * 100) / 100)).toEqual([
    0, 0, 0.5, 1, 1,
  ]);
});
