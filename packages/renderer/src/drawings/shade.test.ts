import { beforeEach, expect, it, vi, type Mock } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { SKY } from '../life/sky';
import type { DrawingFrame } from './frame';
import { castShade, casters, feetUniforms, SHADE, sunShade } from './shade';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));

const camera = (zoom: number) => ({ lng: 123.19, lat: 13.62, zoom });
const sun = { azimuth: 90, altitude: 45 };
const light = { sun, daylight: 1, focused: false, weather: { rain: 0, wind: null } } as Pick<DrawingFrame, 'sun' | 'daylight' | 'focused' | 'weather'>; // prettier-ignore

it('is as dark as the sun stands and shines, and none where shadows would be specks', () => {
  const dark = (over: object, zoom = 20) => sunShade(camera(zoom), { ...light, ...over });
  expect(dark({})).toBe(1);
  expect(dark({ sun: null })).toBe(0);
  expect(dark({ sun: { azimuth: 90, altitude: 1 } })).toBe(0);
  expect(dark({ sun: { azimuth: 90, altitude: 7 } })).toBeCloseTo(0.5);
  // Where the map leans, a low sun still gives one that climbs the walls.
  expect(dark({ sun: { azimuth: 90, altitude: 8 }, shown: {} })).toBe(1);
  expect(dark({ focused: true })).toBe(0);
  expect(dark({}, 16)).toBe(0);
  const sky = (cloudCover: number, rain = 0) => dark({ weather: { cloudCover, rain } });
  expect(sky(SKY.maxCover)).toBe(1);
  // A sky that has closed leaves none; one with the sun out over the rain does.
  expect(sky(0.9)).toBeGreaterThan(0);
  expect(sky(0.9)).toBeLessThan(0.5);
  expect(sky(1)).toBe(0);
  expect(sky(0.2, 0.3)).toBeGreaterThan(0.7);
  expect(dark({ weather: { rain: 0, shaded: 1 } })).toBe(0);
  // They come out as the morning's fog lifts.
  const fog = [0.8, 0.4, 0.2, 0].map((fog) => dark({ weather: { rain: 0, fog } }));
  expect(fog[0]).toBeCloseTo(SHADE.soft);
  expect(fog).toEqual([...fog].sort((a, b) => a - b));
  expect(fog[3]).toBe(1);
});

type Spies = Record<string, unknown> & Record<'draw' | 'bind' | 'freed' | 'data', Mock>;
let spies: Spies;
let gl: GL;
let programs: Programs;
const targets = { sub: {}, subBase: {} } as CellTargets;
const none = 'none' as unknown as WebGLTexture;
const frame = (over: object = {}) =>
  ({
    ...light,
    view: { camera: camera(20), cellDev: { w: 5, h: 9 } },
    grid: {},
    scene: {},
    base: [0, 0],
    theme: { uniforms: {} },
    box: [8, 16],
    slots: [30, 20],
    metersPerPx: 0.1,
    framebuffer: 'picks',
    ...over,
  }) as unknown as DrawingFrame;
beforeEach(() => {
  vi.clearAllMocks();
  casters.clear();
  spies = { draw: vi.fn(), bind: vi.fn(), freed: vi.fn(), data: vi.fn() };
  Object.assign(spies, {
    drawArraysInstanced: spies.draw,
    bindFramebuffer: spies.bind,
    deleteTexture: spies.freed,
    bufferData: spies.data,
  });
  gl = new Proxy(spies as Record<string, unknown>, {
    get: (known, key: string) => (known[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
  const info = { program: {}, uniformSetters: {} };
  programs = { optional: new Map([['shade', { info }]]) } as unknown as Programs;
});

it('draws all who cast in one go, away from the sun, and leaves the picks bound', () => {
  for (let i = 0; i < 300; i++) casters.add(i, 0, i, 2, 1, 0, 0, 1, 0, 1.5);
  expect(casters.all()).toHaveLength(300);
  expect(casters.all()[299]).toEqual([299, 2, 1, 0, 0, 1, 0, 1.5, 0]);
  const texture = castShade(gl, programs, targets, frame());
  expect(texture).toBeDefined();
  expect(spies.draw).toHaveBeenCalledExactlyOnceWith('TRIANGLE_STRIP', 0, 4, 300);
  expect(spies.bind).toHaveBeenLastCalledWith('FRAMEBUFFER', 'picks');
  // The sun is in the east: a shadow of a m goes 10 px west, over characters of 8.
  const { u_fall: fall } = vi.mocked(setChangedUniforms).mock.lastCall![1] as { u_fall: number[] };
  expect(fall[0]).toBeCloseTo(-10 / 8, 4);
  expect(fall[1]).toBeCloseTo(0, 4);
  expect(feetUniforms(frame(), none)).toEqual({ u_shade: texture, u_shaded: 1 });
});

it('leaves out what those cast who are not to be seen', () => {
  for (let i = 0; i < 5; i++) casters.add(i - 1, 0, i, 2, 1, 0, 0, 1, 0, 1.5);
  casters.drop(new Set([0, 2]));
  // Those off the screen are none of the instances, and stay.
  expect(casters.all().map(([x]) => x)).toEqual([0, 2, 4]);
});

it('casts something at noon too, when the sun is right above', () => {
  casters.add(0, 0, 4, 2, 1, 0, 0, 1, 0, 1.5);
  castShade(gl, programs, targets, frame({ sun: { azimuth: 0, altitude: 90 } }));
  const { u_fall: fall } = vi.mocked(setChangedUniforms).mock.lastCall![1] as { u_fall: number[] };
  expect(fall[1]).toBeCloseTo((SHADE.least * 10) / 16, 4);
});

it('keeps its target until the screen has another size', () => {
  casters.add(0, 0, 4, 2, 1, 0, 0, 1, 0, 1.5);
  const first = castShade(gl, programs, targets, frame());
  expect(castShade(gl, programs, targets, frame())).toBe(first);
  expect(spies.freed).not.toHaveBeenCalled();
  expect(castShade(gl, programs, targets, frame({ slots: [31, 20] }))).not.toBe(first);
  expect(spies.freed).toHaveBeenCalledExactlyOnceWith(first);
});

it('draws nothing without anybody, without a sun, or until its program has linked', () => {
  expect(castShade(gl, programs, targets, frame())).toBeUndefined();
  casters.add(0, 0, 4, 2, 1, 0, 0, 1, 0, 1.5);
  expect(castShade(gl, programs, targets, frame({ sun: null }))).toBeUndefined();
  programs.optional = new Map([['shade', { failed: true }]]);
  expect(castShade(gl, programs, targets, frame())).toBeUndefined();
  expect(spies.draw).not.toHaveBeenCalled();
  expect(feetUniforms(frame(), none)).toEqual({ u_shade: none, u_shaded: 0 });
});
