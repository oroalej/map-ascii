import { expect, it } from 'vitest';
import { EffectClocks } from './effect-clocks';

const pack = (clocks: EffectClocks, ...pools: [cell: number, token: number][]) => {
  clocks.begin();
  for (const [cell, token] of pools) clocks.pool(cell, token);
  clocks.finish();
};

it('keeps winning tokens, and clears only the cells they left', () => {
  const clocks = new EffectClocks(4);
  pack(clocks, [1, 5]);
  expect([...clocks.values]).toEqual([-1, 5, -1, -1]);
  const { revision } = clocks;
  pack(clocks, [1, 5]);
  expect(clocks.revision).toBe(revision);
  // The final ordinary winner replaces an inspected pool.
  pack(clocks, [1, 8], [1, -1], [2, 4.25]);
  expect([...clocks.values]).toEqual([-1, -1, 4.25, -1]);
  expect(clocks.active).toBe(true);
  pack(clocks);
  expect([...clocks.values]).toEqual([-1, -1, -1, -1]);
  expect(clocks.active).toBe(false);
});

it('compares final float tokens instead of intermediate winners or double precision inputs', () => {
  const clocks = new EffectClocks(2);
  const token = 1 / 3;
  pack(clocks, [0, token]);
  const { revision } = clocks;
  pack(clocks, [0, 8], [0, token]);
  expect(clocks.revision).toBe(revision);
});
