import { beforeEach, expect, it, vi } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import type * as GpuModule from '../gpu';
import type { CellTargets, GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { drawScreens } from './draw';
import { SIGN_LIGHT } from './signs';

vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: () => ({}),
  setChangedUniforms: vi.fn(),
}));
const walls = vi.fn();
/** Whatever is asked of it does nothing, but for counting how often walls are drawn. */
const gl = new Proxy(
  { drawArraysInstanced: walls },
  { get: (of, name) => (name in of ? of[name as keyof typeof of] : () => ({})) },
) as unknown as GL;
const programs = { fullUniforms: false } as Programs;
const frame = (over: object = {}) =>
  ({
    shown: {},
    fresh: true,
    time: 10,
    view: { camera: { lng: 123, lat: 13, zoom: 20 }, cellDev: { w: 8, h: 8 }, width: 800, height: 400 }, // prettier-ignore
    grid: { shiftX: 0, shiftY: 0, cols: 100, rows: 50 },
    placement: { toCell: () => [0, 0], tileMatrix: () => new Float32Array(16) },
    layers: {
      tiles: [{ tile: { z: 16, x: 0, y: 0 }, mesh: { walls: { count: 2, shops: true, vao: {} } } }],
    },
    scene: { width: 400, height: 200 },
    fixtures: [],
    agents: [],
    box: [8, 13],
    base: [0, 0],
    offset: [0, 0],
    slots: [100, 30],
    metersPerPx: 0.05,
    daylight: 0,
    focused: false,
    beams: true,
    weather: { rain: 0 },
    theme: { uniforms: { accent: [1, 1, 1], awnings: [] } },
    lighting: {},
    ...over,
  }) as unknown as DrawingFrame;
const draws = (over?: object) => {
  walls.mockClear();
  drawScreens(
    gl,
    programs,
    { sub: {}, subBase: {}, crown: {} } as unknown as CellTargets,
    frame(over),
  );
  return walls.mock.calls.length;
};
const links: Record<string, object> = {};
beforeEach(() => {
  vi.mocked(optionalProgram).mockImplementation(
    (_gl, _programs, name) => (links[name] ??= { program: {} }) as never,
  );
});

it('works the light of signs out once for a view that rests, and has a look every second', () => {
  const clock = vi.spyOn(performance, 'now').mockReturnValue(10_000);
  const { layers } = frame();
  expect(draws({ layers })).toBe(1);
  clock.mockReturnValue(10_500);
  expect(draws({ layers })).toBe(0);
  clock.mockReturnValue(10_100 + 1000 * SIGN_LIGHT.stays);
  expect(draws({ layers })).toBe(1);
  // Tiles came, or the camera moved; but while the ground is what it was, so is the light on it.
  const moved = frame().layers;
  expect(draws({ layers: moved, fresh: false })).toBe(0);
  expect(draws({ layers: moved })).toBe(1);
  expect(draws({ layers: moved, cut: true })).toBe(1);
  expect(draws({ layers: moved, cut: true })).toBe(0);
  clock.mockRestore();
});

it('asks for no program and draws nothing where the map lies flat', () => {
  vi.mocked(optionalProgram).mockClear();
  expect(draws({ shown: undefined })).toBe(0);
  expect(optionalProgram).not.toHaveBeenCalled();
});
