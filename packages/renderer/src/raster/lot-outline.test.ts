import { expect, it } from 'vitest';
import { stretchesInside } from './lot-outline';

const p = (x: number, y: number) => ({ x, y });
const square = (x: number, y: number, size: number) => [
  ...[p(x, y), p(x + size, y), p(x + size, y + size), p(x, y + size), p(x, y)],
];

const inside = (...args: Parameters<typeof stretchesInside>) =>
  stretchesInside(...args).map((stretch) => stretch.map(Math.round));

it('finds the stretches of a line inside an outline, but for its holes', () => {
  const lot = [square(10, 0, 100), square(40, 40, 20)];
  expect(inside([p(0, 20), p(60, 20), p(200, 20)], lot)).toEqual([[10, 110]]);
  expect(inside([p(0, 50), p(200, 50)], lot)).toEqual([
    [10, 40],
    [60, 110],
  ]);
  expect(inside([p(0, 50), p(200, 50)], lot, 20)).toEqual([[10, 110]]);
  expect(inside([p(0, 150), p(200, 150)], lot)).toEqual([]);
});

it('counts along the whole line, past points it repeats', () => {
  const lot = [square(0, 0, 100)];
  expect(inside([p(-50, 10), p(-20, 10), p(-20, 10), p(50, 10), p(50, 40)], lot)).toEqual([
    [50, 130],
  ]);
});
