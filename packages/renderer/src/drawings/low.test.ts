import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { raisedOf } from '../tilt';
import type { DrawingFrame } from './frame';
import { drawLow, flatRiver, layRiver, lowOf, sink, sunkShown } from './low';

vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));
vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => ({})),
}));
vi.mock('../roads', () => ({ roadPlace: () => [1, 1, 0, 0] }));
vi.mock('./frame', () => ({ drawingUniforms: () => ({}), Marked: { trees: 1, leans: 4 } }));
vi.mock('./shore', () => ({ shoreUniforms: () => ({}) }));
vi.mock('./tilt', () => ({ tiltUniforms: () => ({}), shownOf: () => ({ texture: 'shown' }) }));

/** What is drawn, by the program it is drawn with, and what is copied. */
let drawn: string[] = [];
let using = '';
const calls: Record<string, unknown> = {};
const gl = new Proxy(calls, {
  get(own, name: string): unknown {
    if (name.startsWith('draw')) return (...args: number[]) => void drawn.push(`${using} ${args.at(-1)}`); // prettier-ignore
    if (name === 'blitFramebuffer') return () => void drawn.push('copy');
    if (name === 'useProgram') return ({ name: next }: { name: string }) => void (using = next);
    return (own[name] ??= /^[A-Z]/.test(name) ? 1 : vi.fn(() => ({})));
  },
}) as unknown as GL;
const targets = { subBase: {}, glyphTex: {} } as unknown as CellTargets;
const frame = {
  tilt: { middle: [400, 300], each: 0.01 },
  sunk: 4.5,
  slots: [80, 40],
  box: [10, 16],
  offset: [0, 0],
  base: [0, 0],
  metersPerPx: 0.2,
  placement: { tileMatrix: () => [], toCell: () => [40, 20] },
  view: { cellDev: { w: 7, h: 11 } },
  grid: { shiftX: 0, shiftY: 0 },
  layers: {
    region: [],
    tiles: [{ tile: {}, mesh: { roads: { bridges: { vao: {}, count: 3 } } } }, { tile: {}, mesh: {} }], // prettier-ignore
  },
  posts: [{ at: [123, 13], east: 1, south: 0, deck: 6 }],
  ground: 'ground',
  framebuffer: 'movers',
  groundPicks: 'ground picks',
  shown: 'shown',
} as unknown as DrawingFrame;
let programs: Programs;
beforeEach(() => {
  vi.clearAllMocks();
  drawn = [];
  programs = { roads: {} } as unknown as Programs;
  vi.mocked(optionalProgram).mockImplementation(
    (_gl, _programs, name) => ({ program: { name } }) as never,
  );
});

it('is level with the streets on a flat map, which has nothing more to draw', () => {
  expect(lowOf({ sunk: 4.5 })).toBe(0);
  expect(lowOf(frame)).toBe(raisedOf(4.5));
  for (const sunk of [0, undefined]) {
    expect(sink(gl, programs, targets, { ...frame, sunk })).toBe(0);
    drawLow(gl, programs, targets, { ...frame, sunk });
  }
  expect(flatRiver(gl, programs, { ...frame, tilt: undefined })).toBeUndefined();
  expect(drawn).toEqual([]);
  expect(optionalProgram).not.toHaveBeenCalled();
});

it('stays level until all that it takes has linked', () => {
  vi.mocked(optionalProgram).mockImplementation(
    (_gl, _programs, name) => (name === 'low-run' ? undefined : { program: { name } }) as never,
  );
  expect(sink(gl, programs, targets, frame)).toBe(0);
  expect(drawn).toEqual([]);
});

it('finds the bridges and their posts, and then draws the river as it is seen', () => {
  expect(sink(gl, programs, targets, frame)).toBe(4.5);
  expect(sunkShown(programs)).toBe(4.5);
  expect(drawn).toEqual(['low-decks 3', 'low-decks 1']);
  drawn = [];
  drawLow(gl, programs, targets, frame);
  expect(drawn).toEqual(['copy', 'ascii-low 3']);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({ u_low: raisedOf(4.5) });
});

it('has what runs on the water drawn on the flat river, and seen as the ground was last drawn', () => {
  expect(flatRiver(gl, programs, frame)).toBeUndefined();
  sink(gl, programs, targets, frame);
  drawn = [];
  const flat = flatRiver(gl, programs, frame)!;
  expect(flat.framebuffer).not.toBe(frame.framebuffer);
  expect(flat.groundPicks).not.toBe(frame.groundPicks);
  // The river has risen since, but the picture on screen has not.
  layRiver(gl, programs, targets, { ...frame, sunk: 3, shown: undefined });
  expect(drawn).toEqual(['copy', 'low-run 3']);
  expect(vi.mocked(setChangedUniforms).mock.lastCall![1]).toMatchObject({ u_low: raisedOf(4.5) });
  // The window has changed: nothing is known of it yet.
  expect(flatRiver(gl, programs, { ...frame, slots: [81, 40] })).toBeUndefined();
});
