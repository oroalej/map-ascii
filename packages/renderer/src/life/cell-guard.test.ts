import { expect, it } from 'vitest';
import { lngLatToTile } from '../raster/tile-space';
import { makeCellGuard } from './cell-guard';
import type { VisibleAgent } from './simulate';

it('lets whoever works on the street be on the road, where others may not', () => {
  const tile = { z: 16, x: 55225, y: 30271 };
  const all = { hits: () => true };
  const guard = makeCellGuard(
    { tile, perMeter: 10 },
    { roads: all, forbidden: all },
    all,
    (lng, lat) => {
      const { x, y } = lngLatToTile(tile, lng, lat);
      return [x / 10, y / 10];
    },
  );
  const allows = (over: Partial<VisibleAgent>) =>
    guard({ kind: 'person', lng: 0, lat: 0, flap: 0, ...over }, 3, 3);
  expect(allows({})).toBe(false);
  const crew = { figure: 'adult', kind: 'crew', paint: 0, flap: 0, lateral: 0, back: 0 } as const;
  expect(allows({ people: [crew] })).toBe(true);
  expect(allows({ people: [{ ...crew, kind: undefined }] })).toBe(false);
  expect(allows({ people: [{ ...crew, kind: 'firefighter' }] })).toBe(true);
  expect(allows({ work: 'bucket' })).toBe(true);
  expect(allows({ bag: true })).toBe(true);
  expect(allows({ prop: 'works', works: { kind: 'pit', length: 3, width: 2 } })).toBe(true);
});
