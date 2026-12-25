import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { MUD_STRIDE, type MudView } from '../life/mud';
import { optionalProgram } from '../optional-programs';
import { mudFragment, mudVertex } from '../shaders/drawings/mud';
import { Plane } from '../wildlife/mud-mouths';
import type { DrawingFrame } from './frame';
import { drawMud } from './mud';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const gl = {
  useProgram: vi.fn(),
  createVertexArray: vi.fn(() => 'pieces'),
  bindVertexArray: vi.fn(),
  createBuffer: vi.fn(() => 'buffer'),
  bindBuffer: vi.fn(),
  bufferData: vi.fn(),
  enableVertexAttribArray: vi.fn(),
  vertexAttribDivisor: vi.fn(),
  vertexAttribPointer: vi.fn(),
  drawArraysInstanced: vi.fn(),
  bindFramebuffer: vi.fn(),
  blitFramebuffer: vi.fn(),
  FRAMEBUFFER: 'both',
  DRAW_FRAMEBUFFER: 'draw',
  TRIANGLES: 4,
};
const context = gl as unknown as GL;
const programs = { roads: { texture: 'strips' }, optional: new Map() } as unknown as Programs;
const targets = { cols: 100, rows: 60, sub: {}, subBase: {} } as unknown as CellTargets;
/** A degree is 100 000 columns, or 50 000 rows, of 8 by 14 px. */
const [LNG, LAT] = [123.2, 13.6];
const packed = vi.fn((count: number) => ({ records: new Float32Array(20 * MUD_STRIDE), count }));
const pieces = (count: number): MudView => ({
  plane: new Plane([LNG, LAT]),
  pack: () => packed(count),
});
const frame = (mud: MudView | undefined, zoom = 20) =>
  ({
    view: { camera: { lat: LAT, lng: LNG, zoom }, dpr: 1, cellDev: { w: 8, h: 14 }, width: 800, height: 600 }, // prettier-ignore
    grid: { shiftX: 3, shiftY: 5 },
    layers: { region: [], tiles: [] },
    scene: { width: 400, height: 300 },
    placement: {
      tileMatrix: () => new Float32Array(16),
      toCell: (lng: number, lat: number) => [40 + (lng - LNG) * 1e5, 20 - (lat - LAT) * 5e4],
    },
    box: [8, 13],
    offset: [0, 0],
    slots: [101, 47],
    base: [0, 0],
    metersPerPx: 0.07,
    picks: 'picks',
    framebuffer: 'everyone',
    ground: 'ground',
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [0.5, 0.9], u_lampShow: 1 },
    weather: { rain: 0, wet: 0.4, wind: null, mud },
    theme: { uniforms: {} },
    daylight: 1,
    moon: 0,
    time: 40,
  }) as unknown as DrawingFrame;
const given = () =>
  Object.assign({}, ...vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values)) as Record<string, unknown>; // prettier-ignore

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue({ program: 'mud' } as never);
});

it('draws each piece of it over a copy of the ground, where the meters of its plane are', () => {
  drawMud(context, programs, targets, frame(pieces(7)));
  expect(gl.drawArraysInstanced.mock.calls).toEqual([[4, 0, 12, 7]]);
  expect(gl.bufferData.mock.calls[0]![1]).toHaveLength(7 * MUD_STRIDE);
  expect(gl.bindFramebuffer.mock.calls).toEqual([['draw', 'everyone'], ['both', 'ground']]); // prettier-ignore
  expect(gl.blitFramebuffer).toHaveBeenCalledTimes(1);
  const [x, y, left, top] = given().u_place as number[];
  expect(left).toBeCloseTo(40 * 8 - 3);
  expect(top).toBeCloseTo(20 * 14 - 5);
  // 8 px of a column to 1.08 m, 14 px of a row to 2.2 m, and south is down.
  expect(x).toBeCloseTo((8 * 1e5) / (111_320 * Math.cos((LAT * Math.PI) / 180)), 0);
  expect(y).toBeCloseTo((14 * 5e4) / 110_600, 0);
  expect(given()).toMatchObject({ u_picks: 'picks', u_road: 'strips', u_wet: 0.4 });
});

it('asks for nothing without mud, from afar, or where quality has no streets', () => {
  drawMud(context, programs, targets, frame(undefined));
  drawMud(context, programs, targets, frame(pieces(7), 16));
  drawMud(context, { ...programs, roads: undefined }, targets, frame(pieces(7)));
  expect(packed).not.toHaveBeenCalled();
  drawMud(context, programs, targets, frame(pieces(0)));
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(gl.blitFramebuffer).not.toHaveBeenCalled();
  // Nor is anything copied before its program has linked.
  vi.mocked(optionalProgram).mockReturnValue(undefined);
  drawMud(context, programs, targets, frame(pieces(7)));
  expect(optionalProgram).toHaveBeenCalledTimes(1);
  expect(gl.blitFramebuffer).not.toHaveBeenCalled();
});

it('gives its shader everything that is asked for in it', () => {
  drawMud(context, programs, targets, frame(pieces(1)));
  const asked = [...`${mudVertex}${mudFragment}`.matchAll(/^uniform (?:\w+ )+(\w+)/gm)];
  expect(asked.length).toBeGreaterThan(10);
  expect(asked.map(([, name]) => name!).filter((name) => !(name in given()))).toEqual([]);
});
