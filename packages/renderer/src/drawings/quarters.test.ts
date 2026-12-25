import type { Quarters } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { createTexture, type GL } from '../gpu';
import type { ProgramInfo } from '../program-info';
import type { DrawingFrame } from './frame';
import { quarterTexels, quarterUniforms } from './quarters';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => ({})),
}));

const quarters: Quarters = { bounds: [123, 13, 124, 14], rows: ['.tc', 'w3e'] };
const deleteTexture = vi.fn();
const gl = { activeTexture: vi.fn(), deleteTexture, TEXTURE0: 0 } as unknown as GL;
const frame = (of?: Quarters) =>
  ({
    ...{ quarters: of, view: { cellDev: { w: 10, h: 20 } }, grid: { shiftX: 3, shiftY: 4 } },
    placement: { toCell: (lng: number, lat: number) => [(lng - 123.5) * 100, (13.5 - lat) * 80] },
  }) as unknown as DrawingFrame;

it('says what each cell is in a byte, whichever estate', () => {
  expect([...quarterTexels(quarters)]).toEqual([0, 1, 2, 3, 4, 4]);
});

it('lays them where they are on the canvas, and uploads them only once', () => {
  const info = {} as ProgramInfo;
  const { u_quarters, u_quarterPlace } = quarterUniforms(gl, info, frame(quarters));
  const [x, y, w, h] = u_quarterPlace as [number, number, number, number];
  expect([x, y]).toEqual([-503, -804]);
  // Its middle is the middle of the view.
  expect((-3 - x) * w).toBeCloseTo(0.5);
  expect((-4 - y) * h).toBeCloseTo(0.5);
  expect(quarterUniforms(gl, info, frame(quarters)).u_quarters).toBe(u_quarters);
  expect(createTexture).toHaveBeenCalledTimes(1);
  // In another year there are none.
  expect(quarterUniforms(gl, info, frame()).u_quarters).not.toBe(u_quarters);
  expect(deleteTexture).toHaveBeenCalledWith(u_quarters);
});
