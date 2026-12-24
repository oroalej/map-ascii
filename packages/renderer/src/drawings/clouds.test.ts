import { beforeEach, expect, it, vi } from 'vitest';
import { LINES } from '../characters';
import { classId, type RenderClass } from '../classes';
import type * as GpuModule from '../gpu';
import { prepareProgram, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { SKY } from '../life/sky';
import { cloudFragment, THINNER } from '../shaders/drawings/clouds';
import { LETTERS } from '../shaders/ascii';
import { cloudDepth, grows, shadeGround } from './clouds';
import type { DrawingFrame } from './frame';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  prepareProgram: vi.fn(),
}));

const camera = (zoom: number) => ({ lng: 123.19, lat: 13.62, zoom });
const some = { cloudCover: 0.5, cloudDetail: true };

it('is as dark as the sun is bright, and not at all where nobody would see it', () => {
  expect(cloudDepth(camera(18), some, 1)).toBe(1);
  expect(cloudDepth(camera(18), some, 0.4)).toBeCloseTo(0.4);
  expect(cloudDepth(camera(18), some, 0)).toBe(0);
  expect(cloudDepth(camera(18), { ...some, cloudCover: 0 }, 1)).toBe(0);
  expect(cloudDepth(camera(18), { ...some, cloudDetail: false }, 1)).toBe(0);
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

it('thins only what grows and the bare earth, and never into a line', () => {
  const thinned = (name: RenderClass) => grows[classId(name)] === 1;
  expect((['terrain', 'grass', 'farmland', 'tree_crown'] as const).every(thinned)).toBe(true);
  const kept = ['road_major', 'road_minor', 'path', 'parking', 'building', 'water_river'] as const;
  expect(kept.some(thinned)).toBe(false);
  for (const [from, to] of THINNER) {
    expect(LETTERS).toContain(to);
    expect(Object.values(LINES), from).not.toContain(from);
    expect(Object.values(LINES), from).not.toContain(to);
  }
  expect(cloudFragment()).toContain(`if (glyph == ${LETTERS.indexOf('"')})`);
});

const drawArrays = vi.fn();
const gl = {
  TRIANGLES: 'TRIANGLES',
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
    theme: { uniforms: {} },
    daylight: 1,
    moon: 0,
    focused: false,
    weather: { ...some, cloudSeed: 7, cloudOffset: [4, 5], meterOrigin: [1, 2], meterStep: [3, 4] },
    ...over,
  }) as unknown as DrawingFrame;
const ground = 'ground' as unknown as WebGLTexture;
let programs: Programs;
const shade = (over?: Partial<DrawingFrame>, shake?: [number, number]) =>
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
  expect(shade()).toBe(false);
  expect(shade()).toBe(false);
  expect(drawArrays).not.toHaveBeenCalled();
  ready = true;
  expect(shade()).toBe(true);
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
  shade({}, [2, -1]);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({ u_shake: [2, -1] });
});

it('asks for no program at night, or while the legend has something in focus', () => {
  expect(shade({ daylight: 0 })).toBe(false);
  expect(shade({ focused: true })).toBe(false);
  expect(prepareProgram).not.toHaveBeenCalled();
});
