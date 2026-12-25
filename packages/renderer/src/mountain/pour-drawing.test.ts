import type { Relief } from '@atlas/shared';
import { beforeEach, expect, it, vi } from 'vitest';
import type { Drawing, DrawingFrame } from '../drawings/frame';
import type * as GpuModule from '../gpu';
import { setChangedUniforms } from '../gpu';
import { MountainShadow } from './horizon';
import { cloudLight } from './light';
import { pourField } from './pour';
import { drawPour } from './pour-drawing';
import { pourFragment } from './pour-shader';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
  createTexture: vi.fn(() => 'texture'),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'pour' })) }));
beforeEach(() => vi.clearAllMocks());

const relief: Relief = { bounds: [123, 13.6, 123.1, 13.7], cols: 2, rows: 2, unit: 10, heights: [0, 180, 0, 180] }; // prettier-ignore
const drawArrays = vi.fn();
const gl = new Proxy({ drawArrays }, { get: (all, name) => all[name as 'drawArrays'] ?? vi.fn() });
const sun = { azimuth: 110, altitude: 12 };
const draw = (zoom: number, tops: boolean) =>
  drawPour(
    [gl, { emptyVao: 'empty' }, { sub: {}, subBase: {} }, {
      metersPerPx: 4,
      box: [7, 12],
      base: [0, 0],
      offset: [0, 0],
      scene: { texture: 'scene', width: 350, height: 360 },
      view: { camera: { lng: 123.05, lat: 13.65, zoom }, dpr: 1, cellDev: { w: 7, h: 12 } },
      grid: { shiftX: 0, shiftY: 0 },
      placement: { toCell: (lng: number, lat: number) => [(lng - 123) * 1e4, (13.7 - lat) * 1e4] },
      theme: { uniforms: { accent: [1, 1, 1] } },
      time: 3,
    } as unknown as DrawingFrame] as unknown as Parameters<Drawing>,
    {
      relief,
      field: pourField(relief, 45, 1000),
      amount: 0.8,
      shadow: new MountainShadow(relief),
      light: cloudLight(sun, { daylight: 1, moon: 0, closed: 0 }),
      trail: [],
      clock: 0,
    },
    tops,
  ); // prettier-ignore
const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];

it('gives the shader all that it asks for', () => {
  draw(15, true);
  const asked = [...pourFragment.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name);
  expect(Object.keys(given())).toEqual(expect.arrayContaining(asked));
});

it('lies over everybody from afar, and close up only in wisps among them', () => {
  draw(15, false);
  expect(drawArrays).not.toHaveBeenCalled();
  draw(15, true);
  expect(given()).toMatchObject({ u_share: 1, u_sill: 1000, u_amount: 0.8 });
  draw(19, true);
  expect(drawArrays).toHaveBeenCalledOnce();
  draw(19, false);
  expect(given().u_share).toBeGreaterThan(0.2);
  expect(given().u_share).toBeLessThan(0.5);
});
