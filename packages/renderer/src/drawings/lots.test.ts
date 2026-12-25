import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { MOST_CUTS } from '../life/empty-lots';
import { optionalProgram } from '../optional-programs';
import { lotFragment, lotVertex } from '../shaders/drawings/lots';
import type { DrawingFrame } from './frame';
import { drawLots } from './lots';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const gl = { useProgram: vi.fn(), bindVertexArray: vi.fn(), drawArraysInstanced: vi.fn(), TRIANGLE_STRIP: 5 }; // prettier-ignore
const context = gl as unknown as GL;
const programs = { roads: { texture: 'strips' }, optional: new Map() } as unknown as Programs;
const targets = { cols: 100, rows: 60, sub: {}, subBase: {} } as unknown as CellTargets;
const weather: DrawingFrame['weather'] = {
  rain: 0,
  wind: { from: 90, dir: [-0.9, 0.44], strength: 0.7 },
  year: { dry: 0.4, river: 0, overgrown: 0.8, kinds: [] },
  lots: { day: 20_000, cuts: [{ seed: 7, day: 20_000, done: 0.4 }] },
};
const frame = (over: Partial<DrawingFrame> = {}, zoom = 20) =>
  ({
    view: { camera: { lat: 13.6, lng: 123.2, zoom }, dpr: 1, cellDev: { w: 8, h: 14 }, width: 800, height: 600 }, // prettier-ignore
    grid: { shiftX: 3, shiftY: 5 },
    layers: { region: [], tiles: [{ tile: {}, mesh: { roads: { lots: { vao: 'lots', count: 9 } } } }, { tile: {}, mesh: { roads: {} } }] }, // prettier-ignore
    scene: { width: 400, height: 300 },
    placement: { tileMatrix: () => new Float32Array(16) },
    box: [8, 13],
    offset: [0, 0],
    slots: [101, 47],
    base: [0, 0],
    metersPerPx: 0.07,
    ground: 'ground',
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [0.5, 0.9], u_lampShow: 1 },
    weather,
    theme: { uniforms: {} },
    daylight: 1,
    time: 40,
    ...over,
  }) as unknown as DrawingFrame;
const given = () =>
  Object.assign({}, ...vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values)) as Record<string, unknown>; // prettier-ignore

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue({ program: 'lots' } as never);
});

it('draws the lots of the tiles that have some, as they stand that day', () => {
  drawLots(context, programs, targets, frame());
  expect(gl.drawArraysInstanced.mock.calls).toEqual([[5, 0, 4, 9]]);
  expect(given()).toMatchObject({ u_day: 20_000, u_vines: 0.8 });
  const cuts = given().u_cuts as number[];
  expect(cuts).toHaveLength(2 * MOST_CUTS);
  expect(cuts.slice(0, 4)).toEqual([7, 0.4, -1, 0]);
});

it('asks for no program in the past, where nothing grows over, from afar or without lots', () => {
  const { lots: _, ...past } = weather;
  const { overgrown: __, ...year } = weather.year!;
  for (const none of [
    frame({ weather: past }),
    frame({ weather: { ...weather, year } }),
    frame({ metersPerPx: 1 }),
    frame({}, 12),
    frame({ layers: { region: [], tiles: [{ tile: {}, mesh: {} }] } as never }),
  ])
    drawLots(context, programs, targets, none);
  expect(optionalProgram).not.toHaveBeenCalled();
});

it('asks for nothing in its shaders that it is not given', () => {
  drawLots(context, programs, targets, frame());
  const has = given();
  const asked = [lotVertex, lotFragment].flatMap((shader) => [...shader.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!)); // prettier-ignore
  expect(asked.filter((name) => !(name in has))).toEqual([]);
  expect(lotFragment.replace(/\/\/.*/g, '')).not.toMatch(/['"`\\]/);
});
