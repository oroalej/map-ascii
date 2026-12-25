import { beforeEach, expect, it, vi } from 'vitest';
import type { CellTargets, GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { LASTING } from '../life/moss';
import { EVERGREEN } from '../life/year';
import { drawCasts } from '../shadows';
import type { DrawingFrame } from './frame';
import { castShelter, shelterUniforms } from './shelter';

vi.mock('../shadows', () => ({ drawCasts: vi.fn() }));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const bound = vi.fn();
const freed = vi.fn();
/** Any other call gives a new thing, and any constant is its own name. */
const gl = new Proxy(
  {},
  {
    get: (_, name: string) =>
    name === 'bindFramebuffer' ? bound : name === 'deleteTexture' ? freed : /^[A-Z]/.test(name) ? name : () => ({}), // prettier-ignore
  },
) as unknown as GL;
const [programs, targets, none] = [{}, {}, {}] as [Programs, CellTargets, WebGLTexture];
const layers = { region: [], tiles: [] };
const frame = (weather: object, over: object = {}) =>
  ({
    ...{
      box: [7, 12],
      base: [3, 4],
      offset: [2, 5],
      slots: [50, 30],
      layers,
      ground: 'ground',
      metersPerPx: 0.05,
    },
    ...{ view: { camera: { zoom: 20 }, width: 345, height: 350 } },
    ...{ grid: { shiftX: 10, shiftY: 20 }, weather: { rain: 1, wind: null, ...weather } },
    ...over,
  }) as unknown as DrawingFrame;
const starts = { wet: 0.4, under: 0.1, fall: [1, 0, 0.7] };
const cast = (of: DrawingFrame) => {
  castShelter(gl, programs, targets, of);
  return shelterUniforms(programs, of, none);
};
beforeEach(() => {
  vi.clearAllMocks();
  const info = { program: {} };
  vi.mocked(optionalProgram).mockImplementation(() => info as never);
});

it('is asked for only while it is wet beside what is still dry', () => {
  for (const weather of [{}, { wet: 0, under: 0 }]) {
    const given = cast(frame({ rain: 0, ...weather }));
    expect(given).toEqual({ u_shelter: none, u_under: 1, u_shaded: false });
  }
  expect(optionalProgram).not.toHaveBeenCalled();
  // With the first drops, before there is any.
  expect(cast(frame({ wet: 0, under: 0 })).u_shelter).toBe(none);
  expect(optionalProgram).toHaveBeenCalledOnce();
  expect(cast(frame(starts)).u_under).toBe(0.1);
  // A visitor's little cloud on a dry day leaves dry patches as well.
  expect(cast(frame({ rain: 0, wet: 0, under: 0, bursts: [{}] })).u_under).toBe(0);
  vi.mocked(optionalProgram).mockReturnValue(undefined);
  expect(cast(frame(starts))).toEqual({ u_shelter: none, u_under: 1, u_shaded: false });
});

it('tells what lies in the shade while streets dry, or in the months when moss grows', () => {
  const dries = cast(frame({ rain: 0, wet: 0.5, under: 1 }));
  expect(dries).toMatchObject({ u_under: 1, u_shaded: true });
  // From the south east and the south west: what no sun of the day reaches.
  expect(vi.mocked(drawCasts).mock.calls.map(([, , , , , fall]) => fall)).toEqual(LASTING);
  const dry = (overgrown: number) =>
    frame({ rain: 0, wet: 0, year: { ...EVERGREEN, overgrown } }, { metersPerPx: 0.02 });
  expect(cast(dry(1)).u_shaded).toBe(true);
  expect(cast(dry(0.05)).u_shaded).toBe(false);
});

it('is drawn as the rain falls, a texel to a character, and the ground is bound again', () => {
  const { u_shelter } = cast(frame(starts));
  expect(u_shelter).not.toBe(none);
  // The shade makes no difference while it rains this hard.
  expect(drawCasts).toHaveBeenCalledTimes(1);
  const [, , , , given, fall] = vi.mocked(drawCasts).mock.calls[0]!;
  expect(fall).toEqual([1, 0, 0.7]);
  expect(given.view).toMatchObject({ width: 350, height: 360 });
  expect(given.grid).toMatchObject({ shiftX: 8, shiftY: 15 });
  expect(bound).toHaveBeenLastCalledWith('FRAMEBUFFER', 'ground');
});

it('is drawn again only for another view, other tiles or another size', () => {
  const first = cast(frame(starts)).u_shelter;
  const later = cast(frame({ ...starts, wet: 0.6, under: 0.3 }));
  expect(later).toEqual({ u_shelter: first, u_under: 0.3, u_shaded: false });
  expect(drawCasts).toHaveBeenCalledTimes(1);
  cast(frame(starts, { base: [4, 4] }));
  cast(frame(starts, { base: [4, 4], layers: { ...layers } }));
  expect(drawCasts).toHaveBeenCalledTimes(3);
  expect(freed).not.toHaveBeenCalled();
  expect(cast(frame(starts, { slots: [60, 30] })).u_shelter).not.toBe(first);
  expect(freed).toHaveBeenCalledExactlyOnceWith(first);
});
