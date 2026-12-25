import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { MOST_SLAPS, wallWeatherFragment } from '../shaders/drawings/wall-weather';
import { uniformVectors } from '../shaders/uniforms.test-utils';
import type { DrawingFrame } from './frame';
import { drawWallWeather, slapUniforms, wallsWet } from './wall-weather';

vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
const drawArraysInstanced = vi.fn(),
  blitFramebuffer = vi.fn();
const gl = {
  ...{ bindFramebuffer: vi.fn(), blitFramebuffer, useProgram: vi.fn(), bindVertexArray: vi.fn() },
  drawArraysInstanced,
} as unknown as GL;
const walls = (count: number) => ({ tile: { z: 16, x: 0, y: 0 }, mesh: { walls: { count, vao: {} } } }); // prettier-ignore
const frame = (over: object = {}, weather: object = {}) =>
  ({
    shown: {},
    tilt: { middle: [400, 200], each: 0.01 },
    view: { camera: { lng: 123, lat: 13, zoom: 20 }, cellDev: { w: 8, h: 8 }, width: 800, height: 400 }, // prettier-ignore
    grid: { shiftX: 0, shiftY: 0, cols: 100, rows: 50 },
    placement: {
      toCell: (lng: number, lat: number) => [lng, lat],
      tileMatrix: () => new Float32Array(16),
    },
    layers: { tiles: [walls(3), walls(0), walls(5)] },
    scene: { width: 400, height: 200 },
    box: [8, 13],
    base: [0, 0],
    offset: [0, 0],
    slots: [100, 30],
    metersPerPx: 0.05,
    sun: null,
    daylight: 1,
    moon: 0,
    focused: false,
    theme: { uniforms: { accent: [1, 1, 1] }, map: { tables: { colors: [] } } },
    lighting: {},
    weather: { rain: 0.5, wet: 0.5, ...weather },
    ...over,
  }) as unknown as DrawingFrame;
const targets = { sub: {}, subBase: {} } as unknown as CellTargets;
const draw = (over?: object, weather?: object) => {
  drawWallWeather(gl, {} as Programs, targets, frame(over, weather));
  return drawArraysInstanced.mock.calls.length;
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue({ program: {} } as never);
});

it('asks for nothing on a flat map, from afar, in the legend’s focus, or while the walls are dry', () => {
  const dry = { rain: 0, wet: 0 };
  expect(draw({ shown: undefined })).toBe(0);
  expect(draw({ focused: true })).toBe(0);
  expect(draw({ view: { ...frame().view, camera: { lng: 123, lat: 13, zoom: 14 } } })).toBe(0);
  expect(draw({}, dry)).toBe(0);
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(blitFramebuffer).not.toHaveBeenCalled();
});

it('goes once over the walls of each tile that has some, over a copy of what is there', () => {
  expect(draw()).toBe(2);
  expect(drawArraysInstanced.mock.calls.map((call) => Number(call[3]))).toEqual([3, 5]);
  expect(blitFramebuffer).toHaveBeenCalledTimes(1);
  expect(vi.mocked(setChangedUniforms).mock.calls[0]![1]).toMatchObject({ u_rain: 0.5, u_wet: 0.5, u_slapCount: 0 }); // prettier-ignore
});

it('has something to draw while it rains, after it, under a little cloud and for as long as a flood tells', () => {
  expect(wallsWet({ rain: 0 })).toBe(false);
  expect(wallsWet({ rain: 0, wet: 0.1 })).toBe(true);
  expect(wallsWet({ rain: 0, bursts: [] })).toBe(false);
  expect(wallsWet({ rain: 0, bursts: [{}] as never })).toBe(true);
  expect(wallsWet({ rain: 0, flood: { level: 0.2, lowlands: [] } })).toBe(true);
});

it('tells of the strongest waves that slap against the walls', () => {
  const slapping = Array.from({ length: MOST_SLAPS + 3 }, (_, i) => ({ at: [i, 2] as const, age: 0.1, force: i / 10 })); // prettier-ignore
  const { u_slapCount, u_slaps } = slapUniforms(frame({ slapping }));
  expect(u_slapCount).toBe(MOST_SLAPS);
  expect(u_slaps).toHaveLength(4 * MOST_SLAPS);
  expect(u_slaps.slice(0, 4)).toEqual([8 * (MOST_SLAPS + 2), 16, 0.1, (MOST_SLAPS + 2) / 10]);
  expect(slapUniforms(frame()).u_slaps).toEqual(Array(4 * MOST_SLAPS).fill(0));
});

it('leaves the fires that will burn on the walls room for more', () => {
  expect(uniformVectors(wallWeatherFragment())).toBeLessThanOrEqual(190);
});
