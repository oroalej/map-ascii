import { expect, it } from 'vitest';
import { letters } from '../shaders/drawings';
import { DROPS, dropAt, eachOfRing, LEAPS, leapAt, ringGlsl, ringPart, RINGS } from './rings';

/** A ring as it shows, row by row. */
const drawn = (radius: number, columns: number, rows: number) =>
  Array.from({ length: 2 * rows + 1 }, (_, y) =>
    Array.from(
      { length: 2 * columns + 1 },
      (_, x) => ringPart(x - columns, y - rows, radius) ?? ' ',
    ).join(''),
  );
const PLACES = Array.from({ length: 64 * 64 }, (_, i) => [(i % 64) - 32, (i >> 6) - 32] as const);

it('opens a ring from a dot through whole characters', () => {
  expect(drawn(0.1, 2, 1)).toEqual(['     ', '  .  ', '     ']);
  expect(drawn(0.4, 2, 1)).toEqual(['     ', '  o  ', '     ']);
  expect(drawn(1, 2, 1)).toEqual(['     ', ' ( ) ', '     ']);
  expect(drawn(2, 2, 1)).toEqual([' .-. ', '(   )', " '-' "]);
  // Inside a narrow one is its own hollow, inside a wide one what it opened over.
  expect(ringPart(0, 0, 1)).toBe(' ');
  expect(ringPart(0, 0, 2)).toBeNull();
});

it('goes over all of a ring, as far on one side as on the other', () => {
  for (const radius of [0.4, 1, 2, 3.6, 6]) {
    const all = new Map<string, string>();
    eachOfRing(radius, (part, dx, dy) => all.set(`${dx},${dy}`, part));
    expect(all.size).toBeGreaterThan(0);
    for (const at of all.keys()) {
      const [dx, dy] = at.split(',').map(Number) as [number, number];
      expect(all.has(`${-dx},${dy}`) && all.has(`${dx},${-dy}`), `${radius}: ${at}`).toBe(true);
    }
  }
});

it('lands drops here and there, more of them the harder it rains, and none in the dry', () => {
  const blocks = PLACES.filter(([x, y]) => (x & 7) === 0 && (y & 3) === 0);
  const falling = (rain: number) => blocks.filter((at) => dropAt(at, 4, rain)).length;
  expect(falling(0)).toBe(0);
  expect(falling(0.3)).toBeGreaterThan(0);
  expect(falling(1)).toBeGreaterThan(2 * falling(0.3));
  expect(falling(1)).toBeLessThan(blocks.length);
  // At any moment most of a street has no splash on it.
  const splashing = PLACES.filter((at) => {
    const drop = dropAt(at, 4, 1);
    return drop && drop.age < DROPS.splash && ringPart(drop.dx, drop.dy, drop.age * RINGS.drop);
  });
  expect(splashing.length).toBeGreaterThan(0);
  expect(splashing.length).toBeLessThan(0.03 * PLACES.length);
});

it('keeps every ring within the characters that know of it, and never twice in one place', () => {
  const wide = { drop: Math.ceil(DROPS.ring * RINGS.drop), fish: LEAPS.ring * RINGS.fish };
  const seen = new Set<string>();
  for (let turn = 0; turn < 12; turn++) {
    const drop = dropAt([3, 1], turn * DROPS.period, 9)!;
    const leap = leapAt([3, 1], turn * LEAPS.period);
    const [x, y] = [3 - drop.dx, 1 - drop.dy];
    seen.add(`${x},${y}`);
    expect(x - wide.drop).toBeGreaterThanOrEqual(-1);
    expect(x + wide.drop).toBeLessThanOrEqual(8);
    expect([1, 2]).toContain(y);
    expect(3 - leap.dx - wide.fish).toBeGreaterThan(0);
    expect(3 - leap.dx + wide.fish).toBeLessThan(32);
    expect(1 - leap.dy - wide.fish / RINGS.aspect).toBeGreaterThan(0);
    expect(1 - leap.dy + wide.fish / RINGS.aspect).toBeLessThan(16);
  }
  expect(seen.size).toBeGreaterThan(3);
});

it('is one place in time for a whole block, wherever on the ground it is', () => {
  for (const x of [-4096, -8, 0, 4000]) {
    const [left, right] = [dropAt([x, 0], 7.3, 9)!, dropAt([x + 7, 3], 7.3, 9)!];
    expect(right.age).toBe(left.age);
    expect(right.dx - left.dx).toBe(7);
    expect(right.dy - left.dy).toBe(3);
  }
});

it('says the same in the shaders, in characters the map can print', () => {
  const source = letters(ringGlsl);
  expect(source).not.toMatch(/undefined|NaN|'/);
  expect(source).toContain(`vec2(1.0, ${RINGS.aspect})`);
  expect(source).toContain(`ivec2(${DROPS.block.join(', ')}), ${DROPS.period}`);
  expect(source).toContain(`ivec2(${LEAPS.block.join(', ')}), ${LEAPS.period}.0`);
});
