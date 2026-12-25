import { siltSteps, type Silt } from '@atlas/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import type { DrawingFrame } from '../drawings/frame';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { siltRecords } from './drawing';
import { MUD } from './flow';
import { MuddyWater } from './index';
import { FALLS, SILT_STRIDE, siltFragment, siltVertex } from './shader';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => 'mud'),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const DEGREE = 111_320;
/** A muddy river along the equator, 1 km from the mountain's foot, that a clear one goes on from. */
const silt: Silt = {
  reaches: [
    {
      line: siltSteps([
        [0, 0],
        [0.01, 0],
        [0.02, 0],
      ]),
      half: [100, 100, 200],
      own: { from: 1000, part: 1 },
    },
    {
      line: siltSteps([
        [0.02, 0],
        [0.03, 0],
      ]),
      half: [100, 100],
      joins: { from: 5000, part: 0.5, bank: 1, share: 0.4, since: 30 },
      ends: true,
    },
  ],
};
const place = (east: number, north: number) => [east / DEGREE, north / DEGREE] as [number, number];
/** The city is where the river has come 1,500 m. */
const water = () => new MuddyWater(silt, place(500, 0));
const fall = { from: 0, until: 197 };

const draws = vi.fn();
// Constants are their own names, and functions return theirs.
const calls = new Proxy(
  {},
  {
    get: (_, name: string) =>
      name === 'drawArraysInstanced' ? draws : /^[A-Z\d_]+$/.test(name) ? name : vi.fn(() => name),
  },
);
const gl = calls as unknown as GL;
const programs = {} as unknown as Programs;
const frame = {
  ...{ box: [7, 12], slots: [80, 40], base: [5000, 3], offset: [0, 0], metersPerPx: 0.5, time: 9 },
  view: { camera: { lng: 0.005, lat: 0, zoom: 17 }, cellDev: { w: 10, h: 20 } },
  grid: { shiftX: 1, shiftY: 2 },
  placement: { toCell: (lng: number, lat: number) => [lng * 1e4, 50 - lat * 5e3] },
} as unknown as DrawingFrame;
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue({ program: 'silt', uniformSetters: {} });
});

it('lays a record for each stretch, with how far down its reach that is', () => {
  const { corner, list, count } = siltRecords(silt);
  expect(count).toBe(3);
  expect(list).toHaveLength(3 * SILT_STRIDE);
  expect(corner).toEqual([0, 0]);
  const [, second, last] = [0, 1, 2].map((i) =>
    [...list.slice(i * SILT_STRIDE, (i + 1) * SILT_STRIDE)].map(Math.round),
  );
  expect(second).toEqual([1000, 0, 2000, 0, 10, 20, 1113, 2226, 1000, 1, 1e6, 0, 0, 0, 0, 0]);
  // The last one ends, and keeps the bank in the sign of the share.
  expect(last!.slice(6)).toEqual([0, 1113, 0, 0, 1113, 0, 5000, 1, 0, 30]);
  expect(list[2 * SILT_STRIDE + 14]).toBeCloseTo(0.4);
});

it('is as clear as ever until it rains up there, and again a while after', () => {
  const mud = water();
  expect(mud.follow([], 100)).toBe(false);
  expect(mud.at(place(500, 0), 100)).toBeUndefined();
  expect(mud.follow([fall], 100)).toBe(true);
  const come = MUD.onset + MUD.way + MUD.turns;
  expect(mud.at(place(500, 0), come)).toBe(1);
  expect(mud.at(place(500, 0), MUD.onset)).toBe(0);
  expect(mud.follow([], 198 + MUD.most + MUD.settles)).toBe(false);
});

it('tells the mud of the river that a place is by, and of none further off', () => {
  const mud = water();
  mud.follow([fall], 100);
  expect(mud.at(place(500, 45), 150)).toBe(1);
  expect(mud.at(place(500, 60), 150)).toBeUndefined();
  expect(mud.at(place(500, 60), 150, 60)).toBe(1);
  // What ran into the clear one is thinner.
  expect(mud.at(place(2800, 0), 190)).toBeLessThan(0.5);
  mud.settle();
  expect(mud.at(place(500, 0), 150)).toBeUndefined();
});

it('draws nothing while it is clear, in focus, or before its program has linked', () => {
  const mud = water();
  expect(mud.draw(gl, programs, frame, 100)).toBeUndefined();
  mud.follow([fall], 100);
  expect(mud.draw(gl, programs, { ...frame, focused: true }, 100)).toBeUndefined();
  vi.mocked(optionalProgram).mockReturnValueOnce(undefined);
  expect(mud.draw(gl, programs, frame, 100)).toBeUndefined();
  expect(draws).not.toHaveBeenCalled();
});

it('draws the rivers where they lie, with the latest falls of rain', () => {
  const mud = water();
  mud.follow([fall], 100);
  expect(mud.draw(gl, programs, frame, 100)).toBe('mud');
  expect(draws).toHaveBeenCalledWith('TRIANGLE_STRIP', 0, 4, 3);
  const given = vi.mocked(setChangedUniforms).mock.calls[0]![1];
  expect(given['u_here']).toEqual([expect.closeTo(500, 3), 0]);
  // The middle of the screen: its cell, less how far the grid is shifted.
  expect(given['u_middle']).toEqual([499, 998]);
  // A step is a tenth of a cell to the east, and half of one, so much less, to the north.
  const [east, north] = given['u_perStep'] as [number, number];
  expect(east).toBeCloseTo(1);
  expect(north).toBeCloseTo(-1);
  expect(given['u_way']).toBeCloseTo(1500, 0);
  expect(given['u_base']).toEqual([5000 & 4095, 3]);
  expect((given['u_falls'] as number[]).slice(0, 2)).toEqual([100, -1]);
  expect(given['u_falls']).toHaveLength(2 * FALLS);
});

it('asks for nothing that the drawing does not give it', () => {
  const mud = water();
  mud.follow([fall], 100);
  mud.draw(gl, programs, frame, 100);
  const given = vi.mocked(setChangedUniforms).mock.calls[0]![1];
  const asked = [...`${siltVertex}${siltFragment}`.matchAll(/^uniform \w+ (\w+)/gm)];
  expect(new Set(asked.map(([, name]) => name))).toEqual(new Set(Object.keys(given)));
  expect(siltFragment).not.toMatch(/undefined|NaN|\[object/);
});
