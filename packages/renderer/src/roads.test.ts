import { expect, it, vi, type Mock } from 'vitest';
import { classId, MAX_CLASSES } from './classes';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import { placeGrid, type View } from './grid';
import { inkCellBits } from './ink';
import { INK_KEEP_SHIFT } from './life/config';
import type { OptionalLinks } from './optional-programs';
import { EXTENT } from './raster/geometry';
import {
  groundFills,
  roadCellBits,
  roadCovers,
  roadLift,
  roadPlace,
  roadPrograms,
  roadStrength,
  roadStripPass,
  ROADS,
  type RoadLayers,
} from './roads';
import type { ProgramInfo } from './program-info';
import { RoadCover } from './shaders/roads';

const view = (over: Partial<View['camera']> = {}): View => ({
  camera: { lat: 13.62, lng: 123.19, zoom: 19, ...over },
  dpr: 1,
  cellDev: { w: 3, h: 5 },
  labelDev: { w: 9, h: 18 },
  detailZoom: 20,
  width: 640,
  height: 400,
});

it('drops the streets’ own glyphs and nothing else', () => {
  const bits = inkCellBits(-1);
  const out = roadCellBits(bits);
  for (const name of ['road_major', 'road_mid', 'road_minor']) {
    expect(out[classId(name)]! >> INK_KEEP_SHIFT).toBe(0);
    expect(out[classId(name)]).toBe(bits[classId(name)]! & ((1 << INK_KEEP_SHIFT) - 1));
  }
  expect(out[classId('path')]).toBe(bits[classId('path')]);
  expect(out[classId('grass')]).toBe(bits[classId('grass')]);
  // The glyph pass compares its uniforms by identity first: the same table comes back each frame.
  expect(roadCellBits(bits)).toBe(out);
  // The tracks' go only once they are drawn as lines.
  expect(out[classId('rail')]).toBe(bits[classId('rail')]);
  const railless = roadCellBits(bits, true);
  expect(railless[classId('rail')]! >> INK_KEEP_SHIFT).toBe(0);
  expect(railless[classId('road_mid')]).toBe(out[classId('road_mid')]);
  expect(roadCellBits(bits, true)).toBe(railless);
});

it('hides roads under crowns, roofs and markers', () => {
  const covers = roadCovers();
  expect(covers[classId('tree_crown')]).toBe(RoadCover.over);
  expect(covers[classId('building')]).toBe(RoadCover.standing);
  expect(covers[classId('marker_school')]).toBe(RoadCover.cell);
  for (const name of ['road_mid', 'water_river', 'grass', 'path'])
    expect(covers[classId(name)]).toBe(RoadCover.none);
});

it('comes in past zoom 15 and settles into its real surface close to', () => {
  expect(roadStrength(15)).toBe(0);
  expect(roadStrength(15.5)).toBe(1);
  expect(roadLift(16)).toBe(1);
  expect(roadLift(ROADS.lift[0])).toBeCloseTo(0);
  expect(roadLift(20)).toBe(0);
});

it('packs each class’s fill with its share', () => {
  const colors = Float32Array.from({ length: MAX_CLASSES * 3 }, (_, i) => i);
  const shares = Float32Array.from({ length: MAX_CLASSES }, (_, i) => i / 64);
  expect([...groundFills(colors, shares).slice(8, 12)]).toEqual([6, 7, 8, 2 / 64]);
});

it('puts a tile’s corner where the cells do', () => {
  const v = view();
  const [cols, rows] = [260, 100];
  const placement = placeGrid(v, v.cellDev, cols, rows);
  const n = 2 ** 16;
  const lat = (v.camera.lat * Math.PI) / 180;
  const fx = ((v.camera.lng + 180) / 360) * n;
  const fy = ((1 - Math.asinh(Math.tan(lat)) / Math.PI) / 2) * n;
  const tile = { z: 16, x: Math.floor(fx), y: Math.floor(fy) };
  const place = roadPlace(placement.tileMatrix(tile), { cols, rows }, v, placement.grid);
  // The camera's own point is the middle of the screen, to the pixel the grid rounds to.
  const [x, y] = [(fx - tile.x) * EXTENT, (fy - tile.y) * EXTENT];
  expect(Math.abs(x * place[0] + place[2] - 320)).toBeLessThanOrEqual(1);
  expect(Math.abs(y * place[1] + place[3] - 200)).toBeLessThanOrEqual(1);
});

it('submits its two programs one after the other', () => {
  const info = { program: {} } as ProgramInfo;
  const optional: OptionalLinks = new Map([['road-strips', { info }]]);
  const programs = { optional, baseLinks: { pending: new Map([['x', { ready: () => false }]]) } };
  // The first is linked, the second waits its turn: the map keeps the cells' own streets.
  expect(roadPrograms({} as GL, programs as unknown as Programs)).toBeUndefined();
  optional.set('roads', { info });
  expect(roadPrograms({} as GL, programs as unknown as Programs)).toEqual({
    strips: info,
    composite: info,
  });
});

it('redraws its strips only when the view or the tiles change', () => {
  const spies: Record<string, unknown> & Record<'draw' | 'equation' | 'texture', Mock> = {
    draw: vi.fn(),
    equation: vi.fn(),
    texture: vi.fn(() => ({})),
  };
  spies.drawArraysInstanced = spies.draw;
  spies.blendEquation = spies.equation;
  spies.createTexture = spies.texture;
  const gl = new Proxy(spies as Record<string, unknown>, {
    get: (target, key: string) => (target[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
  }) as unknown as GL;
  const programs = {} as Programs;
  const program = { program: {}, uniformSetters: {} };
  const targets = { cols: 260, rows: 100 } as CellTargets;
  const roads = { vao: {}, buffer: {}, count: 7, unitMeters: 0.14 };
  const mesh = { roads, region: {} } as unknown as RoadLayers['tiles'][number]['mesh'];
  const layers = (): RoadLayers => ({
    region: [],
    tiles: [{ tile: { z: 16, x: 55_247, y: 30_252 }, mesh }],
  });
  const first = layers();
  const draw = (v: View, l: RoadLayers) => {
    const placement = placeGrid(v, v.cellDev, targets.cols, targets.rows);
    roadStripPass(gl, programs, program, targets, v, placement.grid, placement, l);
    return spies.draw.mock.calls.length;
  };
  expect(draw(view(), first)).toBe(1);
  expect(spies.draw).toHaveBeenCalledWith('TRIANGLE_STRIP', 0, 4, 7);
  // Blending is left as the passes expect it.
  expect(spies.equation).toHaveBeenLastCalledWith('FUNC_ADD');
  expect(draw(view(), first)).toBe(1);
  expect(draw(view({ lng: 123.1901 }), first)).toBe(2);
  expect(draw(view({ lng: 123.1901 }), layers())).toBe(3);
  expect(spies.texture).toHaveBeenCalledTimes(1);
});
