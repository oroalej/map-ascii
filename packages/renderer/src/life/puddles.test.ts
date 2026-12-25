import { expect, it } from 'vitest';
import { hollowAt, puddleAt, puddleGlsl, PUDDLES } from './puddles';
import type { Meters } from './sky';

/** A street's worth of ground, a place every meter. */
const GROUND: Meters[] = Array.from({ length: 200 * 200 }, (_, i) => [
  1000 + (i % 200),
  3000 + Math.floor(i / 200),
]);
const standing = (wet: number, kerb = 5) => GROUND.filter((at) => puddleAt(at, kerb, wet) > 0);

it('fills the hollows as the streets get wet, a part of the ground at most', () => {
  const share = [0.02, 0.3, 0.6, 1].map((wet) => standing(wet).length / GROUND.length);
  expect(share[0]).toBeLessThan(0.005);
  expect(share[1]).toBeGreaterThan(0.002);
  expect(share[1]).toBeLessThan(share[2]!);
  expect(share[2]).toBeLessThan(share[3]!);
  expect(share[3]).toBeGreaterThan(0.1);
  expect(share[3]).toBeLessThan(0.28);
});

it('dries from the edges: what is left was under water before', () => {
  const soaked = new Set(standing(1));
  const left = standing(0.4);
  expect(left.length).toBeGreaterThan(0);
  expect(left.every((at) => soaked.has(at))).toBe(true);
});

it('gathers more by the kerbs', () => {
  expect(standing(1, 0).length).toBeGreaterThan(1.3 * standing(1).length);
  expect(standing(1, -3).length).toBe(standing(1, 0).length);
});

it('makes patches a few meters large, not single wet stones', () => {
  const soaked = new Set(standing(1).map((at) => at.join()));
  const beside = standing(1).filter(([x, y]) => soaked.has(`${x + 1},${y}`)).length;
  expect(beside / soaked.size).toBeGreaterThan(0.7);
});

it('is as deep as the hollow it is in', () => {
  const under = PUDDLES.first + (PUDDLES.soaked - PUDDLES.first) * 0.5 * 1.5;
  for (const at of GROUND.slice(0, 2000)) {
    const depth = puddleAt(at, 5, 0.5);
    if (depth > 0) expect(depth).toBeCloseTo(hollowAt(at) - under);
    else expect(hollowAt(at)).toBeLessThanOrEqual(under + 1e-9);
  }
});

it('reads the same hollows in the shaders', () => {
  expect(puddleGlsl).toContain(`skyNoise(meters, ${PUDDLES.hollows}, ${PUDDLES.hollow}u)`);
  expect(puddleGlsl).toContain(`mix(${PUDDLES.first}, ${PUDDLES.soaked}, wet * (2.0 - wet))`);
  expect(puddleGlsl).not.toMatch(/undefined|NaN/);
});
