import { describe, expect, it } from 'vitest';
import { FreeGround } from './free-ground';
import type { Point } from './occupancy';

/** A yard round (100, 100) with a wall along x = 105 that ends at y = 110, and a street at y < 90. */
const free = ({ x, y }: Point) => y > 90 && !(x > 104.4 && x < 105.6 && y < 110);
const yard = (reach = 30) => new FreeGround({ x: 100, y: 100 }, reach, 2, free);
const grown = (reach?: number) => {
  const ground = yard(reach);
  while (!ground.grow(1e4));
  return ground;
};
const length = (path: Point[]) =>
  path.slice(1).reduce((sum, p, i) => sum + Math.hypot(p.x - path[i]!.x, p.y - path[i]!.y), 0);

describe('the open ground round a place', () => {
  it('is looked at a little in each step, and comes out the same', () => {
    const ground = yard();
    let steps = 1;
    while (!ground.grow(100)) steps++;
    expect(steps).toBeGreaterThan(5);
    const whole = grown();
    for (const p of [
      { x: 80, y: 95 },
      { x: 110, y: 100 },
      { x: 100, y: 80 },
    ])
      expect(ground.way(p)).toBe(whole.way(p));
  });

  it('knows how far it is round a wall, and that nobody crosses the street', () => {
    const ground = grown();
    expect(ground.way({ x: 90, y: 100 })).toBeCloseTo(10);
    expect(ground.way({ x: 108, y: 100 })).toBeGreaterThan(20);
    expect(ground.way({ x: 100, y: 85 })).toBe(Infinity);
    expect(ground.way({ x: 100, y: 140 })).toBe(Infinity);
    expect(ground.way({ x: 500, y: 100 })).toBe(Infinity);
    expect(ground.route({ x: 100, y: 100 }, { x: 100, y: 80 })).toBeUndefined();
  });

  it('leads round the wall over free ground only, in few straight stretches', () => {
    const from = { x: 109.3, y: 99.8 },
      to = { x: 100.4, y: 100.2 };
    const path = grown().route(from, to)!;
    expect(path[0]).toEqual(from);
    expect(path.at(-1)).toEqual(to);
    expect(path.length).toBeLessThan(8);
    expect(length(path)).toBeLessThan(28);
    for (let i = 1; i < path.length; i++)
      for (let t = 0; t <= 1; t += 0.02) {
        const [a, b] = [path[i - 1]!, path[i]!];
        expect(free({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t })).toBe(true);
      }
  });

  it('leads round whoever stands in the way', () => {
    const ground = grown();
    const [from, to, other] = [
      { x: 80, y: 100 },
      { x: 95, y: 100 },
      { x: 88, y: 100 },
    ];
    const gap = (path: Point[]) => {
      let least = Infinity;
      for (let i = 1; i < path.length; i++)
        for (let t = 0; t <= 1; t += 0.02) {
          const [a, b] = [path[i - 1]!, path[i]!];
          const [x, y] = [a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t];
          least = Math.min(least, Math.hypot(x - other.x, y - other.y));
        }
      return least;
    };
    expect(gap(ground.route(from, to)!)).toBeLessThan(0.1);
    expect(gap(ground.route(from, to, [other])!)).toBeGreaterThan(1.2);
  });
});
