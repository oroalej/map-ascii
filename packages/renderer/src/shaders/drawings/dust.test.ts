import { describe, expect, it } from 'vitest';
import {
  crownDustFragment,
  crownDustVertex,
  dustOn,
  STREAKS,
  washTurn,
  weedDustGlsl,
} from './dust';

/** The characters of a crown so many across, each from its trunk, radii. */
const crown = (across: number) =>
  Array.from({ length: across * across }, (_, i) => {
    const [x, y] = [(i % across) - across / 2 + 0.5, Math.floor(i / across) - across / 2 + 0.5];
    return { x: (2 * x) / across, y: (2 * y) / across, grain: ((i * 37) % 101) / 100 };
  }).filter(({ x, y }) => x * x + y * y < 1);
const SEEDS = [0, 1, 17, 204, 1023, 4095];
/** How much of its dust each of them has when so much is left on the tree. */
const dusty = (left: number, seed: number, across = 14) =>
  crown(across).map(({ x, y, grain }) => dustOn(left, washTurn(x, y, seed, grain)));
const mean = (all: readonly number[]) => all.reduce((sum, one) => sum + one, 0) / all.length;

describe('the dust on a crown', () => {
  it('is on all of it, or on none', () => {
    for (const seed of SEEDS) {
      expect(Math.min(...dusty(1, seed))).toBe(1);
      expect(Math.max(...dusty(0, seed))).toBe(0);
    }
  });

  it('is on about half of its characters when half is left, and not a little on each', () => {
    const half = SEEDS.flatMap((seed) => dusty(0.5, seed));
    expect(mean(half)).toBeGreaterThan(0.35);
    expect(mean(half)).toBeLessThan(0.65);
    expect(half.filter((on) => on < 0.1 || on > 0.9).length / half.length).toBeGreaterThan(0.6);
  });

  it('never comes back while it is washed off, and no character changes at once', () => {
    const steps = 450; // a tenth of a second each
    let before = dusty(1, 17);
    for (let i = 1; i <= steps; i++) {
      const now = dusty(1 - i / steps, 17);
      now.forEach((on, k) => {
        expect(on).toBeLessThanOrEqual(before[k]!);
        expect(before[k]! - on).toBeLessThan(0.04);
      });
      before = now;
    }
  });

  it('is washed off in streaks: beside each other outward more alike than across', () => {
    const apart = (dx: number, dy: number) => {
      const off: number[] = [];
      for (const seed of SEEDS)
        for (let turn = 0; turn < 40; turn++) {
          const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
          const [x, y] = [0.6 * cos + dx * cos - dy * sin, 0.6 * sin + dx * sin + dy * cos];
          off.push(Math.abs(washTurn(x, y, seed, 0) - washTurn(0.6 * cos, 0.6 * sin, seed, 0)));
        }
      return mean(off);
    };
    expect(apart(0.2, 0)).toBeLessThan(apart(0, 0.2));
  });

  it('is the same in the shader', () => {
    expect(crownDustFragment).toContain(`int count = ${STREAKS.round} + seed % ${STREAKS.more};`);
    expect(crownDustFragment).toContain(
      `smoothstep(${STREAKS.spread.join()}, ${STREAKS.drop} * falls + ${STREAKS.runs} * fract(along) + ${STREAKS.own} * grain)`,
    );
    for (const glsl of [crownDustFragment, crownDustVertex, weedDustGlsl])
      expect(glsl).not.toMatch(/undefined|NaN|\[object|'/);
  });
});
