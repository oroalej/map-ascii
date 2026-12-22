import { TREE_LOOKS } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import { CROWN, CROWN_LAYERS, crownLeaves, LEAF_STRIDE, paintCrown } from './crowns';
import type { GL } from './gpu';
import { INK_GLYPHS } from './shaders/ink';

it('keeps every leaf inside its picture, with a character the atlas has', () => {
  for (const look of TREE_LOOKS)
    for (let variant = 0; variant < CROWN.variants; variant++) {
      const leaves = crownLeaves(look, variant, 256);
      const column = (k: number) => leaves.filter((_, i) => i % LEAF_STRIDE === k);
      const across = (k: number) => {
        const other = column(k + 1);
        return Math.max(...column(k).map((x, i) => Math.hypot(x, other[i]!)));
      };
      expect(across(0)).toBeLessThan(CROWN.reach + 0.02);
      expect(Math.min(...column(3), ...column(4))).toBeGreaterThan(0);
      expect(Math.max(...column(5))).toBeLessThanOrEqual(INK_GLYPHS.length);
      // The way it faces, as the picture packs it, and its tone and hue.
      expect(across(6)).toBeLessThanOrEqual(1);
      const shares = [...column(8), ...column(9)];
      expect(Math.min(...shares)).toBeGreaterThanOrEqual(0);
      expect(Math.max(...shares)).toBeLessThanOrEqual(1);
    }
});

it('paints the same tree each time, with fewer leaves in its smaller sizes', () => {
  for (const look of TREE_LOOKS) {
    const [large, small] = [512, 128].map((size) => crownLeaves(look, 1, size));
    expect(crownLeaves(look, 1, 512)).toEqual(large);
    expect(small!.length).toBeLessThan(large!.length / 2);
    expect(crownLeaves(look, 2, 512)).not.toEqual(large);
  }
});

it('paints one picture a call, and the small sizes once they are all there', () => {
  const [draw, mipmap] = [vi.fn(), vi.fn()];
  const spies: Record<string, unknown> = { drawArraysInstanced: draw, generateMipmap: mipmap };
  const gl = new Proxy(spies, {
    get: (target, key: string) => (target[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
  const program = { program: {}, uniformSetters: {} };
  let pictures = paintCrown(gl, program, {}, undefined);
  expect(draw).toHaveBeenCalledTimes(CROWN.sizes);
  for (let i = 1; i < CROWN_LAYERS; i++) {
    expect(mipmap).not.toHaveBeenCalled();
    pictures = paintCrown(gl, program, {}, pictures);
  }
  expect(pictures.painted).toBe(CROWN_LAYERS);
  expect(mipmap).toHaveBeenCalledTimes(2);
  paintCrown(gl, program, {}, pictures);
  expect(draw).toHaveBeenCalledTimes(CROWN.sizes * CROWN_LAYERS);
});
