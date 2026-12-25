import { expect, it } from 'vitest';
import { CLEARING, floorUniforms, woodsAt, woodsStand } from './woods';
import type { Meters } from './sky';

const PLACES = Array.from({ length: 6400 }, (_, i): Meters => [(i % 80) * 7, Math.floor(i / 80) * 7]); // prettier-ignore

it('has dense and thin patches and some clearings in a wood', () => {
  const thick = PLACES.map(woodsAt);
  expect(Math.min(...thick)).toBeLessThan(0.05);
  expect(Math.max(...thick)).toBeGreaterThan(0.95);
  const share = (is: (at: Meters) => boolean) => PLACES.filter(is).length / PLACES.length;
  const bare = share((at) => woodsStand(at) < 0.1);
  expect(bare).toBeGreaterThan(0.04);
  expect(bare).toBeLessThan(0.25);
  expect(share((at) => woodsStand(at) === 1)).toBeGreaterThan(0.35);
  for (const at of PLACES.slice(0, 200))
    if (woodsAt(at) <= CLEARING[0]) expect(woodsStand(at)).toBe(0);
});

it('changes slowly from one step to the next', () => {
  for (const [x, y] of PLACES.slice(0, 400))
    expect(Math.abs(woodsStand([x, y]) - woodsStand([x + 0.5, y]))).toBeLessThan(0.35);
});

it('has some dry leaves on its floor where the pack says nothing', () => {
  expect(floorUniforms().u_fallen).toBeGreaterThan(0);
  expect(floorUniforms({ fallen: 0.9 } as never)).toEqual({ u_fallen: 0.9 });
});
