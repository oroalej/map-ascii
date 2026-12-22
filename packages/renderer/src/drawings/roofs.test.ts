import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import { classId, ROOF_PAINT_COUNT, roofClasses } from '../classes';
import type { Programs } from '../gpu-context';
import { LETTERS } from '../shaders/ascii';
import { Built, STAMPS, stampId, stampSheet, type Stamp } from '../shaders/drawings/roofs';
import { themes } from '../theme';
import { themeUniforms } from '../theme-uniforms';
import type { DrawingFrame } from './frame';
import { airOf, drawRoofs, slabPaints, sunward } from './roofs';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));

const drawArrays = vi.fn();
const drawArraysInstanced = vi.fn();
const gl = {
  TRIANGLES: 'triangles',
  LINES: 'lines',
  POINTS: 'points',
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArrays,
  drawArraysInstanced,
} as unknown as GL;
const link = (program: string) => ({ info: { program, uniformSetters: {} } });
const programs = (names: readonly string[]) =>
  ({
    optional: new Map(names.map((name) => [name, link(name)])),
    // Something else is still compiling, so a missing program is not submitted.
    baseLinks: { pending: new Map([['other', { ready: () => false }]]) },
    emptyVao: 'empty',
  }) as unknown as Programs;
const BOTH = ['ascii-roofs', 'ascii-walls'];

const targets = {
  cols: 10,
  rows: 10,
  sub: { classTex: 'class', attrTex: 'attr', idTex: 'id' },
  subBase: { classTex: 'class', attrTex: 'attr', idTex: 'id' },
} as unknown as CellTargets;
/** A frame with one tile, its characters so many meters wide. */
const frame = (zoom: number, across: number): DrawingFrame =>
  ({
    view: { camera: { lat: 13.6, lng: 123.2, zoom }, cellDev: { w: 4, h: 6 } },
    grid: { shiftX: 0, shiftY: 0 },
    scene: { texture: 'scene', width: 100, height: 100 },
    box: [8, 13],
    slots: [100, 60],
    base: [0, 0],
    offset: [0, 0],
    metersPerPx: across / 8,
    placement: { tileMatrix: () => new Float32Array(16) },
    layers: {
      region: [],
      tiles: [
        {
          tile: {},
          mesh: { walls: { vao: 'walls', count: 7 }, points: { vao: 'points', count: 3 } },
        },
        { tile: {}, mesh: { points: { vao: null, count: 0 } } },
      ],
    },
    theme: {
      uniforms: themeUniforms(themes.dark),
      map: { tables: { colors: new Float32Array(3) } },
    },
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [1, 1] },
    sun: null,
    daylight: 1,
    focused: false,
  }) as unknown as DrawingFrame;

beforeEach(() => vi.clearAllMocks());

/** A stamp as the shader reads it back from the sheet (`stamped`). */
function read(name: Stamp): string[] {
  const { sheet, stamps } = stampSheet();
  const [row, wide, tall] = stamps.slice(stampId(name) * 3) as unknown as [number, number, number];
  return Array.from({ length: tall }, (_, y) =>
    Array.from({ length: wide }, (__, x) => {
      const glyph = (sheet[(row + y) * 2 + (x >> 2)]! >>> ((x & 3) * 8)) & 255;
      return glyph === 255 ? '~' : LETTERS[glyph]!;
    }).join(''),
  );
}

it('packs every stamp so that the shader reads it back whole', () => {
  for (const [name, rows] of Object.entries(STAMPS) as [Stamp, readonly string[]][]) {
    for (const row of rows) {
      expect(row, name).toHaveLength(rows[0]!.length);
      // Two words of four characters.
      expect(row.length, name).toBeLessThanOrEqual(8);
    }
    expect(read(name)).toEqual(rows);
  }
});

it('keeps the stamps in the order the shader counts them in', () => {
  const things = ['tank', 'cooler', 'panels', 'hatch'] as const;
  things.forEach((name, kind) => {
    expect(stampId(name)).toBe(stampId('tank') + kind);
    expect(stampId(`${name}Small`)).toBe(stampId('tankSmall') + kind);
  });
  for (const mark of ['cross', 'flag', 'aid', 'shop', 'train', 'statue'] as const)
    expect(stampId(`${mark}Small`)).toBe(stampId(mark) + 1);
});

it('takes the paints without a color for bare concrete, and leaves the rest tin', () => {
  // Grey, then rust, then a grey again: bits 1 and 3.
  expect(slabPaints([0.6, 0.6, 0.58, 0.7, 0.4, 0.25, 0.5, 0.5, 0.52])).toBe(0b1010);
  for (const theme of Object.values(themes)) {
    const bits = slabPaints(themeUniforms(theme).roofs);
    const slabs = Array.from({ length: ROOF_PAINT_COUNT }, (_, i) => (bits >> (i + 1)) & 1);
    const share = slabs.filter(Boolean).length;
    expect(share).toBeGreaterThan(0);
    expect(share).toBeLessThan(ROOF_PAINT_COUNT / 2);
  }
});

it('lights the roofs from the sun, and from the north-west without one', () => {
  const [x, y] = sunward({ azimuth: 90, altitude: 30 });
  expect(x).toBeCloseTo(1);
  expect(y).toBeCloseTo(0);
  for (const sun of [null, { azimuth: 90, altitude: -5 }]) {
    const [left, up] = sunward(sun);
    expect(left).toBeLessThan(0);
    expect(up).toBeLessThan(0);
  }
});

it('gives the hour its color: plain by day, warm at dusk, cool and never black by night', () => {
  expect(airOf(1)).toEqual([1, 1, 1]);
  const dusk = airOf(0.5);
  expect(dusk[0]).toBeGreaterThan(dusk[2]);
  const night = airOf(0);
  expect(night[2]).toBeGreaterThan(night[0]);
  expect(Math.min(...night)).toBeGreaterThan(0.5);
});

it('draws the roofs, then domes, walls and marks of each tile that has them', () => {
  drawRoofs(gl, programs(BOTH), targets, frame(20, 0.5));
  expect(drawArrays.mock.calls).toEqual([
    ['triangles', 0, 3],
    ['points', 0, 3],
    ['points', 0, 3],
  ]);
  expect(drawArraysInstanced.mock.calls).toEqual([['lines', 0, 2, 7]]);
  const [, domes, walls, marks] = [
    drawArrays.mock.invocationCallOrder[0]!,
    drawArrays.mock.invocationCallOrder[1]!,
    drawArraysInstanced.mock.invocationCallOrder[0]!,
    drawArrays.mock.invocationCallOrder[2]!,
  ];
  expect(domes).toBeLessThan(walls);
  expect(walls).toBeLessThan(marks);
});

it('knows every class of building as one that stands', () => {
  drawRoofs(gl, programs(BOTH), targets, frame(20, 0.5));
  const { u_built } = vi.mocked(setChangedUniforms).mock.calls[0]![1] as { u_built: Int32Array };
  for (const name of [...roofClasses, 'building_part', 'building_woodwork'])
    expect([Built.roof, Built.slab, Built.part], name).toContain(u_built[classId(name)]);
  expect(u_built[classId('road_major')]).toBe(Built.street);
  expect(u_built[classId('water_river')]).toBe(Built.none);
});

it('draws only the roofs from afar, and nothing from farther or before it has linked', () => {
  drawRoofs(gl, programs(BOTH), targets, frame(17, 3.7));
  expect(drawArrays).toHaveBeenCalledTimes(1);
  expect(drawArraysInstanced).not.toHaveBeenCalled();
  drawArrays.mockClear();
  drawRoofs(gl, programs(BOTH), targets, frame(14, 30));
  drawRoofs(gl, programs(['ascii-roofs']), targets, frame(20, 0.5));
  expect(drawArrays).not.toHaveBeenCalled();
});
