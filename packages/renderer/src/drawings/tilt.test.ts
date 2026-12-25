import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import type { DrawingFrame } from './frame';
import { findShown, markLeans, shownOf, tiltUniforms } from './tilt';

vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
let made = 0;
vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(
    (_gl, _internal, _format, ...size: number[]) => `${size.join('x')} ${++made}`,
  ),
}));
vi.mock('./frame', () => ({ drawingUniforms: () => ({}), Marked: { leans: 4 } }));

const gl = {
  createFramebuffer: vi.fn(() => `buffer ${made}`),
  bindFramebuffer: vi.fn(),
  framebufferTexture2D: vi.fn(),
  framebufferRenderbuffer: vi.fn(),
  DEPTH_STENCIL_ATTACHMENT: 'depth and stencil',
  deleteTexture: vi.fn(),
  deleteFramebuffer: vi.fn(),
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArrays: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  colorMask: vi.fn(),
  stencilFunc: vi.fn(),
  stencilOp: vi.fn(),
  ALWAYS: 'always',
  STENCIL_TEST: 'stencil',
};
const programs = {} as Programs;
const raster = (name: string) => ({ classTex: `${name} class`, attrTex: `${name} attr` });
const targets = { sub: raster('sub'), subBase: raster('base'), glyphTex: 'glyphs' };
const tilt = { middle: [700, 450], each: 0.01 } as const;
const find = (over: Partial<DrawingFrame> = {}, of = programs) =>
  findShown(
    gl as unknown as GL,
    of,
    targets as unknown as CellTargets,
    {
      slots: [40, 30],
      ground: 'ground',
      marks: 'marks',
      tilt,
      lighting: {},
      ...over,
    } as DrawingFrame,
    [],
  );
beforeEach(() => {
  vi.clearAllMocks();
  made = 0;
  vi.mocked(optionalProgram).mockReturnValue({ program: 'tilt' } as never);
});

it('works out nothing before it has linked, nor on a flat map', () => {
  expect(find({ tilt: undefined })).toBeUndefined();
  vi.mocked(optionalProgram).mockReturnValue(undefined);
  expect(find()).toBeUndefined();
  expect(gl.drawArrays).not.toHaveBeenCalled();
  expect(shownOf(programs)).toBeUndefined();
});

it('keeps one texel a character, made again only for another size, and leaves the ground bound', () => {
  expect(find()).toBe('40x30 1');
  expect(gl.bindFramebuffer.mock.calls.map((call: unknown[]) => call[1])).toEqual([
    'buffer 1',
    'buffer 1',
    'ground',
  ]);
  // Buildings are looked for without the crowns over them, and those by themselves.
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({
    u_tilt: [700, 450, 0.01],
    u_subClass: 'base class',
    u_crowns: 'sub class',
  });
  expect(find()).toBe('40x30 1');
  // It shares the depth and the stencil of the picks, for what else stands (upright.ts).
  expect(gl.framebufferRenderbuffer).toHaveBeenCalledTimes(1);
  expect(gl.framebufferRenderbuffer.mock.lastCall!.at(-1)).toBe('marks');
  expect(gl.deleteTexture).not.toHaveBeenCalled();
  expect(find({ slots: [41, 30] })).toBe('41x30 2');
  expect(gl.deleteTexture).toHaveBeenCalledExactlyOnceWith('40x30 1');
  expect(gl.deleteFramebuffer).toHaveBeenCalledExactlyOnceWith('buffer 1');
  expect(gl.framebufferRenderbuffer).toHaveBeenCalledTimes(2);
  expect(shownOf(programs)).toMatchObject({ texture: '41x30 2', framebuffer: 'buffer 2' });
  // Another context has its own.
  expect(shownOf({} as Programs)).toBeUndefined();
});

it('leans nothing in a frame that does not say what it shows', () => {
  const given = (over: object) =>
    tiltUniforms(targets as unknown as CellTargets, over as DrawingFrame);
  expect(given({ tilt })).toEqual({ u_tilt: [0, 0, 0], u_shown: 'glyphs' });
  expect(given({ shown: 'shown' })).toEqual({ u_tilt: [0, 0, 0], u_shown: 'shown' });
  expect(given({ tilt, shown: 'shown' })).toEqual({ u_tilt: [700, 450, 0.01], u_shown: 'shown' });
});

it('marks where a building leans without drawing anything there, and nothing on a flat map', () => {
  const mark = (shown?: string) =>
    markLeans(gl as unknown as GL, programs, targets as unknown as CellTargets, { shown } as unknown as DrawingFrame); // prettier-ignore
  mark();
  expect(gl.drawArrays).not.toHaveBeenCalled();
  mark('shown');
  expect(gl.stencilFunc).toHaveBeenCalledExactlyOnceWith('always', 4, 4);
  expect(gl.colorMask.mock.calls).toEqual([
    [false, false, false, false],
    [true, true, true, true],
  ]);
  const [off, on] = gl.colorMask.mock.invocationCallOrder;
  expect(gl.drawArrays.mock.invocationCallOrder[0]).toBeGreaterThan(off!);
  expect(gl.drawArrays.mock.invocationCallOrder[0]).toBeLessThan(on!);
  expect(gl.disable).toHaveBeenCalledWith('stencil');
});
