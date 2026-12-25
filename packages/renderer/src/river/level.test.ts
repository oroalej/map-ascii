import { expect, it } from 'vitest';
import { LEVEL, sunkOf } from './level';

it('lies as far under the streets as its bridges are high, lower in the dry months and at low water', () => {
  expect(sunkOf({})).toBe(LEVEL.banks);
  expect(sunkOf({ river: -1 })).toBeGreaterThan(LEVEL.banks);
  expect(sunkOf({ river: 1 })).toBeLessThan(LEVEL.banks);
  expect(sunkOf({ tide: -0.4 })).toBeGreaterThan(sunkOf({ tide: 0.4 }));
});

it('climbs its banks in the rain, and leaves nothing of them once it stands over them', () => {
  const rises = [0, 0.3, 0.6, 1].map((swell) => sunkOf({ river: 0.5, swell }));
  expect(rises).toEqual([...rises].sort((a, b) => b - a));
  expect(rises[3]).toBeGreaterThan(1);
  const floods = [0.9, 1.1, 1.3, 1.5, 1.8].map((river) => sunkOf({ river, swell: 1, tide: 0.8 }));
  expect(floods).toEqual([...floods].sort((a, b) => b - a));
  expect(floods.slice(-2)).toEqual([0, 0]);
});

it('moves in steps, so that a slow tide redraws the map only now and then', () => {
  expect(sunkOf({ tide: 0.001 })).toBe(sunkOf({}));
  expect(sunkOf({ river: 0.37, tide: 0.21 }) % LEVEL.step).toBe(0);
});
