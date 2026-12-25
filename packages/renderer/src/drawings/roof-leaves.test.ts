import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import type { KindNow } from '../life/year';
import { optionalProgram } from '../optional-programs';
import { roofLeavesFragment, roofLeavesVertex } from '../shaders/drawings/roof-leaves';
import { cityTrees } from '../species';
import type { DrawingFrame } from './frame';
import { drawRoofLeaves } from './roof-leaves';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const gl = { useProgram: vi.fn(), bindVertexArray: vi.fn(), drawArraysInstanced: vi.fn(), TRIANGLE_STRIP: 5 }; // prettier-ignore
const context = gl as unknown as GL;
const programs = { roads: { texture: 'strips' }, optional: new Map() } as unknown as Programs;
const targets = { cols: 100, rows: 60, sub: {}, subBase: { attrTex: 'attrs' } } as unknown as CellTargets; // prettier-ignore
const species = cityTrees({ mix: { dome: 1 }, source: 'test', kinds: [{ name: 'Talisay', source: 'test', look: 'dome', share: 1 }] }); // prettier-ignore
const talisay = (leaves: number): KindNow => ({ flowers: 0, leaves, turning: 0, lately: 1, before: 1 }); // prettier-ignore
const dry: DrawingFrame['weather'] = {
  rain: 0,
  wind: { from: 90, dir: [-0.9, 0.44], strength: 0.7 },
  lay: [-1, 0],
  year: { dry: 0.4, river: 0, kinds: [talisay(0.5)] },
};
const frame = (over: Partial<DrawingFrame> = {}, zoom = 20) =>
  ({
    view: { camera: { lat: 13.6, lng: 123.2, zoom }, dpr: 1, cellDev: { w: 8, h: 14 }, width: 800, height: 600 }, // prettier-ignore
    grid: { shiftX: 3, shiftY: 5 },
    layers: { region: [], tiles: [{ tile: {}, mesh: { trees: { vao: 'trees', count: 7 } } }, { tile: {}, mesh: {} }] }, // prettier-ignore
    scene: { width: 400, height: 300 },
    placement: { tileMatrix: () => new Float32Array(16) },
    ...{ box: [8, 13], offset: [0, 0], slots: [101, 47], base: [0, 0], metersPerPx: 0.07 },
    ...{ species, picks: 'picks', ground: 'ground', weather: dry, daylight: 1, moon: 0, time: 40 },
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [0.5, 0.9], u_lampShow: 1 },
    theme: { uniforms: {}, map: { tables: { colors: new Float32Array(4 * 64) } } },
    ...over,
  }) as unknown as DrawingFrame;
const given = () =>
  Object.assign({}, ...vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values)) as Record<string, unknown>; // prettier-ignore

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue({ program: 'leaves' } as never);
});

it('draws a quad for each tree, in the season in which they shed', () => {
  drawRoofLeaves(context, programs, targets, frame());
  expect(gl.drawArraysInstanced.mock.calls).toEqual([[5, 0, 4, 7]]);
  expect(given()).toMatchObject({ u_subAttr: 'attrs', u_season: 1, u_lay: [-1, 0], u_wet: 0 });
});

it('asks for no program while nothing has been shed, from afar, or once the crowns are drawn', () => {
  for (const none of [
    frame({ weather: { ...dry, year: { ...dry.year!, kinds: [talisay(1)] } } }),
    frame({ weather: { ...dry, year: { ...dry.year!, dry: 0.01 } } }),
    frame({ crowned: true }),
    frame({}, 16),
    frame({ layers: { region: [], tiles: [{ tile: {}, mesh: {} }] } as never }),
  ])
    drawRoofLeaves(context, programs, targets, none);
  expect(optionalProgram).not.toHaveBeenCalled();
});

it('asks for nothing in its shaders that it is not given', () => {
  drawRoofLeaves(context, programs, targets, frame());
  const has = given();
  const asked = [roofLeavesVertex, roofLeavesFragment].flatMap((shader) => [...shader.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!)); // prettier-ignore
  const lattice = ['u_lattice', 'u_apart', 'u_come', 'u_wooded'];
  expect(asked.filter((name) => !(name in has) && !lattice.includes(name))).toEqual([]);
  expect(roofLeavesFragment.replace(/\/\/.*/g, '')).not.toMatch(/['"`\\]/);
});
