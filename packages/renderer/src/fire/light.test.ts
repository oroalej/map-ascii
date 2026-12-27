import { localMetricProjection } from '@atlas/shared';
import { expect, it } from 'vitest';
import { bloomExtractFragment } from '../bloom';
import { project } from '../camera';
import { LampState, lightByte } from '../life/lights';
import { FIRE_LIGHT } from '../power/mark';
import { inkTreeFragment } from '../shaders/drawings/trees';
import { glyphFragmentFor } from '../shaders/glyph';
import { breathAt, breathing, GLOW, packFire } from './light';

const HOUSE = [123, 13] as const;
const SIZE = 61;
// A meter to a cell, the house in the middle.
const { from } = localMetricProjection(HOUSE);
const scale = 1 / (project(...from([1, 0]), 0)[0] - project(...HOUSE, 0)[0]);
const [x, y] = project(...HOUSE, 0);
const grid = { cols: SIZE, rows: SIZE, world: [scale, scale, x * scale - SIZE / 2, y * scale - SIZE / 2] as const }; // prettier-ignore
const indexOf = (east: number, south = 0) => ((SIZE >> 1) + south) * SIZE + (SIZE >> 1) + east;
const FIRE = lightByte(LampState.beam, FIRE_LIGHT.seed);

const packed = (strength = 1, reach = 20, out = new Uint8Array(SIZE * SIZE * 4)) => {
  packFire(out, grid, { at: HOUSE, reach, strength });
  return (east: number, south = 0) => [...out.subarray(4 * indexOf(east, south)).subarray(0, 4)];
};

it('lights what is round the house, less and less, as far as it reaches', () => {
  const at = packed();
  const lit = [0, 5, 10, 15, 19].map((off) => at(off)[0]!);
  expect(lit).toEqual([...lit].sort((a, b) => b - a));
  expect(lit[0]).toBeGreaterThan(180);
  expect(lit[2]).toBeGreaterThan(60);
  expect(at(5)).toEqual([lit[1], FIRE, 0, 255]);
  // The same to every side, and nothing past its edge.
  for (const [east, south] of [[-10, 0], [0, 10], [0, -10]] as const) expect(at(east, south)).toEqual(at(10)); // prettier-ignore
  expect([at(21), at(15, 15)]).toEqual([[0, 0, 0, 0], [0, 0, 0, 0]]); // prettier-ignore
  // A small one shines less, and less far.
  const small = packed(0.4, 9);
  expect(small(8)[0]).toBeLessThan(0.9 * at(8)[0]!);
  expect(small(10)[0]).toBe(0);
});

it('leaves the brighter lights and the lamps’ heads what they are', () => {
  const out = new Uint8Array(SIZE * SIZE * 4);
  const lamp = lightByte(LampState.working, 7);
  out.set([250, lamp, 0, 255], 4 * indexOf(18));
  out.set([20, lamp, 0, 255], 4 * indexOf(9));
  out.set([20, lamp, 255, 255], 4 * indexOf(10));
  const at = packed(1, 20, out);
  expect(at(10)).toEqual([20, lamp, 255, 255]);
  // Both shine there, and the cell stays the lamp's.
  expect(at(18)[0]).toBeGreaterThan(250);
  expect(at(18)[1]).toBe(lamp); // prettier-ignore
  expect(at(9)[1]).toBe(FIRE);
});

it('breathes slowly, by a little, and never as fast as a flash', () => {
  // Ten pictures a second, as the light texture is packed anew, for ten minutes.
  const seen = Array.from({ length: 6000 }, (_, i) => breathAt(i / 10));
  expect(Math.max(...seen)).toBeLessThanOrEqual(1 + GLOW.by);
  expect(Math.min(...seen)).toBeGreaterThanOrEqual(1 - GLOW.by);
  expect(Math.max(...seen) - Math.min(...seen)).toBeGreaterThan(GLOW.by);
  // Each time it begins to brighten.
  const rises = seen.flatMap((on, i) => (i > 1 && on > seen[i - 1]! && seen[i - 1]! <= seen[i - 2]! ? [i / 10] : [])); // prettier-ignore
  expect(rises.length).toBeGreaterThan(50);
  expect(rises.every((at, i) => !i || at - rises[i - 1]! > 1)).toBe(true);
  // The worst fire does it too, as it is never brighter than bright.
  const worst = { at: HOUSE, reach: 30, strength: 1 };
  const strong = [0.5, 1.5, 2.5, 3.5].map((time) => breathing(worst, time).strength);
  expect(new Set(strong).size).toBe(4);
  expect(Math.max(...strong)).toBeLessThanOrEqual(1);
});

it('is orange, on walls, roofs and in the trees too, and is known from any other light', () => {
  const color = `vec3(${FIRE_LIGHT.color.join(', ')})`;
  expect(glyphFragmentFor()).toContain(`bool fire = lampG == ${FIRE};`);
  expect(glyphFragmentFor()).toContain(`fire ? ${color}`);
  expect(bloomExtractFragment).toContain(`g == ${FIRE} ? ${color}`);
  expect(inkTreeFragment).toContain(`lamp == ${LampState.beam} && g != ${FIRE};`);
});
