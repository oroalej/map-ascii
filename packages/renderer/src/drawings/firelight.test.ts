import { beforeEach, expect, it, vi } from 'vitest';
import type { FireLight } from '../fire/blaze';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import { FIRELIT, firelightFragment } from '../shaders/drawings/firelight';
import { drawFirelight } from './firelight';
import type { DrawingFrame } from './frame';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn(() => ({ program: 'warm' })) }));

const [drawArrays, blendFuncSeparate] = [vi.fn(), vi.fn()];
const gl = {
  DST_COLOR: 'of the picks',
  SRC_COLOR: 'of the light',
  ZERO: 0,
  ONE: 1,
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  enable: vi.fn(),
  disable: vi.fn(),
  blendFuncSeparate,
  drawArrays,
} as unknown as GL;
const programs = { emptyVao: 'empty' } as unknown as Programs;
const targets = { sub: {}, subBase: {} } as unknown as CellTargets;
const FIRE: FireLight = { at: [123, 13], reach: 20, strength: 0.8 };
const frame = (fire?: FireLight, u_lampDay = 0, focused = false) =>
  ({
    metersPerPx: 0.25,
    box: [7, 12],
    base: [0, 0],
    offset: [0, 0],
    scene: { texture: 'scene', width: 350, height: 360 },
    view: { cellDev: { w: 7, h: 12 } },
    grid: { shiftX: 3, shiftY: 5 },
    placement: { toCell: () => [10, 20] },
    theme: { uniforms: { accent: [1, 1, 1] } },
    lighting: { u_lampShow: 1, u_lampDay },
    focused,
    fires: fire ? [fire] : [],
  }) as unknown as DrawingFrame;
const draw = (...of: Parameters<typeof frame>) =>
  drawFirelight(gl, programs, targets, frame(...of));
const given = () => vi.mocked(setChangedUniforms).mock.lastCall![1];
beforeEach(() => vi.clearAllMocks());

it('costs nothing while no house burns, and does nothing by day', () => {
  draw();
  expect(optionalProgram).not.toHaveBeenCalled();
  draw(FIRE, 1);
  // The legend's focus stays plain to see.
  draw(FIRE, 0, true);
  expect(drawArrays).not.toHaveBeenCalled();
  draw(FIRE);
  expect(drawArrays).toHaveBeenCalledOnce();
});

it('shines from where the house is on the screen, less at dusk than at night', () => {
  draw(FIRE);
  expect(given().u_fires).toEqual([10 * 7 - 3, 20 * 12 - 5, 80, 0.8, ...Array<number>(12).fill(0)]);
  draw(FIRE, 0.4);
  const [, , , dusk] = given().u_fires as number[];
  expect(dusk).toBeGreaterThan(0);
  expect(dusk).toBeLessThan(0.8);
});

it('makes what is there more orange, by its color alone', () => {
  draw(FIRE);
  // Twice the picks times the light, and which character each is stays.
  expect(blendFuncSeparate).toHaveBeenCalledWith('of the picks', 'of the light', 0, 1);
  const [red, green, blue] = FIRELIT.color;
  expect(red).toBeLessThanOrEqual(2);
  expect([red > 1, green < 1, blue < green]).toEqual([true, true, true]);
});

it('asks for nothing in its shader that it is not given', () => {
  draw(FIRE);
  const asked = [...firelightFragment.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!);
  expect(asked).toContain('u_fires');
  expect(asked.filter((name) => !(name in given()))).toEqual([]);
});
