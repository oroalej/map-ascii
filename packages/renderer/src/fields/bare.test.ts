import { expect, it } from 'vitest';
import { HERE } from '../wildlife/frog-testing';
import { BareLand } from './bare';
import { Look } from './farms';
import { LAND } from './land';
import { OPEN } from './lay';
import { CROPS, farmsOn, ground } from './testing';

const land = new BareLand(CROPS, [HERE[0] - 0.1, HERE[1] - 0.1, HERE[0] + 0.1, HERE[1] + 0.1]);

it('has the farms as they are drawn: bare where nothing stands and nobody works', () => {
  let bare = 0;
  for (const dayOfYear of [20, 150, 290]) {
    const farms = farmsOn(dayOfYear);
    const crops = land.on({ year: 2026, dayOfYear });
    for (let i = -8; i < 8; i++)
      for (let j = -8; j < 8; j++)
        for (const half of [0, 1] as const) {
          const farm = farms.at([OPEN, i, j], half);
          const { look, job } = farm;
          const free = !job && [Look.dry, Look.stubble, Look.trash].some((one) => one === look);
          bare += +free;
          // Near its corners as in its middle.
          for (const [along, across] of [
            [0.5, 0.5],
            [0.04, 0.08],
            [0.96, 0.92],
          ] as const) {
            const place = ground.mapIn(farm, [LAND.block * along, LAND.deep * across]);
            expect(crops.at(place), `${look} ${job}`).toBe(!free);
          }
        }
  }
  // Some of the plain at any time of the year, and never most of it.
  expect(bare / (3 * 512)).toBeGreaterThan(0.1);
  expect(bare / (3 * 512)).toBeLessThan(0.5);
});

it('looks again on another day, and is the same all through one', () => {
  const day = land.on({ year: 2026, dayOfYear: 40 });
  expect(land.on({ year: 2026, dayOfYear: 40 })).toBe(day);
  expect(land.on({ year: 2026, dayOfYear: 41 }).key).not.toBe(day.key);
  expect(land.on({ year: 2025, dayOfYear: 41 }).key).not.toBe(land.on({ year: 2026, dayOfYear: 41 }).key); // prettier-ignore
});
