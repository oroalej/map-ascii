import { beforeEach, expect, it, vi } from 'vitest';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { View } from '../grid';
import type { DrawingFrame } from './frame';
import { drawHandover, HANDOVER, handingOver, keepGround } from './handover';

vi.mock('../gpu', async (original) => ({
  ...(await original<object>()),
  createTexture: vi.fn(() => 'texture'),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: () => ({ program: 'handover' }) }));

const gl = {
  createFramebuffer: vi.fn(() => 'kept'),
  bindFramebuffer: vi.fn(),
  framebufferTexture2D: vi.fn(),
  blitFramebuffer: vi.fn(),
  deleteTexture: vi.fn(),
  deleteFramebuffer: vi.fn(),
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArrays: vi.fn(),
};
const context = gl as unknown as GL;
let programs: Programs;
/** One frame of the ground at this zoom, at so many seconds. */
const draw = (zoom: number, time: number, { still = false, width = 824 } = {}) => {
  const view = {
    ...{ camera: { lng: 123.19, lat: 13.62, zoom }, cellDev: { w: 7, h: 11 } },
    ...{ dpr: 2, width, height: 1784 },
  } as View;
  keepGround(context, programs, view, true, time, still);
  const frame = { view, time, box: [11, 18], offset: [0, 0], base: [5, -6], slots: [76, 101] };
  drawHandover(context, programs, {} as CellTargets, frame as unknown as DrawingFrame);
};
const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
beforeEach(() => {
  vi.clearAllMocks();
  programs = { ascii: { ground: 'ground' } } as unknown as Programs;
});

it('keeps nothing while the ground looks the same from frame to frame', () => {
  for (let i = 0; i < 5; i++) draw(17.3 + i / 500, i / 60);
  expect(gl.blitFramebuffer).not.toHaveBeenCalled();
  expect(gl.drawArrays).not.toHaveBeenCalled();
  expect(handingOver(programs)).toBe(false);
});

it('lets the characters from before give way bit by bit where streets become lines', () => {
  draw(17.04, 0);
  draw(17.1, 0.02);
  expect(gl.blitFramebuffer).toHaveBeenCalledOnce();
  expect(handingOver(programs)).toBe(true);
  const done = [given().u_done as number];
  for (const time of [0.1, 0.2, 0.3]) {
    draw(17.1, time);
    done.push(given().u_done as number);
  }
  expect(done).toEqual([...done].sort((a, b) => a - b));
  // And then lets go of them.
  draw(17.1, 0.03 + HANDOVER.seconds);
  expect(gl.drawArrays).toHaveBeenCalledTimes(4);
  expect(gl.deleteTexture).toHaveBeenCalledOnce();
  expect(gl.deleteFramebuffer).toHaveBeenCalledOnce();
  expect(handingOver(programs)).toBe(false);
});

it('is over sooner in a fast zoom, and at once on a screen of another size', () => {
  draw(17.04, 0);
  draw(17.1, 0.01);
  draw(17.1 + HANDOVER.zooms, 0.02);
  // The next look is kept instead, so that there are never two of them.
  expect(gl.deleteTexture).toHaveBeenCalledOnce();
  draw(17.1 + HANDOVER.zooms, 0.03, { width: 1784 });
  expect(handingOver(programs)).toBe(false);
});

it('fades nothing where nothing may move', () => {
  draw(17.04, 0, { still: true });
  draw(17.1, 0.02, { still: true });
  expect(gl.blitFramebuffer).not.toHaveBeenCalled();
});
