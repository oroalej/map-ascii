import { readFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { packLife, type LifeGrid } from '../src/life/draw';
import { themes } from '../src/theme';
import { adaptPuffPacking } from './puff-packing';

const grid: LifeGrid = {
  cols: 80,
  rows: 80,
  cellWidth: 6,
  cellHeight: 11,
  toCell: (x, y) => [x, y],
};
const puffs = new Float64Array([0, 5, 5, 0.2, 0]);
const agents: Parameters<typeof packLife>[2] = [
  { kind: 'vehicle', vehicle: 'bus', lng: 40, lat: 40, ahead: [43, 40], side: [40, 43], flap: 0 },
];
const glyph = () => 1;

it('leaves the puffs out of the packer of today, which draws none', () => {
  const source = readFileSync(new URL('../src/life/draw.ts', import.meta.url), 'utf8');
  const pack = adaptPuffPacking(packLife, source);
  const out = new Uint8Array(grid.cols * grid.rows * 4),
    expected = new Uint8Array(out.length);
  pack(out, grid, agents, themes.dark, glyph, undefined, undefined, puffs);
  packLife(expected, grid, agents, themes.dark, glyph);
  expect(out.some((byte) => byte > 0)).toBe(true);
  expect(out).toEqual(expected);
});

it.each([
  ['eighth', 7, 'puffs: Float64Array = EMPTY_PUFFS'],
  ['ninth', 8, 'metadata: LifeMetadata = {}, puffs: Float64Array = EMPTY_PUFFS'],
] as const)('hands them to a historical packer as its %s argument', (_, at, params) => {
  const historical = (...args: unknown[]) => {
    expect(args[at]).toBe(puffs);
    return 5;
  };
  const pack = adaptPuffPacking(
    historical,
    `export function packLife(out: Uint8Array, ${params}): number {`,
  );
  expect(pack(new Uint8Array(100), grid, [], themes.dark, glyph, undefined, undefined, puffs)).toBe(
    5,
  );
});
