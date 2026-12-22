import { beforeEach, describe, expect, it, vi } from 'vitest';
import { classId } from '../classes';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { bedFragment, inkTreeFragment } from '../shaders/drawings/trees';
import { letter } from '../shaders/drawings';
import type { DrawingFrame } from './frame';
import { drawBeds, drawTrees, treesDrawn } from './trees';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const gl = {
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArrays: vi.fn(),
  drawArraysInstanced: vi.fn(),
  TRIANGLES: 4,
  TRIANGLE_STRIP: 5,
};
const texture = {};
const targets = {
  cols: 100,
  rows: 60,
  sub: { classTex: texture },
  subBase: { classTex: texture, attrTex: texture },
} as unknown as CellTargets;
const program = { program: {} };
const programs = (linked = true) =>
  ({
    emptyVao: { empty: true },
    optional: new Map(linked ? [['ink-trees', { info: program }]] : []),
  }) as unknown as Programs;

/** A frame at a zoom, over tiles with so many trees each. */
const frame = (zoom: number, counts: readonly number[], over: Partial<DrawingFrame> = {}) => {
  const metersPerPx = (156543.03 * Math.cos((13.6 * Math.PI) / 180)) / 2 ** (zoom + 1);
  const view = {
    camera: { lat: 13.6, lng: 123.2, zoom },
    dpr: 1,
    cellDev: { w: 8, h: 14 },
    width: 800,
    height: 600,
  };
  const layers = {
    region: [],
    tiles: counts.map((count) => ({
      tile: {},
      mesh: count ? { trees: { vao: { count }, count } } : {},
    })),
  };
  return {
    view,
    grid: { shiftX: 0, shiftY: 0 },
    layers,
    scene: { width: 400, height: 300 },
    placement: { tileMatrix: () => new Float32Array(16) },
    box: [8, 13],
    offset: [0, 0],
    slots: [101, 47],
    base: [0, 0],
    metersPerPx,
    looks: [0.2, 0.4, 0.6, 0.8, 1, 1],
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [8 * metersPerPx, 14 * metersPerPx], u_lampShow: 1, u_daylight: 1 }, // prettier-ignore
    weather: { rain: 0 },
    theme: { uniforms: {} },
    sun: null,
    held: new Uint32Array(2),
    ...over,
  } as unknown as DrawingFrame;
};
/** Everything the program was given, the latest of each. */
const given = () =>
  Object.assign({}, ...vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values)) as Record<string, unknown>; // prettier-ignore

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue(program as never);
});

describe('trees', () => {
  it('draws each tile’s trees over the bushes, a quad each', () => {
    drawTrees(gl as unknown as GL, programs(), targets, frame(20, [3, 0, 7]));
    const drawn = gl.drawArraysInstanced.mock.calls.map(([, , corners, count]: number[]) => [
      corners,
      count,
    ]);
    expect(drawn.slice(-2)).toEqual([
      [4, 3],
      [4, 7],
    ]);
    // The bushes' lattice covers the screen.
    expect(drawn).toHaveLength(3);
    expect(given().u_slots).toEqual([101, 47]);
  });

  it('leaves the map to the ground’s characters from afar, and until it has linked', () => {
    drawTrees(gl as unknown as GL, programs(), targets, frame(15, [3]));
    drawBeds(gl as unknown as GL, programs(), targets, frame(15, [3]));
    expect(optionalProgram).not.toHaveBeenCalled();
    vi.mocked(optionalProgram).mockReturnValue(undefined);
    drawTrees(gl as unknown as GL, programs(false), targets, frame(20, [3]));
    expect(gl.drawArraysInstanced).not.toHaveBeenCalled();
  });

  it('says when nothing has to paint the crowns, and asks for the frame without them', () => {
    const camera = (zoom: number) => ({ lat: 13.6, lng: 123.2, zoom });
    expect(treesDrawn(programs(), camera(20))).toBe(true);
    expect(treesDrawn(programs(), camera(15))).toBe(false);
    expect(treesDrawn(programs(false), camera(20))).toBe(false);
    const linking = programs(false);
    drawTrees(gl as unknown as GL, linking, targets, frame(20, [3]));
    expect(linking.waiting).toBe(true);
    const linked = programs();
    drawTrees(gl as unknown as GL, linked, targets, frame(20, [3]));
    expect(linked.waiting).toBeUndefined();
  });

  it('knows by itself whether the legend holds the trees', () => {
    const held = new Uint32Array(2);
    drawTrees(gl as unknown as GL, programs(), targets, frame(20, [3], { focused: true, held }));
    expect(given().u_held).toBe(false);
    held[classId('tree') >>> 5]! |= 1 << (classId('tree') & 31);
    drawTrees(gl as unknown as GL, programs(), targets, frame(20, [3], { focused: true, held }));
    expect(given().u_held).toBe(true);
  });
});

it('names its characters in the shader, and leaves none unresolved', () => {
  for (const shader of [inkTreeFragment, bedFragment]) {
    const code = shader.replace(/\/\/.*/g, '');
    expect(code).not.toMatch(/['"`\\]/);
  }
  expect(inkTreeFragment).toContain(`? ${letter('(')} : ${letter(')')}`);
});
