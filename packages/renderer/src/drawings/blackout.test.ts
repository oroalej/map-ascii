import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { BLACKOUT, blackoutFragment } from '../shaders/drawings/blackout';
import { drawBlackout } from './blackout';
import type { DrawingFrame } from './frame';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'dark' })) }));

const [drawArrays, blendFuncSeparate] = [vi.fn(), vi.fn()];
const gl = {
  DST_COLOR: 'of the picks',
  ZERO: 0,
  ONE: 1,
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  blendFuncSeparate,
  drawArrays,
} as unknown as GL;
const programs = { emptyVao: 'empty' } as unknown as Programs;
const targets = { sub: {}, subBase: {}, lightTex: 'lights' } as unknown as CellTargets;
const frame = (blackout?: boolean, daylight = 0, focused = false) =>
  ({
    metersPerPx: 0.25,
    box: [7, 12],
    base: [0, 0],
    offset: [0, 0],
    scene: { texture: 'scene', width: 350, height: 360 },
    view: { cellDev: { w: 7, h: 12 } },
    grid: { shiftX: 0, shiftY: 0 },
    theme: { uniforms: { accent: [1, 1, 1] } },
    daylight,
    focused,
    blackout,
  }) as unknown as DrawingFrame;
const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
beforeEach(() => vi.clearAllMocks());

it('costs nothing without a storm, and asks for its program with one, before a line is down', () => {
  drawBlackout(gl, programs, targets, frame());
  expect(optionalProgram).not.toHaveBeenCalled();
  drawBlackout(gl, programs, targets, frame(false));
  expect(optionalProgram).toHaveBeenCalledOnce();
  expect(drawArrays).not.toHaveBeenCalled();
  drawBlackout(gl, programs, targets, frame(true));
  expect(drawArrays).toHaveBeenCalledOnce();
  // The legend's focus stays plain to see.
  drawBlackout(gl, programs, targets, frame(true, 0, true));
  expect(drawArrays).toHaveBeenCalledOnce();
});

it('dims what is there by its color alone, and by day not at all', () => {
  drawBlackout(gl, programs, targets, frame(true));
  expect(blendFuncSeparate).toHaveBeenCalledWith('of the picks', 0, 0, 1);
  expect(given()).toMatchObject({ u_light: 'lights', u_night: 1 });
  // A roof is far darker, but still to be made out.
  for (const part of BLACKOUT.color) {
    expect(part).toBeGreaterThan(0.3);
    expect(part).toBeLessThan(0.6);
  }
  drawBlackout(gl, programs, targets, frame(true, 1));
  expect(given().u_night).toBe(0);
});

it('asks for nothing in its shader that it is not given', () => {
  drawBlackout(gl, programs, targets, frame(true));
  const own = blackoutFragment.slice(blackoutFragment.indexOf('uniform sampler2D u_light'));
  const asked = [...own.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!);
  expect(asked.filter((name) => !(name in given()))).toEqual([]);
  expect(asked).toEqual(['u_light', 'u_night', 'u_tilt', 'u_shown']);
});
