import { encodeRunoff } from '@atlas/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import { asciiGrid } from '../ascii';
import { isFar } from '../characters';
import { drawGround } from '../drawings';
import type { DrawingFrame } from '../drawings/frame';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import { metersPerCssPx, placeGrid, type View } from '../grid';
import type { Flow } from '../life/runoff';
import { optionalProgram } from '../optional-programs';
import { themes } from '../theme';
import { themeUniforms } from '../theme-uniforms';
import { Runoff } from '.';
import { STRIDE } from './records';
import { runoffFarFragment, runoffFragment, runoffVertex } from './shader';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(), laterProgram: vi.fn() }));

const gl = {
  bindBuffer: vi.fn(),
  bindVertexArray: vi.fn(),
  bufferData: vi.fn(),
  createBuffer: vi.fn(() => ({})),
  createVertexArray: vi.fn(() => ({})),
  disable: vi.fn(),
  drawArraysInstanced: vi.fn(),
  enable: vi.fn(),
  enableVertexAttribArray: vi.fn(),
  stencilFunc: vi.fn(),
  stencilOp: vi.fn(),
  useProgram: vi.fn(),
  vertexAttribDivisor: vi.fn(),
  vertexAttribPointer: vi.fn(),
  TRIANGLE_STRIP: 5,
};
const context = gl as unknown as GL;
const targets = {
  ...{ cols: 129, rows: 64 },
  ...{ sub: { classTex: 'crowned' }, subBase: { classTex: 'bare' } },
} as unknown as CellTargets;
/** What a context has: a new one comes with a new set. */
const programsOf = (roads = true) =>
  ({ ...(roads && { roads: { texture: 'strips' } }) }) as unknown as Programs;
const [CLOSE, AFAR] = [19, 14];
const cameraAt = (zoom: number) => ({ lat: 13.62, lng: 123.19, zoom });
const frameAt = (zoom: number, more: Partial<DrawingFrame> = {}) => {
  const camera = cameraAt(zoom);
  const view: View = {
    camera,
    dpr: 1,
    cellDev: { w: 7, h: 11 },
    labelDev: { w: 9, h: 18 },
    detailZoom: 18,
    width: 900,
    height: 700,
  };
  const placement = placeGrid(view, view.cellDev, 200, 80);
  return {
    ...asciiGrid(view, placement.grid),
    scene: { texture: 'scene', width: 450, height: 350 },
    metersPerPx: metersPerCssPx(camera),
    view,
    grid: placement.grid,
    placement,
    theme: { uniforms: themeUniforms(themes.dark) } as ThemeResources,
    lighting: { u_lampShow: 0.5 },
    layers: { region: [], tiles: [] },
    fixtures: [],
    weather: { rain: 0.9, wind: null },
    species: { kinds: [] },
    daylight: 0.4,
    moon: 0,
    time: 12,
    focused: false,
    ...more,
  } as unknown as DrawingFrame;
};

const data = encodeRunoff({
  streams: [
    {
      line: [
        [123.19, 13.62],
        [123.1905, 13.62],
        [123.191, 13.6204],
      ],
      area: [1, 4],
      slope: 8,
      half: 3,
    },
  ],
  mouths: [{ into: 'water', from: 0, at: [123.1911, 13.6205], way: 45, area: 4 }],
  source: 'Synthetic',
});
const opened = (flow?: Flow) => {
  const runoff = new Runoff(data);
  runoff.flow = flow;
  return runoff;
};
const FULL: Flow = { small: 1, large: 1 };
/** As a frame draws them: over the streets, and over the lines they are from afar. */
const draw = (runoff: Runoff, programs = programsOf(), frame = frameAt(CLOSE)) => {
  runoff.near(context, programs, targets, frame);
  runoff.far(context, programs, targets, frame);
};
const drawn = () => gl.drawArraysInstanced.mock.calls.length;
const link = () => {
  const info = { program: {}, uniformSetters: {} };
  vi.mocked(optionalProgram).mockReturnValue(info);
  return info;
};
beforeEach(() => {
  vi.clearAllMocks();
  link();
});

it('draws nothing where nothing runs, and asks for no program then', () => {
  draw(opened());
  draw(opened({ small: 0, large: 0 }));
  draw(opened(), programsOf(), frameAt(AFAR));
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(gl.bufferData).not.toHaveBeenCalled();
  expect(drawn()).toBe(0);
  // The last of it, once the small ones have run off.
  draw(opened({ small: 0, large: 0.01 }));
  expect(drawn()).toBe(1);
});

it('has a program of its own for the streets, and one for the lines they are from afar', () => {
  expect([CLOSE, AFAR].map((zoom) => isFar(cameraAt(zoom)))).toEqual([false, true]);
  const asked = (zoom: number) => {
    vi.mocked(optionalProgram).mockClear();
    draw(opened(FULL), programsOf(), frameAt(zoom));
    return vi.mocked(optionalProgram).mock.calls.map((args) => args.slice(3));
  };
  expect(asked(CLOSE)).toEqual([[runoffVertex, runoffFragment]]);
  expect(asked(AFAR)).toEqual([[runoffVertex, runoffFarFragment]]);
  expect(drawn()).toBe(2);
});

it('waits for the strips of the streets it keeps to, and for its program', () => {
  const runoff = opened(FULL);
  draw(runoff, programsOf(false));
  expect(optionalProgram).not.toHaveBeenCalled();
  vi.mocked(optionalProgram).mockReturnValue(undefined);
  draw(runoff);
  expect(gl.bufferData).not.toHaveBeenCalled();
  expect(drawn()).toBe(0);
});

it('sends its records once, for either program, and again after the context was lost', () => {
  const runoff = opened(FULL);
  const programs = programsOf();
  for (const zoom of [CLOSE, AFAR, CLOSE]) draw(runoff, programs, frameAt(zoom));
  expect(gl.bufferData).toHaveBeenCalledTimes(1);
  expect(gl.createVertexArray).toHaveBeenCalledTimes(1);
  const [, records] = gl.bufferData.mock.lastCall as unknown as [number, Float32Array];
  // Two stretches of a street and what pours out of it, all in one draw of a quad each.
  expect(records.length / STRIDE).toBeGreaterThanOrEqual(3);
  expect(gl.drawArraysInstanced.mock.calls).toEqual(
    Array(3).fill([gl.TRIANGLE_STRIP, 0, 4, records.length / STRIDE]),
  );
  const [vao] = gl.createVertexArray.mock.results.map(({ value }) => value as object);
  expect(gl.bindVertexArray.mock.calls.filter(([bound]: unknown[]) => bound === vao)).toHaveLength(4); // prettier-ignore
  link();
  draw(runoff, programsOf());
  expect(gl.bufferData).toHaveBeenCalledTimes(2);
  expect((gl.bufferData.mock.lastCall as unknown[])[1]).toBe(records);
  expect(drawn()).toBe(4);
  // And leaves nothing bound.
  expect(gl.bindVertexArray).toHaveBeenLastCalledWith(null);
});

it('lays out a record as the shader reads it', () => {
  draw(opened(FULL));
  const at = [...runoffVertex.matchAll(/layout\(location = (\d)\) in vec4/g)].map(([, n]) => +n!);
  expect(gl.vertexAttribPointer.mock.calls.map(([index, size, , , stride, offset]: unknown[]) => [index, size, stride, offset])) // prettier-ignore
    .toEqual(at.map((index) => [index, 4, STRIDE * 4, index * 16]));
  expect(gl.vertexAttribDivisor.mock.calls).toEqual(at.map((index) => [index, 1]));
  expect(gl.enableVertexAttribArray.mock.calls).toEqual(at.map((index) => [index]));
  expect(at.length * 4).toBe(STRIDE);
});

it.each([
  ['near', CLOSE, runoffFragment],
  ['from afar', AFAR, runoffFarFragment],
])('gives the shader all it asks for (%s)', (_, zoom, fragment) => {
  draw(opened({ small: 0.7, large: 0.3 }), programsOf(), frameAt(zoom));
  const given = vi.mocked(setChangedUniforms).mock.lastCall![1];
  const asked = [...(runoffVertex + fragment).matchAll(/^uniform \w+ (\w+)(?:\[\w+\])?;/gm)];
  const names = new Set(asked.map(([, name]) => name!));
  expect(names.size).toBeGreaterThan(10);
  expect([...names].filter((name) => !(name in given))).toEqual([]);
  expect(given).toMatchObject({ u_flow: [0.7, 0.3], u_time: 12 });
  for (const value of given.u_place as number[]) expect(Number.isFinite(value)).toBe(true);
  expect(given.u_least).toBeGreaterThan(0);
});

it('leaves out ever larger streams from ever farther away', () => {
  const least = [21, 19, 18, 17, 16, 15, 14, 13].map((zoom) => {
    draw(opened(FULL), programsOf(), frameAt(zoom));
    return vi.mocked(setChangedUniforms).mock.lastCall![1].u_least as number;
  });
  expect(least).toEqual([...least].sort((a, b) => a - b));
  expect(least.at(-1)).toBeGreaterThan(least[0]!);
});

it('lies on the streets, and under all that grows and stands there', () => {
  vi.mocked(optionalProgram).mockReturnValue(undefined);
  const asked = (zoom: number) => {
    vi.mocked(optionalProgram).mockClear();
    drawGround(context, programsOf(), targets, frameAt(zoom, { runoff: opened(FULL) }));
    return vi.mocked(optionalProgram).mock.calls.map(([, , name]) => name);
  };
  expect(asked(CLOSE).slice(0, 3)).toEqual(['ascii-ground', 'ink-runoff', 'ink-beds']);
  const afar = asked(17);
  expect(afar.indexOf('ink-runoff-far')).toBe(afar.indexOf('ascii-lines') + 1);
  expect(afar.indexOf('ink-runoff-far')).toBeGreaterThan(afar.indexOf('ascii-roofs'));
});
