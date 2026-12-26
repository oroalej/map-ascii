import { beforeEach, expect, it, vi } from 'vitest';
import { LINES } from '../characters';
import { classId, type RenderClass } from '../classes';
import type * as GpuModule from '../gpu';
import { prepareProgram, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { SKY } from '../life/sky';
import { cloudFragment, DIMMER, THINNER } from '../shaders/drawings/clouds';
import { LETTERS } from '../shaders/ascii';
import { leanGlsl } from '../shaders/lean';
import { shadowFragment } from '../shaders/shadows';
import { cloudDepth, grows, shadeGround } from './clouds';
import type { DrawingFrame } from './frame';
import * as shade from './shade';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  prepareProgram: vi.fn(),
}));
vi.mock('./shade', async (load) => ({
  ...(await load<typeof shade>()),
  sunShade: vi.fn(() => 0),
  castShade: vi.fn(),
}));

const camera = (zoom: number) => ({ lng: 123.19, lat: 13.62, zoom });
const some = { cloudCover: 0.5, cloudDetail: true };

it('is as dark as the sun is bright, and not at all where nobody would see it', () => {
  expect(cloudDepth(camera(18), some, 1)).toBe(1);
  expect(cloudDepth(camera(18), some, 0.4)).toBeCloseTo(0.4);
  expect(cloudDepth(camera(18), some, 0)).toBe(0);
  expect(cloudDepth(camera(18), { ...some, cloudCover: 0 }, 1)).toBe(0);
  expect(cloudDepth(camera(18), { ...some, cloudDetail: false }, 1)).toBe(0);
  // On a mountain with clouds of its own they step back for those.
  expect(cloudDepth(camera(18), { ...some, cloudShadows: 0.25 }, 1)).toBeCloseTo(0.25);
  // Behind the mountain the sun is not up yet, so no cloud throws one.
  expect(cloudDepth(camera(18), { ...some, shaded: 1 }, 1)).toBe(0);
  // From far up a cloud is a speck.
  expect(cloudDepth(camera(16), some, 1)).toBe(1);
  expect(cloudDepth(camera(13), some, 1)).toBe(0);
});

it('fades as the sky closes, when all of the ground is as dim', () => {
  const at = (cloudCover: number) => cloudDepth(camera(18), { ...some, cloudCover }, 1);
  expect(at(SKY.maxCover)).toBe(1);
  expect(at((SKY.maxCover + 1) / 2)).toBeCloseTo(0.5);
  expect(at(1)).toBe(0);
});

it('comes out as the dawn’s fog lifts', () => {
  const at = (fog: number) => cloudDepth(camera(18), { ...some, fog }, 1);
  expect(at(0.7)).toBeCloseTo(shade.SHADE.soft);
  expect(at(0.3)).toBeGreaterThan(at(0.5));
  expect(at(0.04)).toBe(1);
});

it('thins only what grows and the bare earth, and never into a line', () => {
  const thinned = (name: RenderClass) => grows[classId(name)] === 1;
  expect((['terrain', 'grass', 'farmland', 'tree_crown'] as const).every(thinned)).toBe(true);
  const kept = ['road_major', 'road_minor', 'path', 'parking', 'building', 'water_river'] as const;
  expect(kept.some(thinned)).toBe(false);
  // Roofs stand over what somebody on the street shades.
  expect(grows[classId('building')]).toBe(2);
  expect(grows[classId('road_minor')]).toBe(0);
  for (const [from, to] of [...THINNER, ...DIMMER]) {
    expect(LETTERS).toContain(to);
    expect(Object.values(LINES), from).not.toContain(from);
    expect(Object.values(LINES), from).not.toContain(to);
  }
  expect(cloudFragment()).toContain(`if (glyph == ${LETTERS.indexOf('"')})`);
});

const drawArrays = vi.fn();
const stencilFunc = vi.fn();
const gl = {
  TRIANGLES: 'TRIANGLES',
  STENCIL_TEST: 'STENCIL_TEST',
  EQUAL: 'EQUAL',
  KEEP: 'KEEP',
  enable: vi.fn(),
  disable: vi.fn(),
  viewport: vi.fn(),
  stencilFunc,
  stencilOp: vi.fn(),
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArrays,
} as unknown as GL;
const targets = { sub: {}, subBase: {} } as CellTargets;
const frame = (over: Partial<DrawingFrame> = {}) =>
  ({
    view: { camera: camera(18), cellDev: { w: 5, h: 9 } },
    grid: {},
    scene: {},
    base: [0, 0],
    slots: [20, 10],
    box: [8, 14],
    metersPerPx: 0.1,
    theme: { uniforms: {} },
    daylight: 1,
    moon: 0,
    focused: false,
    weather: { ...some, cloudSeed: 7, cloudOffset: [4, 5], meterOrigin: [1, 2], meterStep: [3, 4] },
    ...over,
  }) as unknown as DrawingFrame;
const ground = 'ground' as unknown as WebGLTexture;
let programs: Programs;
const paint = (over?: Partial<DrawingFrame>, shake?: [number, number]) =>
  shadeGround(gl, programs, targets, frame(over), ground, shake);
beforeEach(() => {
  vi.clearAllMocks();
  programs = { optional: new Map(), emptyVao: 'vao' } as unknown as Programs;
});

it('draws nothing until its program has linked', () => {
  let ready = false;
  vi.mocked(prepareProgram).mockReturnValue({
    ready: () => ready,
    finish: () => ({ program: 'clouds', uniformSetters: {} }),
    cancel: () => {},
  });
  expect(paint()).toBe(false);
  expect(paint()).toBe(false);
  expect(drawArrays).not.toHaveBeenCalled();
  ready = true;
  expect(paint()).toBe(true);
  expect(prepareProgram).toHaveBeenCalledOnce();
  expect(drawArrays).toHaveBeenCalledExactlyOnceWith('TRIANGLES', 0, 3);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({
    u_ground: ground,
    u_cloudCover: 0.5,
    u_cloudSeed: 7,
    u_cloudOffset: [4, 5],
    u_cloudDepth: 1,
    u_meterOrigin: [1, 2],
    u_meterStep: [3, 4],
    u_shake: [0, 0],
    u_grows: grows,
  });
  paint({}, [2, -1]);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({ u_shake: [2, -1] });
});

it('lets a low sun shine in under the clouds', () => {
  const info = { program: 'clouds', uniformSetters: {} };
  programs.optional = new Map([['ascii-clouds', { info }]]);
  const under = (altitude: number) => {
    paint({ sunAt: { azimuth: 245, altitude } });
    return vi.mocked(setChangedUniforms).mock.lastCall![1].u_cloudDepth as number;
  };
  expect(under(40)).toBe(1);
  expect(under(13)).toBe(1);
  expect(under(9)).toBeLessThan(1);
  expect(under(2)).toBeLessThan(under(9));
  expect(under(2)).toBeGreaterThan(0.2);
});

it('asks for no program at night, or while the legend has something in focus', () => {
  expect(paint({ daylight: 0 })).toBe(false);
  expect(paint({ focused: true })).toBe(false);
  expect(prepareProgram).not.toHaveBeenCalled();
});

it('grays the ground on a gray day, crowns and all, and nobody’s shadow is on it', () => {
  const info = { program: 'clouds', uniformSetters: {} };
  programs.optional = new Map([['ascii-clouds', { info }]]);
  const gray = { ...some, cloudCover: 1, gray: 1 } as never;
  const drawn = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
  expect(paint({ weather: gray })).toBe(true);
  expect(drawn()).toMatchObject({ u_gray: 1, u_cloudDepth: 0, u_dark: [0, 0], u_moonDark: 0 });
  expect(drawArrays).toHaveBeenCalledOnce();
  // As far as there is daylight to be gray, and not over what the legend has in focus.
  paint({ weather: gray, daylight: 0.5 });
  expect(drawn()).toMatchObject({ u_gray: 0.5 });
  expect(paint({ weather: gray, daylight: 0 })).toBe(false);
  expect(paint({ weather: gray, focused: true })).toBe(false);
});

it('shades the ground under the moon, from close up, and none of the crowns', () => {
  const info = { program: 'clouds', uniformSetters: {} };
  programs.optional = new Map([['ascii-clouds', { info }]]);
  const cast = 'casts';
  programs.shadows = { texture: cast } as never;
  const moon = { sun: null, daylight: 0, moonCast: { azimuth: 180, altitude: 60, shade: 0.8 } };
  const drawn = () => vi.mocked(setChangedUniforms).mock.calls.splice(0);
  expect(paint({ ...moon, shadows: 1 })).toBe(true);
  const [ground_, crowns] = drawn().map(([, uniforms]) => uniforms);
  expect(ground_).toMatchObject({ u_casts: cast, u_moonDark: 0.8, u_dark: [0, 0], u_gray: 0 });
  // Away from the moon, which stands in the south.
  expect((ground_!.u_sunFall as number[])[1]).toBeCloseTo(-1);
  expect(crowns).toEqual({ u_dark: [0, 0], u_moonDark: 0 });
  expect(paint({ ...moon, shadows: 0 })).toBe(false);
  expect(paint({ ...moon, shadows: 1, focused: true })).toBe(false);
  expect(paint({ ...moon, shadows: 1, view: { camera: camera(14) } as never })).toBe(false);
  expect(paint({ ...moon, shadows: 1, moonCast: undefined })).toBe(false);
});

it('shades the ground’s characters, and none of the crowns over them', () => {
  const info = { program: 'clouds', uniformSetters: {} };
  programs.optional = new Map([['ascii-clouds', { info }]]);
  vi.mocked(shade.sunShade).mockReturnValue(0.8);
  const trees = 'trees';
  programs.shadows = { texture: trees } as never;
  const clear = { cloudCover: 0 } as never;
  const dark = () => {
    const calls = vi.mocked(setChangedUniforms).mock.calls.splice(0);
    return calls.map(([, uniforms]) => uniforms.u_dark);
  };
  // Those of trees come in with the layer they are drawn in.
  expect(paint({ weather: clear, shadows: 0.5 })).toBe(true);
  expect(vi.mocked(setChangedUniforms).mock.calls[0]![1]).toMatchObject({ u_shade: ground, u_casts: trees }); // prettier-ignore
  expect(dark()).toEqual([
    [0, 0.4],
    [0, 0],
  ]);
  expect(stencilFunc.mock.calls.map(([, mark]) => mark as number)).toEqual([0, 1]);
  expect(drawArrays).toHaveBeenCalledTimes(2);
  // Trees lean in the wind, and what they cast with them.
  const wind = { dir: [0, 1], strength: 0.7 };
  paint({ weather: { cloudCover: 0, wind, gustOffset: [8, 9] } as never, shadows: 1 });
  expect(vi.mocked(setChangedUniforms).mock.calls[0]![1]).toMatchObject({ u_wind: 0.7, u_windDir: [0, 1], u_gustOffset: [8, 9] }); // prettier-ignore
  // On the characters as in the scene under them, or one would show beside the other.
  for (const shader of [cloudFragment(), shadowFragment]) {
    expect(shader).toContain(leanGlsl);
    expect(shader).toMatch(/leanAt\((at|screen), (meters|m), /);
  }
  dark();
  // Those of whoever moves need no such layer.
  vi.mocked(shade.castShade).mockReturnValue('movers');
  expect(paint({ weather: clear })).toBe(true);
  expect(vi.mocked(setChangedUniforms).mock.calls[0]![1]).toMatchObject({ u_shade: 'movers', u_casts: ground }); // prettier-ignore
  expect(dark()[0]).toEqual([0.8, 0]);
  // Until there is a program to draw it with, nothing is cast: whoever moves goes by that.
  vi.mocked(shade.castShade).mockClear();
  programs.optional.set('ascii-clouds', { failed: true });
  expect(paint({ weather: clear, shadows: 1 })).toBe(false);
  expect(shade.castShade).not.toHaveBeenCalled();
  // At night nobody asks for either.
  vi.mocked(shade.sunShade).mockReturnValue(0);
  vi.mocked(shade.castShade).mockClear();
  expect(paint({ weather: clear, shadows: 1 })).toBe(false);
  expect(shade.castShade).not.toHaveBeenCalled();
});
