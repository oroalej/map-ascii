import { describe, expect, it } from 'vitest';
import { classId, ROOF_PAINT_COUNT, roofClasses } from './classes';
import { CROP_STAGE } from './glyphs/select';
import { KEEP_SHIFT } from './life/config';
import { lifeCellBits } from './passes';
import { roofPaintFragment } from './shaders/roof-paint';
import { SURFACES, surfaceArrival, surfaceCellBits, surfaceStrength } from './surfaces';
import { themes } from './theme';

it('come in with the zoom, and with time when they first draw', () => {
  expect(surfaceArrival(0)).toBe(0);
  expect(surfaceArrival(SURFACES.arriveMs)).toBe(1);
  expect(surfaceStrength(14)).toBe(0);
  expect(surfaceStrength(15.5)).toBeCloseTo(0.5);
  expect(surfaceStrength(18)).toBe(1);
});

describe("what the cells keep of a class's own glyphs", () => {
  const share = (stage: number, name: string) =>
    (surfaceCellBits(stage)[classId(name)]! >> KEEP_SHIFT) / 127;

  it('is little under a surface, and all of it where nothing is drawn', () => {
    for (const name of ['grass', 'trees', 'water_river', ...roofClasses])
      expect(share(-1, name)).toBeLessThan(0.35);
    for (const name of ['tree_crown', 'water_stream', 'road_major']) {
      expect(share(-1, name)).toBeGreaterThan(0.5);
      expect(share(-1, name)).toBeLessThan(1);
    }
    expect(surfaceCellBits(-1)[0]! >> KEEP_SHIFT).toBe(127);
    expect(share(-1, 'paving')).toBe(1);
  });

  it('is packed over the cell bits, and whole on fields that are not green', () => {
    expect(share(CROP_STAGE.growing, 'farmland')).toBeCloseTo(0.25, 1);
    expect(share(CROP_STAGE.flooded, 'farmland')).toBe(1);
    expect(share(CROP_STAGE.flooded, 'grass')).toBe(share(-1, 'grass'));
    surfaceCellBits(-1).forEach((bits, id) =>
      expect(bits & ((1 << KEEP_SHIFT) - 1)).toBe(lifeCellBits[id]),
    );
  });
});

it('has a paint for every number a roof can hold', () => {
  for (const theme of [themes.dark, themes.light])
    expect(theme.roofPaints).toHaveLength(ROOF_PAINT_COUNT);
  expect(roofPaintFragment).toContain(`u_roofs[${ROOF_PAINT_COUNT}]`);
});
