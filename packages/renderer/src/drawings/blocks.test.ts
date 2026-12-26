import { beforeEach, expect, it, vi } from 'vitest';
import { calmOf, tonedOf } from '../characters';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';

import { BLOCK, BLOCK_TONES, blocksFragment } from '../shaders/drawings/blocks';
import { FAR_INK } from '../shaders/drawings/streets';
import { drawBlocks } from './blocks';
import { calmShown, linkBlocks } from './calm';
import type { DrawingFrame } from './frame';

vi.mock('../gpu', async (original) => ({
  ...(await original<object>()),
  createTexture: vi.fn(() => 'texture'),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'blocks' })) }));

const cameraAt = (zoom: number) => ({ lng: 123.19, lat: 13.62, zoom });
const gl = {
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  bindFramebuffer: vi.fn(),
  blitFramebuffer: vi.fn(),
  drawArrays: vi.fn(),
  activeTexture: vi.fn(),
};
const draw = (zoom: number, over: object = {}) => {
  const frame = {
    view: { camera: cameraAt(zoom), cellDev: { w: 5, h: 8 } },
    scene: { texture: 'scene', width: 60, height: 50 },
    grid: { shiftX: 0, shiftY: 0 },
    slots: [20, 10],
    base: [0, 0],
    box: [6, 10],
    metersPerPx: 1,
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [1, 1] },
    daylight: 1,
    sun: { altitude: 60, azimuth: 180 },
    weather: { rain: 0, wind: null },
    theme: { uniforms: { accent: [1, 1, 1] } },
    ...over,
  };
  drawBlocks(
    gl as unknown as GL,
    {} as Programs,
    { sub: {}, subBase: {} } as unknown as CellTargets,
    frame as unknown as DrawingFrame,
  );
  return vi.mocked(setChangedUniforms).mock.lastCall?.[1] as { u_calm: number; u_air: number[] };
};
beforeEach(() => vi.clearAllMocks());

it('has no blocks from zoom 17 in, and is all blocks by 16', () => {
  for (const zoom of [17, 18, 20]) expect(calmOf(cameraAt(zoom)), `${zoom}`).toBe(0);
  for (const zoom of [15, 15.5, 16]) expect(calmOf(cameraAt(zoom)), `${zoom}`).toBe(1);
  // It comes little by little.
  const between = [16.8, 16.7, 16.6, 16.5].map((zoom) => calmOf(cameraAt(zoom)));
  expect(between).toEqual([...between].sort((a, b) => a - b));
  expect(between[0]).toBeGreaterThan(0);
  expect(between[3]).toBeLessThan(1);
});

it('gives roofs the tone of their quarter little by little, all of it before they are blocks', () => {
  const toned = [18.3, 17.9, 17.5, 17.1, 16.8, 16.5].map((zoom) => tonedOf(cameraAt(zoom)));
  expect(toned).toEqual([...toned].sort((a, b) => a - b));
  expect(toned[0]).toBe(0);
  for (const zoom of [16.6, 16, 15]) {
    expect(tonedOf(cameraAt(zoom)), `${zoom}`).toBe(1);
    expect(calmOf(cameraAt(zoom)), `${zoom}`).toBeGreaterThan(0);
  }
  expect(draw(17.5)).toMatchObject({ u_calm: 0, u_toned: tonedOf(cameraAt(17.5)) });
});

it('asks for its program, and draws, only where roofs are toned or blocks', () => {
  draw(18.5);
  expect(linkBlocks(gl as unknown as GL, {} as Programs, cameraAt(18.5))).toBe(true);
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(draw(15).u_calm).toBe(1);
  expect(gl.drawArrays).toHaveBeenCalledOnce();
});

it('has nothing give way to blocks that cannot be drawn', () => {
  const shown = () => calmShown(gl as unknown as GL, {} as Programs, cameraAt(15));
  expect(shown()).toBe(1);
  vi.mocked(optionalProgram).mockReturnValueOnce(undefined);
  expect(shown()).toBe(0);
});

it('is brightest in the sun, dimmer under a gray sky and darkest at night', () => {
  const light = (over: object) => Math.max(...draw(15, over).u_air);
  const sun = light({});
  const rain = light({ weather: { rain: 1, wind: null } });
  const night = light({ daylight: 0, sun: { altitude: -40, azimuth: 0 } });
  expect(sun).toBeGreaterThan(rain);
  expect(rain).toBeGreaterThan(night);
});

it('keeps every block darker than the main streets that run between them', () => {
  const peak = (color: readonly number[]) => Math.max(...color);
  const brightest = Math.max(...Object.values(BLOCK_TONES).map(peak)) * BLOCK.light[1] * 1.1;
  for (const ink of FAR_INK.slice(1)) expect(brightest).toBeLessThan(0.75 * peak(ink));
});

it('takes characters for its marks, not their names', () => {
  expect(blocksFragment()).not.toMatch(/'.'|undefined|NaN/);
});
