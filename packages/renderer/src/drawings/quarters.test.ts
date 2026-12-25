import type { Quarters } from '@atlas/shared';
import { expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { createTexture, type GL } from '../gpu';
import type { ProgramInfo } from '../program-info';
import type { DrawingFrame } from './frame';
import { quarterTexels, quarterUniforms, soilUniforms } from './quarters';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  createTexture: vi.fn(() => ({})),
}));

const quarters: Quarters = { bounds: [123, 13, 124, 14], rows: ['.tc', 'w3e'] };
const deleteTexture = vi.fn();
const gl = {
  activeTexture: vi.fn(),
  deleteTexture,
  texParameteri: vi.fn(),
  TEXTURE0: 0,
} as unknown as GL;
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
  // One for the quarters, and one for the soils.
  expect(createTexture).toHaveBeenCalledTimes(2);
  // In another year nobody knows, nor in a city without: a size of nothing.
  const past = quarterUniforms(gl, info, { ...frame(quarters), past: true });
  expect(past).toMatchObject({ u_quarters, u_quarterPlace: [0, 0, 0, 0] });
  expect(past.u_soilPlace).toEqual(u_quarterPlace);
  expect(quarterUniforms(gl, info, frame()).u_quarterPlace).toEqual([0, 0, 0, 0]);
  expect(quarterUniforms(gl, info, frame()).u_quarters).not.toBe(u_quarters);
  expect(deleteTexture).toHaveBeenCalledWith(u_quarters);
});

it('gives the soils of the plain and the uplands, and black where nobody knows them', () => {
  const soils = { plain: [0.4, 0.4, 0.3], upland: [0.6, 0.3, 0.2], shares: ['09', '03'] } as const;
  const of = { ...quarters, soils } as unknown as Quarters;
  const info = {} as ProgramInfo;
  vi.mocked(createTexture).mockClear();
  const given = soilUniforms(gl, info, { ...frame(of), past: true });
  expect(given.u_soils).toEqual([0.4, 0.4, 0.3, 0.6, 0.3, 0.2]);
  expect(given.u_soilPlace).toEqual(quarterUniforms(gl, info, frame(of)).u_quarterPlace);
  expect([...(vi.mocked(createTexture).mock.calls[0]![5] as Uint8Array)]).toEqual([0, 255, 0, 85]);
  expect(soilUniforms(gl, info, frame(quarters)).u_soils).toEqual([0, 0, 0, 0, 0, 0]);
});
