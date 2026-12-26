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
