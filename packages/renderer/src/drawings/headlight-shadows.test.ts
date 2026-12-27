import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type * as GpuModule from '../gpu';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { SHADE } from '../life/headlight-shadows';
import { optionalProgram } from '../optional-programs';
import { headlightShadeFragment, headlightShadeVertex, shadedFragment } from '../shaders/drawings/headlight-shadows'; // prettier-ignore
import { OFF_GROUND, type DrawingFrame } from './frame';
import { drawHeadlightShadows, headlightShade, packHeadlightShadows, STRIDE } from './headlight-shadows'; // prettier-ignore
import * as headlights from './headlights';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
vi.mock('./headlights', () => ({ MOST: 60, headlightsNow: vi.fn() }));

const lamps = (x: number, over: object = {}) =>
  ({ x, y: 5, way: [1, 0], light: { reach: 24, strength: 1, cool: 0.25, ...over } }) as unknown as headlights.Lamps; // prettier-ignore
const someone = { x: 20, y: 5, half: [0.35, 0.35], way: [1, 0] } as const;
const camera = { lng: 123.19, lat: 13.62, zoom: 20 };
const frame = (over: object = {}) =>
  ({
    view: { camera, cellDev: { w: 3, h: 5 }, width: 800, height: 400 },
    grid: { shiftX: 0, shiftY: 0 },
    placement: { tileMatrix: () => Array<number>(16).fill(1) },
    scene: {},
    base: [0, 0],
    offset: [0, 0],
    theme: { uniforms: { accent: [1, 1, 1] } },
    box: [7, 12],
    slots: [30, 20],
    metersPerPx: 0.1,
    framebuffer: 'picks',
    groundPicks: 'ground',
    fixtures: [],
    layers: { tiles: [], region: [] },
    daylight: 0,
    moon: 0,
    focused: false,
    ...over,
  }) as unknown as DrawingFrame;

type Spies = Record<'draw' | 'full' | 'bind' | 'freed' | 'stencil', Mock>;
let spies: Spies;
let gl: GL;
const links = new Map<string, object>();
const programs = { emptyVao: 'empty' } as unknown as Programs;
const targets = { cols: 10, rows: 10, sub: {}, subBase: {} } as unknown as CellTargets;
beforeEach(() => {
  vi.clearAllMocks();
  links.clear();
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) => {
    if (!links.has(name)) links.set(name, { program: name });
    return links.get(name) as never;
  });
  vi.mocked(headlights.headlightsNow).mockReturnValue({
    ...{ beams: 'beams', was: 'was' },
    ...{ lamps: [lamps(10), lamps(30)], standing: [someone] },
  });
  spies = { draw: vi.fn(), full: vi.fn(), bind: vi.fn(), freed: vi.fn(), stencil: vi.fn() };
  const known: Record<string, unknown> = {
    drawArraysInstanced: spies.draw,
    drawArrays: spies.full,
    bindFramebuffer: spies.bind,
    deleteTexture: spies.freed,
    stencilFunc: spies.stencil,
  };
  gl = new Proxy(known, {
    get: (known, key: string) => (known[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
});

it('has none by day, in the legend’s focus, or where they would be specks', () => {
  const zoomed = (zoom: number) => headlightShade(frame({ view: { camera: { ...camera, zoom } } }));
  expect(headlightShade(frame())).toBe(1);
  expect(headlightShade(frame({ daylight: 0.6 }))).toBe(0);
  expect(headlightShade(frame({ focused: true }))).toBe(0);
  expect(zoomed(19)).toBe(1);
  expect(zoomed(17)).toBe(0);
});

it('packs each vehicle whose light shows, with who stands in it', () => {
  const out = new Float32Array(3 * STRIDE);
  const all = [lamps(10), lamps(12, { strength: 0.01 }), lamps(30)];
  expect(packHeadlightShadows(out, all, [someone], [], 10, 0.5)).toBe(2);
  expect([...out.subarray(0, 4)]).toEqual([100, 50, 1, 0]);
  expect([...out.subarray(6, 8)]).toEqual([0.5, 0.25]);
  // Straight ahead, some 10 m off; and the other one has passed them.
  expect([...out.subarray(8, 10)]).toEqual([1, 0]);
  expect(out[10]).toBeGreaterThan(10);
  expect([...out.subarray(12, STRIDE)].every((n) => !n)).toBe(true);
  expect(out[STRIDE]).toBe(300);
  expect([...out.subarray(STRIDE + 8, 2 * STRIDE)].every((n) => !n)).toBe(true);
  // Lamps that a driver blinks don't light up all that is round them.
  packHeadlightShadows(out, [lamps(10, { strength: 1.6 })], [], [], 10, 1);
  expect(out[6]).toBe(1);
});

it('asks for no program without headlights', () => {
  vi.mocked(headlights.headlightsNow).mockReturnValue(undefined);
  drawHeadlightShadows(gl, programs, targets, frame());
  expect(optionalProgram).not.toHaveBeenCalled();
});

it('draws all of them in one go, keeps off crowns and what stands, and leaves the picks bound', () => {
  drawHeadlightShadows(gl, programs, targets, frame());
  expect(spies.draw).toHaveBeenCalledExactlyOnceWith('TRIANGLE_STRIP', 0, 4, 2);
  expect(spies.full).toHaveBeenCalledOnce();
  expect(spies.stencil).toHaveBeenCalledExactlyOnceWith('EQUAL', 0, OFF_GROUND);
  expect(spies.bind).toHaveBeenLastCalledWith('FRAMEBUFFER', 'picks');
});

it('keeps its target until the screen has another size', () => {
  const draw = (over = {}) => drawHeadlightShadows(gl, programs, targets, frame(over));
  draw();
  draw();
  expect(createTexture).toHaveBeenCalledOnce();
  draw({ slots: [31, 20] });
  expect(createTexture).toHaveBeenCalledTimes(2);
  expect(spies.freed).toHaveBeenCalledOnce();
});

it('waits for both programs', () => {
  vi.mocked(optionalProgram).mockImplementation((_gl, _programs, name) =>
    name === 'headlight-shaded' ? undefined : ({ program: name } as never),
  );
  drawHeadlightShadows(gl, programs, targets, frame());
  expect(spies.draw).not.toHaveBeenCalled();
});

it('gives its shaders all they ask for', () => {
  drawHeadlightShadows(gl, programs, targets, frame());
  const [cast, shaded] = vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values);
  const asked = (source: string) => [...source.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!); // prettier-ignore
  expect(asked(headlightShadeVertex + headlightShadeFragment).filter((name) => !(name in cast!))).toEqual([]); // prettier-ignore
  expect(asked(shadedFragment).filter((name) => !(name in shaded!))).toEqual([]);
  // No more than any machine has room for: 16 attributes, and 15 between the shaders.
  expect(STRIDE / 4).toBeLessThanOrEqual(15);
  expect(STRIDE).toBe(8 + 4 * SHADE.casters);
  // Every character in it is one of the map's by now.
  expect(shadedFragment.replace(/\/\/.*/g, '')).not.toMatch(/['"`\\]/);
});
