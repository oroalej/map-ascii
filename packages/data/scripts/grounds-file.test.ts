import { gzipSync } from 'node:zlib';
import { expect, it } from 'vitest';
import { isGrounds } from '@atlas/shared';

const generated = import.meta.glob('../../../apps/web/public/tiles/naga.grounds.json', {
  eager: true,
  import: 'default',
});
const [grounds] = Object.values(generated);

it('ships the nine holes of the golf course and the ponds, in a small file', () => {
  if (!isGrounds(grounds)) throw new Error('not grounds');
  expect(gzipSync(JSON.stringify(grounds)).length).toBeLessThan(8 * 1024);
  const [course] = grounds.courses;
  // What its owner says of it (packages/content/cities/naga/grounds).
  expect(course!.holes.map(({ par }) => par)).toEqual([4, 3, 4, 5, 4, 3, 5, 4, 4]);
  expect(course!.trees.length).toBeGreaterThan(50);
  expect(course!.bunkers.length).toBeGreaterThan(9);
  expect(grounds.ponds.length).toBeGreaterThan(5);
});

it('ships the hot springs: hot pools and a cold one', () => {
  if (!isGrounds(grounds)) throw new Error('not grounds');
  const [springs] = grounds.springs!;
  const heats = springs!.pools.map(({ heat }) => heat);
  // Four warm ones of 25 to 39 °C and the cold water across the stream (the pack's sources).
  expect(heats.filter((heat) => heat > 26)).toHaveLength(4);
  expect([Math.min(...heats), Math.max(...heats)]).toEqual([25, 39]);
});
