import { expect, it, vi, type Mock } from 'vitest';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import { placeGrid, type View } from './grid';
import type { Sun } from './life/sun';
import type { FrameLighting, Weather } from './passes';
import { EXTENT } from './raster/tile-space';
import { WALL_STRIDE, wallRecords } from './raster/wall-records';
import type { RoadLayers } from './roads';
import { castPass, SHADOWS, shadowPass, shadowStrength, treeShadows } from './shadows';
import { inkTreeVertex } from './shaders/drawings/trees';
import { castVertex } from './shaders/shadows';
import { cityTrees } from './species';
import { FALL, shadowFall } from './sunlight';
import { shakenGlsl } from './touch/shaken';
import type { LiveTouch } from './touch/touches';

const at = (x: number, y: number) => ({ x, y });
const square = [at(100, 100), at(200, 100), at(200, 200), at(100, 200)];

/** Each wall as its two ends and height. */
const walls = (records: number[]) =>
  Array.from({ length: records.length / WALL_STRIDE }, (_, i) =>
    records.slice(i * WALL_STRIDE, i * WALL_STRIDE + 5),
  );

it('records a footprint’s walls with the building on their right, whichever way it was drawn', () => {
  const out = walls(wallRecords([[...square, square[0]!]], 6, EXTENT));
  expect(out).toEqual([
    [100, 100, 200, 100, 6],
    [200, 100, 200, 200, 6],
    [200, 200, 100, 200, 6],
    [100, 200, 100, 100, 6],
  ]);
  const back = walls(wallRecords([[...square].reverse()], 6, EXTENT));
  expect(new Set(back.map(String))).toEqual(new Set(out.map(String)));
  // A courtyard's walls face the other way: the building is around them.
  const yard = [at(140, 140), at(160, 140), at(160, 160), at(140, 160)];
  const inner = walls(wallRecords([square, yard], 6, EXTENT)).slice(4);
  expect(inner).toContainEqual([160, 140, 140, 140, 6]);
});

it('leaves out the edges a tile’s margin cut, but not walls that stand in it', () => {
  const cut = [at(4000, 100), at(4176, 100), at(4176, 200), at(4000, 200)];
  expect(walls(wallRecords([cut], 6, EXTENT))).toEqual([
    [4000, 100, 4176, 100, 6],
    [4176, 200, 4000, 200, 6],
    [4000, 200, 4000, 100, 6],
  ]);
});

it('throws shadows away from the sun, no longer than the map can take', () => {
  const [x, y, length] = shadowFall({ azimuth: 90, altitude: 45 });
  expect([x, y, length].map((n) => Math.round(n * 1000) / 1000)).toEqual([-1, 0, 1]);
  expect(shadowFall({ azimuth: 90, altitude: 5 })[2]).toBe(FALL.ratio);
  expect(shadowFall(null)[2]).toBe(0);
  // They move in steps, not with every second of the sun.
  expect(shadowFall({ azimuth: 90.1, altitude: 45.2 })).toEqual([x, y, length]);
  expect(shadowFall({ azimuth: 91, altitude: 45 })).not.toEqual([x, y, length]);
});

it('takes over from the cells as streets come in', () => {
  expect(shadowStrength(SHADOWS.zoom[0])).toBe(0);
  expect(shadowStrength(SHADOWS.zoom[1])).toBe(1);
});

const view = (lng = 123.19, width = 640): View => ({
  camera: { lat: 13.62, lng, zoom: 19 },
  dpr: 1,
  cellDev: { w: 3, h: 5 },
  labelDev: { w: 9, h: 18 },
  detailZoom: 20,
  width,
  height: 400,
});

const setup = () => {
  const spies: Record<string, unknown> & Record<'draw' | 'freed' | 'equation' | 'blend', Mock> = {
    draw: vi.fn(),
    freed: vi.fn(),
    equation: vi.fn(),
    blend: vi.fn(),
  };
  spies.drawArraysInstanced = spies.draw;
  spies.deleteTexture = spies.freed;
  spies.blendEquation = spies.equation;
  spies.blendFuncSeparate = spies.blend;
  const gl = new Proxy(spies as Record<string, unknown>, {
    get: (target, key: string) => (target[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
  const leaves = {};
  // Of another size, so that the first pass makes its own target and keeps the crowns' shapes.
  const programs = {
    shadows: { width: 1, height: 1, texture: {}, framebuffer: {}, leaves },
  } as unknown as Programs;
  const program = { program: {}, uniformSetters: {} };
  const raster = { classTex: {}, attrTex: {} };
  const targets = { cols: 260, rows: 100, sub: raster, subBase: raster } as unknown as CellTargets;
  const mesh = { walls: { vao: {}, count: 7 }, trees: { vao: {}, count: 3 }, region: {} };
  const layers = () =>
    ({
      region: [],
      tiles: [{ tile: { z: 16, x: 55_247, y: 30_252 }, mesh }],
    }) as unknown as RoadLayers;
  const species = cityTrees({
    mix: { spreading: 1 },
    source: 'test',
    kinds: [
      {
        name: 'Fire tree',
        source: 'test',
        look: 'spreading',
        share: 0.5,
        leaves: [1, 1, 0.5, 0.1, 0.5, 1, 1, 1, 1, 1, 1, 1],
      },
    ],
  });
  const weather = (leaves = 1) =>
    ({ rain: 0, year: { dry: 0, river: 0, kinds: [{ flowers: 0, leaves, turning: 0 }] } }) as unknown as Weather; // prettier-ignore
  const frame = (v: View, l: RoadLayers, sun: Sun | null, leaves?: number) => {
    const placement = placeGrid(v, v.cellDev, targets.cols, targets.rows);
    const lighting = { u_meterOrigin: [0, 0], u_meterStep: [0.4, 0.7] } as unknown as FrameLighting;
    return {
      view: v,
      grid: placement.grid,
      placement,
      layers: l,
      species,
      weather: weather(leaves),
      sun,
      lighting,
    };
  };
  return { spies, gl, leaves, programs, program, targets, layers, frame };
};

it('draws what is cast again only when the view, the tiles, the size or the sun change', () => {
  const { spies, gl, leaves, programs, program, targets, layers, frame } = setup();
  const pass = (v: View, l: RoadLayers, sun: Sun | null, leaves?: number) => {
    spies.draw.mockClear();
    castPass(gl, programs, program, targets, frame(v, l, sun, leaves));
    return spies.draw.mock.calls.map((call) => call[3] as number);
  };
  const first = layers();
  const sun = { azimuth: 120, altitude: 30 };
  expect(pass(view(), first, sun)).toEqual([7, 3]);
  expect(programs.shadows!.leaves).toBe(leaves);
  expect(spies.equation).toHaveBeenLastCalledWith('FUNC_ADD');
  expect(pass(view(), first, sun)).toEqual([]);
  expect(pass(view(), first, { azimuth: 120.1, altitude: 30.1 })).toEqual([]);
  expect(pass(view(), first, { azimuth: 121, altitude: 30 })).toEqual([7, 3]);
  expect(pass(view(123.1901), first, { azimuth: 121, altitude: 30 })).toEqual([7, 3]);
  expect(pass(view(123.1901), layers(), { azimuth: 121, altitude: 30 })).toEqual([7, 3]);
  // Trees that lose their leaves cast less.
  expect(pass(view(123.1901), first, { azimuth: 121, altitude: 30 }, 0.3)).toEqual([7, 3]);
  // At night only the walls' feet are left.
  expect(pass(view(), first, null)).toEqual([7]);
  spies.freed.mockClear();
  expect(pass(view(123.19, 800), first, sun)).toEqual([7, 3]);
  expect(spies.freed).toHaveBeenCalledTimes(1);
});

it('draws what is cast again for as long as somebody shakes a tree, and once after that', () => {
  const { spies, gl, programs, program, targets, layers, frame } = setup();
  const all = frame(view(), layers(), { azimuth: 120, altitude: 30 });
  const drawn = (age?: number) => {
    spies.draw.mockClear();
    const touch = { id: 1, at: [123.19, 13.62], age, seconds: 1, layer: 'over', shake: (age: number) => age }; // prettier-ignore
    const touches = age === undefined ? [] : ([touch] as unknown as LiveTouch[]);
    castPass(gl, programs, program, targets, { ...all, touches });
    return spies.draw.mock.calls.length;
  };
  expect([drawn(), drawn(), drawn(0.5), drawn(0.5), drawn(0.4), drawn(), drawn()]).toEqual([2, 0, 2, 0, 2, 2, 0]); // prettier-ignore
  // It swings with the crown over it, whoever is drawn first.
  for (const shader of [castVertex, inkTreeVertex]) expect(shader).toContain(shakenGlsl);
});

it('multiplies the frame, and draws nothing before it comes in', () => {
  const { spies, gl, programs, program, targets, layers, frame } = setup();
  const both = { casts: program, composite: { ...program } };
  const rest = {
    ...frame(view(), layers(), { azimuth: 120, altitude: 30 }),
    time: 0,
    onDark: true,
    trees: true,
  };
  shadowPass(gl, programs, both, targets, { ...rest, strength: 0 });
  expect(spies.draw).not.toHaveBeenCalled();
  shadowPass(gl, programs, both, targets, { ...rest, strength: 1 });
  expect(spies.blend).toHaveBeenLastCalledWith('DST_COLOR', 'SRC_COLOR', 'ZERO', 'ONE');
});

it('draws what only trees cast where the frame goes without shadows, once its program has linked', () => {
  const { spies, gl, programs, program, targets, layers, frame } = setup();
  const rest = { time: 0, onDark: true, trees: true, strength: 0 };
  const all = { ...frame(view(), layers(), { azimuth: 120, altitude: 30 }), ...rest };
  programs.optional = new Map([['shadow-casts', { failed: true }]]);
  expect(treeShadows(gl, programs, targets, all)).toBe(false);
  expect(spies.draw).not.toHaveBeenCalled();
  programs.optional = new Map([['shadow-casts', { info: program }]]);
  expect(treeShadows(gl, programs, targets, all)).toBe(true);
  expect(spies.draw.mock.calls.map((call) => call[3] as number)).toEqual([3]);
  // The walls are drawn once there are shadows on the frame too.
  spies.draw.mockClear();
  castPass(gl, programs, program, targets, all);
  expect(spies.draw.mock.calls.map((call) => call[3] as number)).toEqual([7, 3]);
});
