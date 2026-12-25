import { packHills, type Hills, type Relief } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { Drawing, DrawingFrame } from '../drawings/frame';
import type * as FrameModule from '../drawings/frame';
import type * as GpuModule from '../gpu';
import { setChangedUniforms } from '../gpu';
import { optionalProgram } from '../optional-programs';
import { drawHills, hillField, hillLight, HILLS, hillsIn } from './hills';
import { hillFragment } from './hills-shader';
import { MountainShadow } from './horizon';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => 'texture'),
}));
vi.mock('../drawings/frame', async (load) => ({
  ...(await load<typeof FrameModule>()),
  copyPicks: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'hills' })) }));
beforeEach(() => vi.clearAllMocks());

/** Flat in the west, and from its middle on ridges from north to south, 12 cells apart. */
const cols = 96,
  rows = 32;
const heights = Array.from({ length: cols * rows }, (_, i) => {
  const col = i % cols;
  return col < 48 ? 0 : 2 * Math.abs(((col - 48) % 12) - 6);
});
const hills: Hills = { bounds: [123, 13.6, 123.07, 13.62], cols, rows, unit: 10, steps: packHills(heights, cols) }; // prettier-ignore
const field = hillField(hills);
const slope = (col: number, row = 16) =>
  [0, 1].map((of) => field.data[4 * (row * cols + col) + of]! - 128);

describe('how the slopes lie', () => {
  it('has the two sides of a ridge the other way round, and none on the flat', () => {
    // Down from the ridge at 60 to the ravine at 66, and up to the next.
    expect(slope(63)[0]).toBeLessThan(-10);
    expect(slope(69)[0]).toBeGreaterThan(10);
    expect(slope(20)).toEqual([0, 0]);
    expect(Math.abs(slope(63)[1]!)).toBeLessThan(2);
  });
  it('has ridges stand out of the land around, and ravines lie in it', () => {
    const out = (col: number) => field.data[4 * (16 * cols + col) + 2]! - 128;
    expect(out(72)).toBeGreaterThan(20);
    expect(out(66)).toBeLessThan(-20);
    expect(out(20)).toBe(0);
  });
  it('tells which views have any', () => {
    expect(hillsIn(field, [123.04, 13.605, 123.06, 13.615])).toBe(true);
    expect(hillsIn(field, [123.001, 13.605, 123.01, 13.615])).toBe(false);
  });
});

describe('the light on them', () => {
  const light = (azimuth: number, altitude: number, over: object = {}) =>
    hillLight({
      sun: altitude > 0 ? { azimuth, altitude } : null,
      sunAt: { azimuth, altitude },
      moonCast: undefined,
      daylight: altitude > 0 ? 1 : 0,
      weather: { rain: 0, wind: null },
      ...over,
    });
  it('comes from the sun, longer and golder the lower that is', () => {
    const [morning, noon, evening] = [light(90, 12), light(150, 80), light(270, 12)];
    expect(morning.way[0]).toBeGreaterThan(0.8);
    expect(evening.way[0]).toBeLessThan(-0.8);
    expect(Math.hypot(...noon.way)).toBeLessThan(0.4 * Math.hypot(...morning.way));
    expect(noon.gold).toBe(0);
    // The sky's share stays.
    expect(noon.sky).toBe(morning.sky);
    expect(light(90, -30).sky).toBe(0);
    expect(light(90, 5).gold).toBeGreaterThan(0.8);
  });
  it('is flat under a closed sky and gone at night, but for a bright moon', () => {
    const open = Math.hypot(...light(90, 30).way);
    expect(Math.hypot(...light(90, 30, { weather: { rain: 0, wind: null, cloudCover: 1 } }).way)).toBeLessThan(0.5 * open); // prettier-ignore
    expect(Math.hypot(...light(90, -30).way)).toBe(0);
    const moonCast = { azimuth: 90, altitude: 30, shade: 1 };
    const moonlit = Math.hypot(...light(270, -30, { moonCast }).way);
    expect(moonlit).toBeGreaterThan(0.2);
    expect(moonlit).toBeLessThan(HILLS.moon * open * 1.05);
  });
  it('goes over from the sun to the moon without a jump', () => {
    const moonCast = { azimuth: 90, altitude: 45, shade: 0.01 };
    const dusk = { daylight: 0.4 };
    const [without, moonrise] = [light(280, -2, dusk), light(280, -2, { ...dusk, moonCast })];
    expect(Math.hypot(...moonrise.way)).toBeCloseTo(Math.hypot(...without.way), 1);
  });
});

describe('the drawing', () => {
  const relief: Relief = {
    bounds: hills.bounds,
    cols: 2,
    rows: 2,
    unit: 10,
    heights: [0, 1, 0, 1],
  };
  const drawArrays = vi.fn();
  const gl = new Proxy(
    { drawArrays },
    { get: (all, name) => all[name as 'drawArrays'] ?? vi.fn() },
  );
  const draw = (over: object = {}) =>
    drawHills(
      [gl, { emptyVao: 'empty' }, { sub: {}, subBase: {} }, {
        metersPerPx: 9,
        box: [7, 12],
        base: [0, 0],
        offset: [0, 0],
        scene: { texture: 'scene', width: 350, height: 360 },
        view: { camera: { lng: 123.05, lat: 13.61, zoom: 15 }, dpr: 1, cellDev: { w: 7, h: 12 } },
        grid: { shiftX: 0, shiftY: 0 },
        placement: { toCell: (lng: number, lat: number) => [(lng - 123) * 1e4, (13.7 - lat) * 1e4] },
        theme: { uniforms: { accent: [1, 1, 1] } },
        sun: { azimuth: 90, altitude: 20 },
        sunAt: { azimuth: 90, altitude: 20 },
        weather: { rain: 0, wind: null },
        daylight: 1,
        focused: false,
        picks: 'picks',
        ...over,
      } as unknown as DrawingFrame] as unknown as Parameters<Drawing>,
      field,
      relief,
      new MountainShadow(relief),
    ); // prettier-ignore
  it('gives the shader all that it asks for', () => {
    draw();
    expect(drawArrays).toHaveBeenCalledOnce();
    const given = Object.keys(vi.mocked(setChangedUniforms).mock.lastCall![1]);
    const asked = [...hillFragment().matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name);
    expect(given).toEqual(expect.arrayContaining(asked));
  });
  it('takes no pass in the dark or in the legend’s focus', () => {
    draw({ sun: null, sunAt: { azimuth: 90, altitude: -40 }, daylight: 0 });
    draw({ focused: true });
    expect(optionalProgram).not.toHaveBeenCalled();
    expect(drawArrays).not.toHaveBeenCalled();
  });
});
