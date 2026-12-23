import { expect, it } from 'vitest';
import { cellHashGlsl } from '../shaders/hash';
import { driesAt, patchGlsl, strawAround } from './patches';
import { SKY, skyNoiseGlsl, type Meters } from './sky';
import { DRIES, driesHow, strawGlsl } from './year';

/** Places all over the ground, off its lattices. */
const PLACES = Array.from({ length: 4000 }, (_, i): Meters => [(i * 137.31) % SKY.wrap, (i * 971.77) % SKY.wrap]); // prettier-ignore
const LATE = PLACES.map(driesAt).sort((a, b) => a - b);

it('dries patches of the ground in turn, about as many early as late', () => {
  for (const share of [0.2, 0.5, 0.8])
    expect(LATE[Math.floor(share * LATE.length)]).toBeCloseTo(share, 1);
  const straw = (share: number) =>
    PLACES.reduce((sum, at) => sum + strawAround({ share, at }, 0, 0, 'park'), 0) / PLACES.length;
  expect(straw(0)).toBe(0);
  expect(straw(0.5)).toBeCloseTo(0.5, 1);
  expect(straw(1)).toBe(1);
});

it('is in patches: like what is beside it, unlike what is far, and never all one', () => {
  const apart = (m: number) =>
    PLACES.reduce((sum, [x, y]) => sum + Math.abs(driesAt([x, y]) - driesAt([x + m, y])), 0) / PLACES.length; // prettier-ignore
  expect(apart(0.3)).toBeLessThan(0.05);
  expect(apart(0.3)).toBeLessThan(apart(3));
  expect(apart(3)).toBeLessThan(apart(300));
  // A lawn of 60 m has both.
  for (const [x, y] of PLACES.slice(0, 40)) {
    const lawn = Array.from({ length: 400 }, (_, i) =>
      strawAround({ share: 0.5, at: [x, y] }, (i % 20) * 3, Math.floor(i / 20) * 3, 'park'),
    );
    expect(Math.min(...lawn)).toBeLessThan(0.5);
    expect(Math.max(...lawn)).toBeGreaterThan(0.5);
  }
});

it('goes on over the edge of the meter wrap', () => {
  for (const at of [33.3, 4711.1])
    for (const [a, b] of [
      [
        [SKY.wrap - 0.01, at],
        [0.01, at],
      ],
      [
        [at, SKY.wrap - 0.01],
        [at, 0.01],
      ],
      [
        [at + SKY.wrap, at],
        [at, at],
      ],
    ] as const)
      // prettier-ignore
      expect(driesAt(a)).toBeCloseTo(driesAt(b), 1);
});

it('takes rough grass before a lawn, and a lawn before a pitch or a bed', () => {
  const order = [DRIES.weeds, ...['grass', 'park', 'pitch', 'planting'].map(driesHow)];
  expect(order).toEqual([...order].sort((a, b) => b - a));
  const at: Meters = [100, 200];
  const dries = (cls: 'grass' | 'pitch') => strawAround({ share: 0.5, at }, 40, 3, cls);
  expect(dries('grass')).toBeGreaterThanOrEqual(dries('pitch'));
});

it('declares what it needs once, however often a shader brings it along', () => {
  const source = cellHashGlsl + skyNoiseGlsl + strawGlsl + patchGlsl;
  expect(source).not.toMatch(/undefined|NaN/);
  expect(source.match(/skyNoise\(/g)).toHaveLength(6);
  // A guard opens for each that closes, and each stands on a line of its own.
  expect(strawGlsl.match(/^#ifndef \w+$/gm)).toHaveLength(2);
  expect(strawGlsl.match(/^#endif$/gm)).toHaveLength(2);
});
