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
  expect(gzipSync(JSON.stringify(grounds)).length).toBeLessThan(16 * 1024);
  const [course] = grounds.courses;
  // What its owner says of it (packages/content/cities/naga/grounds).
  expect(course!.holes.map(({ par }) => par)).toEqual([4, 3, 4, 5, 4, 3, 5, 4, 4]);
  expect(course!.trees.length).toBeGreaterThan(50);
  expect(course!.bunkers.length).toBeGreaterThan(9);
  expect(grounds.ponds.length).toBeGreaterThan(5);
});

it('ships the street that is rebuilt with what comes in from the sides and its room', () => {
  if (!isGrounds(grounds)) throw new Error('not grounds');
  const [street] = grounds.streets!;
  expect(street!.wide).toBe(12);
  expect(street!.mouths.length).toBeGreaterThan(8);
  const many = Math.ceil(807 / street!.every);
  expect(street!.room.map((side) => side.length)).toEqual([many, many]);
  const paved = grounds.roads!.filter(({ paving }) => paving);
  expect(paved).toHaveLength(1);
  expect(paved[0]!.instead).toHaveLength(1);
});
