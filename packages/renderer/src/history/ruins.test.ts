import { pointInPolygon } from '@atlas/shared';
import { expect, it } from 'vitest';
import { brokenWalls } from './ruins';

const ring = [
  { x: 0, y: 0 },
  { x: 600, y: 0 },
  { x: 600, y: 400 },
  { x: 0, y: 400 },
  { x: 0, y: 0 },
];
const middleOf = (wall: { x: number; y: number }[]): [number, number] => [
  (wall[0]!.x + wall[2]!.x) / 2,
  (wall[0]!.y + wall[2]!.y) / 2,
];

it.each([
  ['clockwise', ring],
  ['the other way', [...ring].reverse()],
])('leaves pieces of the walls, inside the outline drawn %s, and no roof', (_, outline) => {
  const walls = brokenWalls(outline, 10, 'history/school');
  // 200 m of walls in pieces of about 6 m, some of them gone.
  expect(walls.length).toBeGreaterThan(15);
  expect(walls.length).toBeLessThan(31);
  const corners = outline.map((p): [number, number] => [p.x, p.y]);
  for (const wall of walls) expect(pointInPolygon(middleOf(wall), [corners])).toBe(true);
  const middle = walls.filter((wall) => {
    const [x, y] = middleOf(wall);
    return x > 40 && x < 560 && y > 40 && y < 360;
  });
  expect(middle).toEqual([]);
});

it('leaves the same pieces each time, and others of another building', () => {
  expect(brokenWalls(ring, 10, 'a')).toEqual(brokenWalls(ring, 10, 'a'));
  expect(brokenWalls(ring, 10, 'a')).not.toEqual(brokenWalls(ring, 10, 'b'));
});
