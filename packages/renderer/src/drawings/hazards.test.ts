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
  expect(by({ time: 0.4 }).map(({ glyph }) => glyph)).not.toEqual(by({}).map(({ glyph }) => glyph));
});
