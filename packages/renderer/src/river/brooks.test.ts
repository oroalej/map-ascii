import type { Relief } from '@atlas/shared';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import type * as FrameModule from '../drawings/frame';
import type * as GpuModule from '../gpu';
import { setChangedUniforms } from '../gpu';
import type { LifeTile } from '../life/simulate';
import { optionalProgram } from '../optional-programs';
import { BROOK, brookFragment, brookVertex } from './brook-shader';
import { BROOKS, Brooks, brookPoints, rapidsAt } from './brooks';
import type { Creek, LaidCreeks } from './creeks';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../drawings/frame', async (load) => ({
  ...(await load<typeof FrameModule>()),
  copyPicks: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'brooks' })) }));
beforeEach(() => vi.clearAllMocks());

const PER_LAT = 1 / 111_320,
  PER_LNG = PER_LAT / Math.cos((13.62 * Math.PI) / 180);
/** Land that falls so steeply to the east, m to a m, 6 km across. */
const falling = (slope: number): Relief => {
  const [cols, wide] = [60, 6000];
  const bounds = [123.2, 13.6, 123.2 + wide * PER_LNG, 13.6 + wide * PER_LAT] as Relief['bounds'];
  const heights = Array.from({ length: cols * cols }, (_, i) => (cols - (i % cols)) * (wide / cols) * slope); // prettier-ignore
  return { bounds, cols, rows: cols, unit: 1, heights };
};
const step = (east: number, south: number) => ({
  ...{ at: [123.2 + 3000 * PER_LNG, 13.6 + 3000 * PER_LAT] as const, east, south },
  ...{ along: 0, left: 4, right: 5, share: 0.5 },
});

it('has rapids where a creek falls, and none on the flat', () => {
  expect(rapidsAt(falling(0), step(1, 0))).toBe(0);
  expect(rapidsAt(falling(0.004), step(1, 0))).toBe(0);
  expect(rapidsAt(falling(0.03), step(1, 0))).toBeCloseTo(0.5, 0);
  expect(rapidsAt(falling(0.08), step(1, 0))).toBe(1);
  // One that the map draws across a steep slope runs down a gully all the same.
  const across = rapidsAt(falling(0.08), step(0, 1));
  expect(across).toBeGreaterThan(0);
  expect(across).toBeLessThan(1);
});

it('is a strip with two points to a step, wider where it is white', () => {
  const tile = { tile: { z: 16, x: 55188, y: 30275 } } as LifeTile;
  const steps = [step(1, 0), { ...step(1, 0), along: 6, share: 0 }];
  const creek = { seed: 5, start: 100, steps } as unknown as Creek;
  const { list, strips } = brookPoints({ tile, creeks: [creek, creek], relief: undefined });
  expect(strips).toEqual([
    [0, 4, 0.5],
    [4, 4, 0.5],
  ]);
  expect(list).toHaveLength(80);
  const [, , along, side, left] = list;
  expect([along, side]).toEqual([100, -1]);
  expect(list[13]).toBe(1);
  expect(left! - list[24]!).toBeCloseTo(BROOKS.foams / 2);
});

describe('the drawing', () => {
  const [lng, lat] = step(1, 0).at;
  const of = (share: number, east = 0): Creek => {
    const steps = [0, 6].map((along) => ({ ...step(1, 0), at: [lng + east, lat] as const, along, share })); // prettier-ignore
    const box = [lng + east, lat, lng + east, lat] as const;
    return { seed: 5, start: 0, steps, box, risen: 0, fresh: true };
  };
  const tile = { tile: { z: 12, x: 3449, y: 1892 } };
  const drawArrays = vi.fn();
  const gl = new Proxy(
    { drawArrays },
    { get: (all, name) => all[name as 'drawArrays'] ?? vi.fn() },
  );
  /** What it draws of them, each a strip of its own, where a character covers so many m. */
  const drawn = (
    creeks: Creek[],
    meters: number,
    zoom: number,
    where?: 'woods' | 'over',
    roads: object | null = { texture: 'roads' },
  ) => {
    vi.clearAllMocks();
    const frame = {
      ...{ metersPerPx: meters / 7, box: [7, 12], base: [0, 0], offset: [0, 0], slots: [100, 50] },
      ...{ picks: 'picks', time: 0, daylight: 1, focused: false },
      lighting: { u_lampShow: 0, u_moonlight: 0 },
      scene: { texture: 'scene', width: 350, height: 360 },
      view: { camera: { lng, lat, zoom }, dpr: 1, cellDev: { w: 7, h: 12 } },
      grid: { shiftX: 0, shiftY: 0 },
      placement: { tileMatrix: () => new Float32Array(16) },
      theme: { uniforms: { accent: [1, 1, 1] }, map: { tables: { colors: [] } } },
      weather: { rain: 0, wind: null },
    } as unknown as DrawingFrame;
    const all: LaidCreeks[] = [{ tile: tile, creeks, relief: undefined }];
    const bounds = [lng - 0.01, lat - 0.01, lng + 0.01, lat + 0.01] as const;
    const targets = { sub: {}, subBase: {}, glyphTex: 'any' };
    const did = new Brooks().draw(
      ...([gl, { roads }, targets, frame, all] as unknown as Parameters<Brooks['draw']> extends [infer A, infer B, infer C, infer D, infer E, ...unknown[]] ? [A, B, C, D, E] : never), // prettier-ignore
      { bounds: [...bounds], ...(where && { where }) },
    );
    expect(did).toBe(drawArrays.mock.calls.length > 0);
    return drawArrays.mock.calls.map(([, first]) => (first as number) / 4);
  };
  const [steep, flat, away] = [of(0.8), of(0.1), of(0.8, 0.1)];

  it('has all in view on the ground, and in the woods and over them the steep ones only', () => {
    const all = [flat, steep, away];
    expect(drawn(all, 0.5, 18)).toEqual([0, 1]);
    expect(drawn(all, 0.5, 18, 'woods')).toEqual([1]);
    expect(drawn(all, 2, 16.5, 'over')).toEqual([1]);
    // Too close to look at the crowns from above.
    expect(drawn(all, 0.5, 18, 'over')).toEqual([]);
    // Where all is flat it costs nothing.
    expect(drawn([flat], 0.5, 18, 'woods')).toEqual([]);
    expect(optionalProgram).not.toHaveBeenCalled();
  });
  it('is there from afar before the streets have their strips, and close up waits for them', () => {
    expect(drawn([steep], 9, 14, 'over', null)).toEqual([0]);
    const uniforms = vi.mocked(setChangedUniforms).mock.calls[0]![1];
    expect(uniforms).toMatchObject({ u_afar: true, u_through: 1 });
    expect(drawn([steep], 0.5, 18, undefined, null)).toEqual([]);
  });
  it('gives the shader all that it asks for', () => {
    drawn([steep], 2, 16.5, 'over');
    const given = vi.mocked(setChangedUniforms).mock.calls.flatMap(([, all]) => Object.keys(all));
    const asked = [...(brookVertex + brookFragment).matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!); // prettier-ignore
    // Those of the fog are only read where there is any.
    const fog = ['u_fogDim', 'u_fogGlow'];
    expect(asked.filter((name) => !given.includes(name) && !fog.includes(name))).toEqual([]);
    expect(steep.steps[0]!.share).toBeGreaterThan(BROOK.slopes);
  });
});
