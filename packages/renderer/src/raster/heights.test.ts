import { expect, it } from 'vitest';
import type { TileFeatureLike } from './geometry';
import { withHeights } from './heights';

it('gives the buildings that somebody counted the floors of their real height, and no other', () => {
  const ids = ['osm:way/1', 'osm:way/2'];
  const buildings = {
    extent: 4096,
    length: ids.length,
    feature: (i: number): TileFeatureLike => ({
      type: 3,
      properties: { id: ids[i]!, class: 'building', height: 2.5 },
      loadGeometry: () => [],
    }),
  };
  const now = withHeights({ buildings }, new Map([['osm:way/2', 16]])).buildings!;
  expect(now).toMatchObject({ extent: 4096, length: 2 });
  expect(ids.map((_, i) => now.feature(i).properties.height)).toEqual([2.5, 16]);
});
