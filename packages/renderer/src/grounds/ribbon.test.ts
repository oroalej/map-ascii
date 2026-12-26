import { expect, it } from 'vitest';
import { Way } from '../fields/way';
import { Ribbon } from './ribbon';

it('lies along a road round its bends, and knows how far along and aside each corner is', () => {
  const way = new Way([[0, 0], [100, 0], [100, 60]]); // prettier-ignore
  const { corners } = new Ribbon(way, 5, (along) => [along < 48 ? 1 : 2, 3]);
  const all = Array.from({ length: corners.length / 6 }, (_, i) => [...corners.slice(i * 6, i * 6 + 6)]); // prettier-ignore
  expect(all.length % 6).toBe(0);
  for (const [x, y, along, aside, left, right] of all) {
    expect(Math.abs(aside!)).toBe(5);
    // To its right is down on a map whose y goes down.
    if (along! < 99) expect([x, y]).toEqual([along, aside]);
    if (along! > 101) expect(x).toBeCloseTo(100 - aside!, 3);
    if (along! < 24) expect(left).toBe(1);
    if (along! > 72) expect(left).toBe(2);
    expect(right).toBe(3);
  }
  // Its corner lies halfway between both ways.
  const [bx, by] = all.find(([, , along, aside]) => along === 100 && aside === 5)!;
  expect(100 - bx!).toBeCloseTo(by!, 3);
  expect(Math.max(...all.map(([, , along]) => along!))).toBeCloseTo(160, 3);
});
