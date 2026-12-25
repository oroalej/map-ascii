import type { Relief } from '@atlas/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { DrawingFrame } from '../drawings/frame';
import { optionalProgram } from '../optional-programs';
import { turnsAt } from './billows';
import { drawBillows, leftAt, type CloudFrame } from './drawing';
import { cloudLight } from './light';
import { DRY, SLOPES, spellAt } from './rain';
import { billowFragment, Layer } from './shader';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => 'relief'),
}));
const info = { program: 'billows' };
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => info) }));

const drawArrays = vi.fn(),
  blend = vi.fn(),
  disable = vi.fn(),
  deleteTexture = vi.fn();
const gl = {
  TRIANGLES: 'TRIANGLES',
  BLEND: 'BLEND',
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  activeTexture: vi.fn(),
  texParameteri: vi.fn(),
  deleteTexture,
  enable: vi.fn(),
  disable,
  blendFuncSeparate: blend,
  drawArrays,
} as unknown as GL;
const programs = { emptyVao: 'empty' } as unknown as Programs;
const targets = { sub: {}, subBase: {} } as unknown as CellTargets;
const relief: Relief = {
  bounds: [123, 13.6, 123.1, 13.7],
  cols: 2,
  rows: 2,
  unit: 10,
  heights: [0, 100, 50, 200],
};
const frame = (zoom: number) =>
  ({
    metersPerPx: 0.25,
    box: [7, 12],
    base: [0, 0],
    offset: [0, 0],
    scene: { texture: 'scene', width: 350, height: 360 },
    view: { camera: { lng: 123.05, lat: 13.65, zoom }, dpr: 1, cellDev: { w: 7, h: 12 } },
    grid: { shiftX: 3, shiftY: 4 },
    // A degree is ten thousand cells wide and high.
    placement: { toCell: (lng: number, lat: number) => [(lng - 123) * 1e4, (13.7 - lat) * 1e4] },
    theme: { uniforms: { accent: [1, 1, 1] } },
    weather: {},
    daylight: 1,
    focused: false,
  }) as unknown as DrawingFrame;
const clouds = (over: Partial<CloudFrame> = {}): CloudFrame => ({
  relief,
  billows: { share: 0.7, base: 900, drift: [5, 6], turns: turnsAt(100) },
  trail: [[10, 11, 0.5, -3]],
  light: cloudLight({ azimuth: 200, altitude: 50 }, { daylight: 1, moon: 0, closed: 0 }),
  pour: DRY,
  ...over,
});
/** Hard rain, all the way down the slopes. */
const pour = spellAt(100);
const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
beforeEach(() => vi.clearAllMocks());

it('draws the tops from afar, and close up only wisps, with their shadows at both', () => {
  const near = { lng: 123, lat: 13.6, zoom: 19 };
  expect(leftAt(near)).toBe(0);
  expect(leftAt({ ...near, zoom: 16 })).toBe(1);
  const drawn = (zoom: number, over?: Partial<CloudFrame>) =>
    Object.values(Layer).filter((layer) => {
      drawArrays.mockClear();
      drawBillows(gl, programs, targets, frame(zoom), clouds(over), layer);
      return drawArrays.mock.calls.length > 0;
    });
  expect(drawn(16)).toEqual([Layer.shadow, Layer.tops]);
  expect(drawn(19)).toEqual([Layer.shadow, Layer.wisps]);
  // Half way down there is some of each.
  expect(drawn(17)).toEqual([Layer.shadow, Layer.wisps, Layer.tops]);
  const night = cloudLight({ azimuth: 0, altitude: -40 }, { daylight: 0, moon: 0, closed: 0 });
  expect(drawn(16, { light: night })).toEqual([Layer.tops]);
});

it('has the rain over it all from afar while it rains, and leaves it to the map’s own close up', () => {
  for (const zoom of [15, 16]) {
    drawArrays.mockClear();
    drawBillows(gl, programs, targets, frame(zoom), clouds(), Layer.rain);
    expect(drawArrays).not.toHaveBeenCalled();
    drawBillows(gl, programs, targets, frame(zoom), clouds({ pour }), Layer.rain);
    expect(drawArrays).toHaveBeenCalledOnce();
    expect(given()).toMatchObject({ u_pour: 1, u_rainFoot: SLOPES.last });
  }
  drawArrays.mockClear();
  drawBillows(gl, programs, targets, frame(19), clouds({ pour }), Layer.rain);
  expect(drawArrays).not.toHaveBeenCalled();
});

it('draws nothing until its program has linked', () => {
  vi.mocked(optionalProgram).mockReturnValueOnce(undefined);
  drawBillows(gl, programs, targets, frame(16), clouds(), Layer.tops);
  expect(drawArrays).not.toHaveBeenCalled();
});

it('darkens the colors below and leaves the characters', () => {
  drawBillows(gl, programs, targets, frame(16), clouds(), Layer.shadow);
  expect(blend).toHaveBeenCalledExactlyOnceWith(gl.ZERO, gl.SRC_COLOR, gl.ZERO, gl.ONE);
  expect(disable).toHaveBeenCalledExactlyOnceWith('BLEND');
});

it('lies on its relief, whose heights go to the card once', () => {
  for (const layer of [Layer.shadow, Layer.wisps, Layer.tops])
    drawBillows(gl, programs, targets, frame(17), clouds(), layer);
  expect(vi.mocked(createTexture).mock.calls.length).toBeLessThanOrEqual(1);
  expect(given()).toMatchObject({
    u_layer: Layer.tops,
    u_corner: [-3, -4],
    u_top: 2550,
    u_share: 0.7,
    u_foot: 900,
    u_drift: [5, 6],
    u_trailCount: 1,
  });
  const [x, y] = given().u_metersPerPx as [number, number];
  // A tenth of a degree is a thousand cells of 7 by 12 px here.
  expect(y).toBeCloseTo(11_132 / 12_000);
  expect(x).toBeCloseTo((11_132 * Math.cos((13.65 * Math.PI) / 180)) / 7000);
  const other = { ...relief, heights: [1, 2, 3, 4] };
  drawBillows(gl, programs, targets, frame(16), clouds({ relief: other }), Layer.tops);
  expect(deleteTexture).toHaveBeenCalledExactlyOnceWith('relief');
});

it('asks for nothing in its shader that it is not given, and names no character it leaves open', () => {
  drawBillows(gl, programs, targets, frame(16), clouds(), Layer.tops);
  const asked = [...billowFragment.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!);
  expect(asked).toEqual(expect.arrayContaining(['u_relief', 'u_trail', 'u_sunward']));
  expect(asked.filter((name) => !(name in given()))).toEqual([]);
  expect(new Set(asked).size).toBe(asked.length);
  expect(billowFragment.replace(/\/\/.*/g, '')).not.toMatch(/['"`\\]/);
});
