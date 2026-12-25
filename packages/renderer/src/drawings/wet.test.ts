import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { GUST } from '../life/gusts';
import { STEAM } from '../life/steam';
import { STREAK_PARTS, STREAK_STRIDE } from '../life/streaks';
import { optionalProgram } from '../optional-programs';
import { steamFragment } from '../shaders/drawings/steam';
import { streakFragment, streakVertex } from '../shaders/drawings/streaks';
import type { DrawingFrame } from './frame';
import { drawSteam } from './steam';
import { drawStreaks } from './streaks';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const calls = {
  drawArrays: vi.fn(),
  drawArraysInstanced: vi.fn(),
  vertexAttribPointer: vi.fn(),
  bufferData: vi.fn(),
};
/** Any other call does nothing, and any constant is its own name. */
const gl = new Proxy(calls, {
  get: (_, name: string) =>
    name in calls ? calls[name as keyof typeof calls] : /^[A-Z]/.test(name) ? name : () => ({}),
}) as unknown as GL;
const programs = { roads: { texture: 'strips' }, emptyVao: 'empty' } as unknown as Programs;
const targets = { sub: {}, subBase: {}, fixtureTex: 'fixtures', glyphTex: 'glyphs' } as unknown as CellTargets; // prettier-ignore
const lamp = {
  ...{ kind: 'streetlight', style: 'streetlight', base: [50, 20], tip: [60, 20] },
  ...{ forward: [61, 20], right: [50, 21], seed: 7, state: 0, site: false },
};
const car = {
  ...{ kind: 'vehicle', vehicle: 'car', lng: 50, lat: 30, ahead: [51, 30], side: [50, 31] },
};
const frame = (night: boolean, over: Partial<DrawingFrame> = {}) =>
  ({
    ...{ metersPerPx: 0.05, box: [7, 12], base: [0, 0], offset: [0, 0], slots: [50, 30] },
    scene: { texture: 'scene', width: 350, height: 360 },
    view: {
      ...{ camera: { lng: 123.19, lat: 13.62, zoom: 20 }, dpr: 1, cellDev: { w: 7, h: 12 } },
      ...{ width: 1000, height: 600 },
    },
    grid: { shiftX: 0, shiftY: 0 },
    placement: { toCell: (lng: number, lat: number) => [lng, lat] },
    theme: { uniforms: { accent: [1, 1, 1] } },
    lighting: {
      u_lampShow: night ? 1 : 0,
      u_lampDay: night ? 0 : 1,
      u_meterOrigin: [40, 50],
      u_meterStep: [0.3, 0.6],
    },
    weather: { rain: 0, wet: 0.6, wind: { dir: [1, 0], strength: 0.5 }, gustOffset: [120, 24] },
    sun: { altitude: night ? -30 : 50, azimuth: 90 },
    ...{ daylight: night ? 0 : 1, focused: false, time: 100, groundPicks: 'ground' },
    ...{ fixtures: [lamp], clock: { at: 0 }, agents: [car] },
    ...over,
  }) as unknown as DrawingFrame;
const dry = { rain: 0, wet: 0, wind: null };
const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
const asked = (source: string) => [...source.matchAll(/^uniform \w+ (u_\w+)/gm)].map((m) => m[1]!);
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockImplementation(() => ({ program: 'it' }) as never);
});

it('asks for neither program where it is dry, in the legend’s focus or without the strips', () => {
  for (const draw of [drawStreaks, drawSteam])
    for (const night of [true, false]) {
      draw(gl, programs, targets, frame(night, { weather: dry }));
      draw(gl, programs, targets, frame(night, { focused: true }));
      draw(gl, { ...programs, roads: undefined }, targets, frame(night));
      draw(gl, programs, targets, frame(night, { metersPerPx: 0.6 }));
    }
  expect(optionalProgram).not.toHaveBeenCalled();
});

it('has streaks by night and steam by day', () => {
  drawStreaks(gl, programs, targets, frame(false));
  drawSteam(gl, programs, targets, frame(true));
  expect(optionalProgram).not.toHaveBeenCalled();
  drawStreaks(gl, programs, targets, frame(true));
  // Down from the lamp and up, and two lamps at each end of the car.
  expect(calls.drawArraysInstanced).toHaveBeenCalledExactlyOnceWith('TRIANGLE_STRIP', 0, 4, 6);
  expect(calls.bufferData.mock.lastCall![1]).toHaveLength(6 * STREAK_STRIDE);
  drawSteam(gl, programs, targets, frame(false));
  expect(calls.drawArrays).toHaveBeenCalledExactlyOnceWith('TRIANGLES', 0, 3);
});

it('draws nothing until its program has linked', () => {
  vi.mocked(optionalProgram).mockReturnValue(undefined);
  drawStreaks(gl, programs, targets, frame(true));
  drawSteam(gl, programs, targets, frame(false));
  expect(calls.drawArraysInstanced).not.toHaveBeenCalled();
  expect(calls.drawArrays).not.toHaveBeenCalled();
});

it('gives the shaders all they ask for', () => {
  drawStreaks(gl, programs, targets, frame(true));
  expect(Object.keys(given())).toEqual(
    expect.arrayContaining(asked(streakVertex + streakFragment())),
  );
  drawSteam(gl, programs, targets, frame(false));
  expect(Object.keys(given())).toEqual(expect.arrayContaining(asked(steamFragment())));
  expect(STREAK_PARTS.reduce((sum, parts) => sum + parts, 0)).toBe(STREAK_STRIDE);
});

it('carries the steam as far as the wind has gone, whatever it is now', () => {
  drawSteam(gl, programs, targets, frame(false));
  const { u_blown, u_curled } = given();
  const share = STEAM.carried / GUST.speed;
  expect((u_blown as number[])[0]).toBeCloseTo(120 * share);
  expect((u_blown as number[])[1]).toBeCloseTo(24 * share - 100 * STEAM.drift);
  const { weather } = frame(false);
  const wind = { dir: [0, -1] as [number, number], strength: 1, from: 180 };
  drawSteam(gl, programs, targets, frame(false, { weather: { ...weather, wind } }));
  expect(given()).toMatchObject({ u_blown, u_curled });
});
