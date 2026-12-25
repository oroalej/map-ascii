import { cityTrees } from '../species';
import { beforeEach, expect, it, vi } from 'vitest';
import { asciiGrid } from '../ascii';
import { characterMeters } from '../characters';
import type { DrawingFrame } from '../drawings/frame';
import type * as GpuModule from '../gpu';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs, ThemeResources } from '../gpu-context';
import { metersPerCssPx, placeGrid, type View } from '../grid';
import { optionalProgram } from '../optional-programs';
import { themes } from '../theme';
import { themeUniforms } from '../theme-uniforms';
import { drawPaddies, FARTHEST, type Patch } from './drawing';
import type { Ground } from './land';
import { ROUND } from './lay';
import { SQUARES } from './lay-glsl';
import { PATCH, placeOf, sheetOf } from './plots';
import { bent, ground } from './testing';
import { paddyFragment } from './shader';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => ({})),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const gl = {
  activeTexture: vi.fn(),
  bindTexture: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArrays: vi.fn(),
  pixelStorei: vi.fn(),
  texSubImage2D: vi.fn(),
  deleteTexture: vi.fn(),
  useProgram: vi.fn(),
  TRIANGLES: 4,
};
const context = gl as unknown as GL;
const programs = { emptyVao: {} } as unknown as Programs;
const targets = { sub: { classTex: 'crowned' }, subBase: { classTex: 'bare' } } as unknown as CellTargets; // prettier-ignore
const frameAt = (zoom: number, more: Partial<DrawingFrame> = {}) => {
  const camera = { lat: 13.62, lng: 123.19, zoom };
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
    lighting: { u_meterOrigin: [1, 2], u_meterStep: [3, 4] },
    weather: { rain: 0.6, wind: null },
    time: 12,
    sun: null,
    daylight: 0.4,
    species: cityTrees(),
    moon: 0,
    focused: false,
    ...more,
  } as unknown as DrawingFrame;
};
/** A block whose texels are all the same. */
const patch = (slot: number, byte: number): Patch => ({
  slot,
  texels: new Uint8Array(PATCH.cols * PATCH.rows * 4).fill(byte),
});
const moment = { calendar: { year: 2026, dayOfYear: 170 }, minutes: 18 * 60 };
const VIEW = [-200, -200, 200, 200] as const;
const draw = (patches: readonly Patch[], frame = frameAt(19), on: Ground = ground) =>
  drawPaddies(context, programs, targets, frame, () => patches, moment, on, VIEW);
/** Where on the sheet the texels went since the last time, and the first byte of each. */
const sent = () => {
  const calls = gl.texSubImage2D.mock.calls.filter((args) => args[4] === PATCH.cols).map((args) => [args[2] as number, args[3] as number, (args[8] as Uint8Array)[0]!]); // prettier-ignore
  gl.texSubImage2D.mockClear();
  return calls;
};

const link = () => {
  const info = { program: {}, uniformSetters: {} };
  vi.mocked(optionalProgram).mockReturnValue(info);
  return info;
};
beforeEach(() => {
  vi.clearAllMocks();
  link();
});

it('sends every block once, and after that only what has changed', () => {
  const [a, b, c] = [patch(0, 1), patch(1, 2), patch(300, 3)];
  draw([a, b, c]);
  expect(sent()).toEqual([
    [...placeOf(0), 1],
    [...placeOf(1), 2],
    [...placeOf(300), 3],
  ]);
  draw([a, b, c]);
  // The same again in an array of its own, as most are in every frame.
  draw([patch(0, 1), patch(1, 2), patch(300, 3)]);
  expect(sent()).toEqual([]);
  const work = patch(1, 2);
  work.texels[77] = 9;
  draw([a, work, c]);
  expect(gl.texSubImage2D.mock.lastCall!.slice(2, 6)).toEqual([...placeOf(1), PATCH.cols, PATCH.rows]); // prettier-ignore
  expect(gl.texSubImage2D.mock.lastCall![8]).toBe(work.texels);
  expect(sent()).toHaveLength(1);
  // Back to what it was.
  draw([a, b, c]);
  expect(sent()).toEqual([[...placeOf(1), 2]]);
  // For the plots, and for the lines they lie by and which of those are near.
  expect(createTexture).toHaveBeenCalledTimes(3);
  const { cols, rows } = sheetOf(ground.lay.slots);
  expect(vi.mocked(createTexture).mock.calls.map((args) => args.slice(3, 5))).toContainEqual([cols, rows]); // prettier-ignore
});

it('knows that a block once round took the place of another', () => {
  const [here, there] = [patch(5 * ROUND + 3, 1), patch(5 * ROUND + 3, 2)];
  draw([here]);
  draw([there]);
  expect(sent()).toEqual([
    [...placeOf(5 * ROUND + 3), 1],
    [...placeOf(5 * ROUND + 3), 2],
  ]);
  draw([there]);
  expect(sent()).toEqual([]);
  draw([here]);
  expect(sent()).toHaveLength(1);
});

it('starts over with a new program, as after the context was lost', () => {
  const all = [patch(0, 1), patch(1, 2)];
  draw(all);
  const { u_plots: before } = vi.mocked(setChangedUniforms).mock.lastCall![1];
  sent();
  link();
  draw(all);
  expect(sent()).toHaveLength(2);
  expect(createTexture).toHaveBeenCalledTimes(6);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1].u_plots).not.toBe(before);
  draw(all);
  expect(sent()).toEqual([]);
});

it('works out no block from too far away, nor before its program has linked', () => {
  const patches = vi.fn(() => [patch(0, 1)]);
  const zoomed = (zoom: number) =>
    drawPaddies(context, programs, targets, frameAt(zoom), patches, moment, ground, VIEW);
  let zoom = 13;
  while (characterMeters({ lat: 13.62, lng: 123.19, zoom }) > FARTHEST) {
    zoomed(zoom);
    zoom += 0.25;
  }
  expect(zoom).toBeGreaterThan(14);
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(patches).not.toHaveBeenCalled();
  vi.mocked(optionalProgram).mockReturnValue(undefined);
  zoomed(zoom);
  expect(patches).not.toHaveBeenCalled();
  expect(gl.drawArrays).not.toHaveBeenCalled();
  link();
  zoomed(zoom);
  expect(patches).toHaveBeenCalledTimes(1);
  expect(gl.drawArrays).toHaveBeenCalledTimes(1);
});

it('gives the shader all it asks for, and nothing it does not', () => {
  draw([patch(0, 1)]);
  const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
  const asked = [...paddyFragment.matchAll(/^uniform (?:highp )?\w+ (\w+)(?:\[\d\])?;/gm)].map(
    ([, name]) => name!,
  );
  expect(new Set(asked).size).toBe(asked.length);
  expect(Object.keys(given()).sort()).toEqual([...asked].sort());
  for (const [name, value] of Object.entries(given())) expect(value, name).toBeDefined();
  expect(given()).toMatchObject({ u_rain: 0.6, u_time: 12, u_meterOrigin: [1, 2], u_subClass: 'bare' }); // prettier-ignore
  // No drops where nothing moves.
  draw([patch(0, 1)], frameAt(19, { time: 0 }));
  expect(given()).toMatchObject({ u_rain: 0 });
  expect(gl.drawArrays).toHaveBeenLastCalledWith(gl.TRIANGLES, 0, 3);
});

it('says which lines are near a square the first time that is in view', () => {
  const told: { square: number; arcs: number[] }[] = [];
  gl.texSubImage2D.mockImplementation((...[, , x, y, texels, , , , data]: unknown[]) => {
    if (texels !== SQUARES.texels) return;
    const square = (x as number) / SQUARES.texels + (y as number) * bent.lay.cols;
    // Counted from 1.
    told.push({ square, arcs: [...(data as Uint16Array)].filter(Boolean).map((arc) => arc - 1) });
  });
  const squares = () => told.splice(0);
  const near = (view: readonly [number, number, number, number]) =>
    drawPaddies(context, programs, targets, frameAt(19), () => [], moment, bent, view);
  near([9300, 9300, 9600, 9600]);
  const first = squares();
  expect(first).toHaveLength(bent.lay.squares([9300, 9300, 9600, 9600]).length);
  // Each has the arcs that are the nearest somewhere in it.
  for (const { square, arcs } of first) expect(arcs).toEqual(bent.lay.nearTo(square));
  near([9300, 9300, 9600, 9600]);
  expect(squares()).toEqual([]);
  near([9300, 9300, 9700, 9600]);
  expect(squares().length).toBeGreaterThan(0);
  // Another lay is another ground altogether.
  draw([]);
  expect(gl.deleteTexture).toHaveBeenCalledTimes(3);
  gl.texSubImage2D.mockReset();
});
