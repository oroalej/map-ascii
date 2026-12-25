import { expect, it } from 'vitest';
import { LEVEL, sinks, stepped, sunkOf } from './level';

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
  expect(stepped(sunkOf({ tide: 0.001 }))).toBe(stepped(sunkOf({})));
  expect(stepped(sunkOf({ river: 0.37, tide: 0.21 })) % LEVEL.step).toBe(0);
});

it('is there at once at first, and then takes its time to another level', () => {
  expect(sinks(undefined, 4.5, 0)).toBe(4.5);
  expect(sinks(4.5, 0, 1)).toBeCloseTo(4.5 - LEVEL.pace);
  expect(sinks(0, 4.5, 1)).toBeCloseTo(LEVEL.pace);
  expect(sinks(4.4, 4.5, 1)).toBe(4.5);
});
