import { beforeEach, expect, it, vi } from 'vitest';
import { LINES } from '../characters';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { SKY } from '../life/sky';
import { optionalProgram } from '../optional-programs';
import { LETTERS } from '../shaders/ascii';
import { SUNLIT, TUFTS } from '../shaders/drawings/sunshine';
import type { DrawingFrame } from './frame';
import { goldenLight } from './gold';
import { sunshine } from './shade';
import { drawSunshine } from './sunshine';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('./streets', () => ({ placeUniforms: () => ({}) }));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'sun' })) }));

const given = (
  altitude: number,
  weather: Partial<DrawingFrame['weather']> = {},
  focused = false,
): number =>
  sunshine({
    sun: { altitude, azimuth: 180 },
    weather: { rain: 0, wind: null, ...weather },
    focused,
  });

it('is there once the sun is up, and leaves the golden hour its own light', () => {
  for (const altitude of [-30, 0, 3, 5]) expect(given(altitude)).toBe(0);
  for (const altitude of [20, 45, 89]) expect(given(altitude)).toBe(1);
  for (let altitude = 0; altitude < 30; altitude += 0.1) {
    expect(given(altitude + 0.1)).toBeGreaterThanOrEqual(given(altitude));
    // They change places: never both in full.
    expect(given(altitude) + goldenLight(altitude).light).toBeLessThan(1.5);
  }
});

it('is gone under a closed sky, in the rain, behind the mountain and in the legend’s focus', () => {
  expect(given(60, { cloudCover: SKY.maxCover })).toBe(1);
  expect(given(60, { cloudCover: 1 })).toBe(0);
  expect(given(60, { rain: 0.5 })).toBe(0);
  // Rain while the sun shines leaves it its light.
  expect(given(60, { rain: 0.5, gloom: 0 })).toBe(1);
  expect(given(60, { shaded: 1 })).toBe(0);
  expect(given(60, { fog: 1 })).toBeLessThan(0.5);
  expect(given(60, {}, true)).toBe(0);
  expect(sunshine({ sun: null, weather: { rain: 0, wind: null }, focused: false })).toBe(0);
});

it('makes the ground fuller, and leaves lines as they are', () => {
  const lines: string[] = Object.values(LINES);
  for (const [from, to] of Object.values(SUNLIT).flat()) {
    expect(LETTERS).toContain(from);
    expect(LETTERS).toContain(to);
    expect(lines).not.toContain(from);
    expect(lines).not.toContain(to);
  }
});

it('has tufts of grass that are a few characters wide at every zoom', () => {
  const { small, middle, large, near, far } = TUFTS;
  // From the closest that a character gets to where streets turn into lines, m.
  for (const [size, from, to] of [
    [small, 0.3, near[1]],
    [middle, near[0], far[1]],
    [large, far[0], 4],
  ] as const) {
    expect(size / to).toBeGreaterThan(2);
    expect(size / from).toBeLessThan(15);
  }
});

const gl = {
  TRIANGLES: 'TRIANGLES',
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  bindFramebuffer: vi.fn(),
  blitFramebuffer: vi.fn(),
  activeTexture: vi.fn(),
  bindTexture: vi.fn(),
  copyTexSubImage2D: vi.fn(),
  drawArrays: vi.fn(),
};
const draw = (zoom: number, altitude: number, programs: Partial<Programs> = {}) => {
  const frame = {
    view: { camera: { lng: 123.19, lat: 13.62, zoom }, cellDev: { w: 8, h: 14 } },
    grid: { shiftX: 0, shiftY: 0 },
    slots: [20, 10],
    base: [0, 0],
    box: [8, 14],
    metersPerPx: 0.1,
    sun: { altitude, azimuth: 180 },
    weather: { rain: 0, wind: null },
    shadows: 1,
    focused: false,
    lighting: { u_meterOrigin: [5, 7], u_meterStep: [0.8, 1.4] },
  };
  drawSunshine(
    gl as unknown as GL,
    programs as Programs,
    { glyphTex: 'glyphs', shadeTex: 'cells' } as unknown as CellTargets,
    frame as unknown as DrawingFrame,
  );
};
beforeEach(() => vi.clearAllMocks());

it('asks for its program only while the sun shines, and once there are streets to leave dark', () => {
  draw(19, 2, { roads: {} as never });
  draw(19, 60);
  expect(optionalProgram).not.toHaveBeenCalled();
  draw(19, 60, { roads: {} as never, shadows: { texture: 'shadows' } as never });
  expect(gl.drawArrays).toHaveBeenCalledOnce();
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({
    u_casts: 'shadows',
    u_shades: true,
    u_shade: 'cells',
    u_afar: false,
    u_sunny: 1,
    u_meterOrigin: [5, 7],
    u_meterStep: [0.8, 1.4],
  });
  // From afar a street is a line, and needs none.
  draw(16, 60);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({
    u_casts: 'glyphs',
    u_shades: false,
    u_afar: true,
  });
});
