import { beforeEach, expect, it, vi } from 'vitest';
import type * as GpuModule from '../gpu';
import { setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { DRIFTS } from '../life/drifts';
import type { KindNow } from '../life/year';
import { optionalProgram } from '../optional-programs';
import { letter } from '../shaders/drawings';
import { driftFragment, driftVertex } from '../shaders/drawings/drifts';
import { cityTrees } from '../species';
import { drawDrifts, driftsLie } from './drifts';
import type { DrawingFrame } from './frame';

vi.mock('../gpu', async (load) => ({
  ...(await load<typeof GpuModule>()),
  setChangedUniforms: vi.fn(),
}));
vi.mock('../optional-programs', () => ({ optionalProgram: vi.fn() }));

const gl = {
  useProgram: vi.fn(),
  bindVertexArray: vi.fn(),
  drawArraysInstanced: vi.fn(),
  bindFramebuffer: vi.fn(),
  blitFramebuffer: vi.fn(),
  FRAMEBUFFER: 'both',
  DRAW_FRAMEBUFFER: 'draw',
  TRIANGLE_STRIP: 5,
};
const context = gl as unknown as GL;
const programs = { roads: { texture: 'strips' }, optional: new Map() } as unknown as Programs;
const targets = { cols: 100, rows: 60, sub: {}, subBase: {} } as unknown as CellTargets;

const species = cityTrees({
  mix: { dome: 1 },
  source: 'test',
  kinds: [
    { name: 'Talisay', source: 'test', look: 'dome', share: 0.5 },
    { name: 'Mango', source: 'test', look: 'dome', share: 0.5 },
  ],
});
const talisay = (leaves: number, more: Partial<KindNow> = {}): KindNow => ({ flowers: 0, leaves, turning: 0, lately: 1, before: 1, ...more }); // prettier-ignore
/** A dry month, with one of the two kinds of tree half bare; the wind blows to the west. */
const dry: DrawingFrame['weather'] = {
  rain: 0,
  wind: { from: 90, dir: [-0.9, 0.44], strength: 0.7 },
  lay: [-1, 0],
  year: { dry: 0.4, river: 0, kinds: [talisay(0.5), talisay(1)] },
};
const frame = (over: Partial<DrawingFrame> = {}, zoom = 20) =>
  ({
    view: { camera: { lat: 13.6, lng: 123.2, zoom }, dpr: 1, cellDev: { w: 8, h: 14 }, width: 800, height: 600 }, // prettier-ignore
    grid: { shiftX: 3, shiftY: 5 },
    layers: { region: [], tiles: [{ tile: {}, mesh: { trees: { vao: 'trees', count: 7 } } }, { tile: {}, mesh: {} }] }, // prettier-ignore
    scene: { width: 400, height: 300 },
    placement: { tileMatrix: () => new Float32Array(16) },
    box: [8, 13],
    offset: [0, 0],
    slots: [101, 47],
    base: [0, 0],
    metersPerPx: 0.07,
    species,
    picks: 'picks',
    framebuffer: 'everyone',
    ground: 'ground',
    lighting: { u_meterOrigin: [0, 0], u_meterStep: [0.5, 0.9], u_lampShow: 1 },
    weather: dry,
    theme: { uniforms: {} },
    daylight: 1,
    moon: 0,
    time: 40,
    ...over,
  }) as unknown as DrawingFrame;
/** Everything the program was given, the latest of each. */
const given = () =>
  Object.assign({}, ...vi.mocked(setChangedUniforms).mock.calls.map(([, values]) => values)) as Record<string, unknown>; // prettier-ignore

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(optionalProgram).mockReturnValue({ program: 'drifts' } as never);
});

it('draws a quad for each tree of the tiles that have some, over a copy of the ground', () => {
  drawDrifts(context, programs, targets, frame());
  expect(gl.drawArraysInstanced.mock.calls).toEqual([[5, 0, 4, 7]]);
  expect(gl.blitFramebuffer).toHaveBeenCalledTimes(1);
  // What it draws into after that is the ground again.
  expect(gl.bindFramebuffer.mock.calls).toEqual([['draw', 'everyone'], ['both', 'ground']]); // prettier-ignore
  expect(given()).toMatchObject({ u_picks: 'picks', u_road: 'strips', u_season: 1, u_wet: 0 });
});

it('asks for no program out of season, for evergreens, from afar or where quality has none', () => {
  const { year } = dry;
  const none: DrawingFrame[] = [
    frame({ weather: { ...dry, lay: undefined } }),
    frame({ weather: { ...dry, year: undefined } }),
    // In December a tree may be bare, and its leaves are wet.
    frame({ weather: { ...dry, year: { ...year!, dry: 0.01 } } }),
    frame({ weather: { ...dry, year: { ...year!, kinds: [talisay(1), talisay(1)] } } }),
    frame({ species: cityTrees() }),
    frame({ crowned: true }),
    frame({}, 15),
    frame({ layers: { region: [], tiles: [{ tile: {}, mesh: {} }] } as never }),
  ];
  for (const still of none) drawDrifts(context, programs, targets, still);
  drawDrifts(context, { ...programs, roads: undefined }, targets, frame());
  expect(optionalProgram).not.toHaveBeenCalled();
  expect(gl.blitFramebuffer).not.toHaveBeenCalled();
  // Nor is anything copied before it has linked.
  vi.mocked(optionalProgram).mockReturnValue(undefined);
  drawDrifts(context, programs, targets, frame());
  expect(optionalProgram).toHaveBeenCalledTimes(1);
  expect(gl.blitFramebuffer).not.toHaveBeenCalled();
});

it('begins with the first trees that shed', () => {
  const at = (leaves: number) =>
    driftsLie({ species, weather: { ...dry, year: { ...dry.year!, kinds: [talisay(leaves)] } } });
  expect([1, 0.99, 0.9, 0.4].map(at)).toEqual([false, false, true, true]);
});

it('lays them by the season’s wind, whichever way it veers just now', () => {
  drawDrifts(context, programs, targets, frame());
  expect(given()).toMatchObject({ u_lay: [-1, 0], u_windDir: [-0.9, 0.44] });
});

it('has the latest places a vehicle went through, where they are on the canvas', () => {
  const through = Array.from({ length: DRIFTS.wakes + 2 }, (_, i) => [i, 10, 1, 1.5] as const);
  drawDrifts(context, programs, targets, frame({ weather: { ...dry, leafWakes: through } }));
  const { u_wakeCount, u_wakes } = given() as { u_wakeCount: number; u_wakes: number[] };
  expect(u_wakeCount).toBe(DRIFTS.wakes);
  expect(u_wakes).toHaveLength(4 * DRIFTS.wakes);
  expect(u_wakes.slice(0, 4)).toEqual([2 * 8 - 3, 10 * 14 - 5, 1, 1.5]);
  // Where motion is reduced nothing flies up.
  drawDrifts(context, programs, targets, frame({ time: 0, weather: { ...dry, leafWakes: through } })); // prettier-ignore
  expect(given().u_wakeCount).toBe(0);
});

it('asks for nothing in its shaders that it is not given', () => {
  drawDrifts(context, programs, targets, frame());
  const has = given();
  const asked = [driftVertex, driftFragment].flatMap((shader) => [...shader.matchAll(/^uniform \w+ (\w+)/gm)].map(([, name]) => name!)); // prettier-ignore
  // Only the woods and the bushes, which it does not draw, stand on a lattice.
  const lattice = ['u_lattice', 'u_apart', 'u_come', 'u_wooded'];
  expect(asked.filter((name) => !(name in has) && !lattice.includes(name))).toEqual([]);
});

it('names its characters in the shader, and leaves none unresolved', () => {
  expect(driftFragment.replace(/\/\/.*/g, '')).not.toMatch(/['"`\\]/);
  for (const leaf of ['%', '&', '*', ';', ',']) expect(driftFragment).toContain(`${letter(leaf)}`);
});
