import { beforeEach, describe, expect, it, vi } from 'vitest';
import { characterMeters, FITS } from '../characters';
import { classId } from '../classes';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { legendEntries } from '../legend';
import { optionalProgram } from '../optional-programs';
import { letter } from '../shaders/drawings';
import { bedFragment, inkTreeFragment } from '../shaders/drawings/trees';
import { Grow } from '../shaders/trees';
import type { DrawingFrame } from './frame';
import { drawBeds, drawTrees, linkTrees, treesReady } from './trees';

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
  createTexture: vi.fn(() => ({})),
  bindTexture: vi.fn(),
  pixelStorei: vi.fn(),
  texImage2D: vi.fn(),
  texSubImage2D: vi.fn(),
  texParameteri: vi.fn(),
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
const context = gl as unknown as GL;
const camera = (zoom: number) => ({ lat: 13.6, lng: 123.2, zoom });
/** Programs whose trees have what they are drawn from. */
const programs = () => {
  const out = {
    emptyVao: { empty: true },
    optional: new Map([['ink-trees', {}]]),
  } as unknown as Programs;
  for (let i = 0; i < 20 && !linkTrees(context, out, camera(20)); i++);
  return out;
};

/** A frame at a zoom, over tiles with so many trees each. */
const frame = (zoom: number, counts: readonly number[], over: Partial<DrawingFrame> = {}) => {
  const metersPerPx = (156543.03 * Math.cos((13.6 * Math.PI) / 180)) / 2 ** (zoom + 1);
  const view = {
    camera: camera(zoom),
    dpr: 1,
    cellDev: { w: 8, h: 14 },
    width: 800,
    height: 600,
  };
  const layers = {
    region: [],
    tiles: counts.map((count) => ({
      tile: {},
      mesh: count ? { trees: { vao: { count }, count }, walls: { vao: { count }, count: 9 } } : {},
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
  const counts = () => gl.drawArraysInstanced.mock.calls.map(([, , corners, count]: number[]) => [corners, count]); // prettier-ignore

  it('draws each tile’s trees, a quad each', () => {
    drawTrees(context, programs(), targets, frame(20, [3, 0, 7]));
    expect(counts()).toEqual([
      [4, 3],
      [4, 7],
    ]);
    expect(given().u_slots).toEqual([101, 47]);
    expect(given().u_litter).toBe(false);
  });

  it('puts what lies and grows under them on the ground first', () => {
    const grown: unknown[] = [];
    vi.mocked(setChangedUniforms).mockImplementation((_, values) => {
      if ('u_grow' in values || 'u_litter' in values) grown.push(values.u_grow ?? values.u_litter);
    });
    drawBeds(context, programs(), targets, frame(20, [3]));
    // What fell from the trees, then the bushes' lattice, and rows along the walls.
    expect(grown).toEqual([false, true, Grow.mapped, false, Grow.bushes, Grow.walls]);
    expect(counts()).toEqual([
      [4, 3],
      [4, expect.any(Number)],
      [4, 9],
    ]);
  });

  it('leaves the map to the cells’ crowns where they are drawn', () => {
    const crowned = frame(20, [3], { crowned: true });
    drawTrees(context, programs(), targets, crowned);
    drawBeds(context, programs(), targets, crowned);
    expect(gl.drawArraysInstanced).not.toHaveBeenCalled();
  });

  it('is ready once all has linked and its shapes are painted, but not from afar', () => {
    const out = { optional: new Map() } as unknown as Programs;
    expect(linkTrees(context, out, camera(15))).toBe(true);
    expect(treesReady(context, out, camera(15))).toBe(false);
    expect(optionalProgram).not.toHaveBeenCalled();
    // The shapes are painted while the programs still compile, some at a time.
    vi.mocked(optionalProgram).mockReturnValue(undefined);
    for (let i = 0; i < 20; i++) expect(linkTrees(context, out, camera(20))).toBe(false);
    expect(gl.texSubImage2D.mock.calls.length).toBeGreaterThan(20);
    expect(treesReady(context, out, camera(20))).toBe(false);
    gl.texSubImage2D.mockClear();
    vi.mocked(optionalProgram).mockReturnValue({} as never);
    expect(linkTrees(context, out, camera(20))).toBe(true);
    expect(treesReady(context, out, camera(20))).toBe(true);
    expect(gl.texSubImage2D).not.toHaveBeenCalled();
    // Until then, the cells' crowns stand.
    expect(treesReady(context, { optional: new Map() } as unknown as Programs, camera(20))).toBe(
      false,
    );
  });

  it('knows by itself whether the legend holds the trees', () => {
    const held = new Uint32Array(2);
    drawTrees(context, programs(), targets, frame(20, [3], { focused: true, held }));
    expect(given().u_held).toBe(false);
    held[classId('tree') >>> 5]! |= 1 << (classId('tree') & 31);
    drawTrees(context, programs(), targets, frame(20, [3], { focused: true, held }));
    expect(given().u_held).toBe(true);
  });
});

it('names its characters in the shader, and leaves none unresolved', () => {
  for (const shader of [inkTreeFragment, bedFragment]) {
    const code = shader.replace(/\/\/.*/g, '');
    expect(code).not.toMatch(/['"`\\]/);
  }
  expect(inkTreeFragment).toContain(`${letter('(')} : ${letter(')')}`);
});

it('is shown in the legend by the rows of its beds and its fields', () => {
  const near = 21,
    farther = 19;
  expect(characterMeters({ lng: 0, lat: 0, zoom: near })).toBeLessThan(FITS.crops);
  expect(characterMeters({ lng: 0, lat: 0, zoom: farther })).toBeGreaterThan(FITS.crops);
  const [, beds, fields] = /else if \(bed\) \{(.*)\} else if \(field\) \{(.*)put\(/s.exec(
    bedFragment,
  )!;
  const glyphs = (code: string) => [...code.matchAll(/glyph = ([^;]+);/g)].join(' ');
  for (const [name, drawn] of [
    ['planting', glyphs(beds!)],
    ['farmland', glyphs(fields!)],
  ] as const)
    for (const zoom of [near, farther]) {
      const sample = legendEntries('dark', zoom).find(({ id }) => id === `class:${name}`)!.glyphs;
      for (const glyph of sample)
        expect(drawn, `${name} ${glyph}`).toMatch(new RegExp(`\\b${letter(glyph)}\\b`));
    }
});
