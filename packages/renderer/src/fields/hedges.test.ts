import { describe, expect, it } from 'vitest';
import { cityTrees } from '../species';
import { HEDGE, hedgesOf, hedgeUniforms, underHedge } from './hedges';
import { BLOCK, OPEN, type Block } from './lay';

const config = { share: 0.5, tree: 'Kakawate', source: 'test' };
const blocks = (strip: number) =>
  Array.from({ length: 900 }, (_, n): Block => [strip, n % 30, Math.floor(n / 30)]);

describe('which edges have a hedge', () => {
  it('is so many of them, and the same from either side', () => {
    for (const strip of [OPEN, 6]) {
      const all = blocks(strip).filter(([, , j]) => j > 0);
      const with_ = all.filter((block) => hedgesOf(block, config)[0] > 0).length;
      expect(Math.abs(with_ / all.length - 0.5)).toBeLessThan(0.06);
      for (const [of, i, j] of all)
        expect(hedgesOf([of, i, j - 1], config)[1]).toBe(hedgesOf([of, i, j], config)[0]);
    }
    expect(hedgesOf([OPEN, 3, 3], { ...config, share: 0 })).toEqual([0, 0]);
  });

  it('is none that lies on a road or creek', () => {
    const along = (strip: number) =>
      blocks(strip).filter(([, , j]) => !j).map((block) => hedgesOf(block, { ...config, share: 1 })[0]); // prettier-ignore
    expect(along(6).every((dice) => dice === 0)).toBe(true);
    // Straight blocks lie on nothing.
    expect(along(OPEN).every((dice) => dice > 0 && dice < 256)).toBe(true);
  });

  it('hides who is below its crowns, and nobody farther off', () => {
    expect(underHedge([9, 0], 0.5)).toBe(true);
    expect(underHedge([0, 9], 0.5)).toBe(false);
    expect(underHedge([0, 9], BLOCK - 0.5)).toBe(true);
    expect(underHedge([9, 9], HEDGE.reach)).toBe(false);
    expect(underHedge([9, 9], BLOCK / 2)).toBe(false);
  });
});

it('flowers when that tree of the city does, and is just green without one', () => {
  const kind = (name: string, flowers: number) => ({ name, flowers });
  const trees = { ...cityTrees(), kinds: [kind('Mango', 1), kind('Kakawate', 0xff80c0)] as never };
  const year = { kinds: [{ flowers: 0, leaves: 1 }, { flowers: 0.8, leaves: 0.2 }] } as never; // prettier-ignore
  expect(hedgeUniforms('Kakawate', trees, year)).toEqual({ u_hedge: [0.8, 0.2, 0xff80c0] });
  expect(hedgeUniforms('Narra', trees, year)).toEqual({ u_hedge: [0, 1, 0] });
  expect(hedgeUniforms(undefined, trees, year)).toEqual({ u_hedge: [0, 1, 0] });
});
