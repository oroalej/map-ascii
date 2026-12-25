import { expect, it } from 'vitest';
import { rainFall, reached, reachedGlsl, SHELTER } from './shelter';
import { scalarGlsl } from './testing/scalar-glsl';

const DEPTHS = Array.from({ length: 21 }, (_, i) => i / 20);

it('reaches the open ground at once, and the deepest shelter last', () => {
  expect(DEPTHS.map((deep) => reached(deep, 0))).toEqual([1, ...Array<number>(20).fill(0)]);
  expect(DEPTHS.every((deep) => reached(deep, 1) === 1)).toBe(true);
  for (const under of [0.2, 0.5, 0.8]) {
    const wet = DEPTHS.map((deep) => reached(deep, under));
    // From the rim in, and there is always some of each.
    expect(wet).toEqual([...wet].sort((a, b) => b - a));
    expect(wet.at(-1)).toBeLessThan(1);
    expect(wet[1]).toBeGreaterThan(0);
  }
});

it('says the same in the shaders', () => {
  const twin = scalarGlsl(reachedGlsl).reached!;
  for (const deep of DEPTHS)
    for (const under of [0, 0.1, 0.45, 0.9, 1])
      expect(twin(deep, under)).toBeCloseTo(reached(deep, under), 6);
});

it('falls the way the wind blows, aslant even in a calm and never flat', () => {
  const fall = (dir: [number, number], strength: number) => rainFall({ dir, strength });
  expect(fall([1, 0], 1)).toEqual([1, 0, SHELTER.slant]);
  expect(fall([1, 0], 0)[2]).toBe(SHELTER.least);
  expect(fall([1, 0], 9)[2]).toBe(SHELTER.most);
  expect(rainFall(null)[2]).toBe(SHELTER.least);
  const [x, y] = fall([-Math.SQRT1_2, Math.SQRT1_2], 0.6);
  expect([x, y].map((way) => +way.toFixed(3))).toEqual([-0.707, 0.707]);
  // A wind that veers by a degree has nothing drawn again.
  const veered = (degrees: number) =>
    fall([Math.cos((degrees * Math.PI) / 180), Math.sin((degrees * Math.PI) / 180)], 0.61);
  expect(veered(46)).toEqual(veered(45));
  expect(veered(52)).not.toEqual(veered(45));
});
