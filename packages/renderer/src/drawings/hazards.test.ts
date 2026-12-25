import { expect, it } from 'vitest';
import { HAZARD_LIGHT, hazardGlints } from './hazards';

const car = { length: 4.4, width: 1.8 };
const look = { size: 1, night: true, time: 0 };

it('lights the water at each of the four corners, outside of the car', () => {
  // It faces right, two columns and one row for a meter.
  const glints = hazardGlints(car, [2, 0], [0, 1], look);
  expect(glints).toHaveLength(4 * HAZARD_LIGHT.night.length);
  for (const { down } of glints) expect(Math.abs(down)).toBeGreaterThan(car.width / 2);
  for (const [right, below] of [
    [1, 1],
    [1, -1],
    [-1, 1],
    [-1, -1],
  ] as const)
    // prettier-ignore
    expect(glints.filter((g) => g.across * right > 0 && g.down * below > 0)).toHaveLength(HAZARD_LIGHT.night.length);
});

it('has less of it by day, and none where there is no room', () => {
  const by = (more: object) => hazardGlints(car, [2, 0], [0, 1], { ...look, ...more });
  expect(by({ night: false }).length).toBeLessThan(by({}).length);
  expect(by({ size: 3 })).toEqual([]);
});

it('moves on the water, each glint at a time of its own', () => {
  const at = (time: number) => hazardGlints(car, [2, 0], [0, 1], { ...look, time }).map(({ glyph }) => glyph); // prettier-ignore
  let most = 0;
  const turns = at(0).map(() => 0);
  for (let i = 1; i <= 60; i++) {
    const [was, is] = [at((i - 1) / 30), at(i / 30)];
    const turned = is.map((glyph, k) => +(glyph !== was[k]));
    turned.forEach((one, k) => (turns[k]! += one));
    most = Math.max(most, turned.filter(Boolean).length);
  }
  expect(Math.min(...turns)).toBeGreaterThan(3);
  expect(Math.max(...turns)).toBeLessThan(7);
  expect(most).toBeLessThan(at(0).length / 3);
});
