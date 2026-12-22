import { expect, it, vi, type Mock } from 'vitest';
import { classId, MAX_CLASSES } from './classes';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import { placeGrid, type View } from './grid';
import { surfaceCellBits } from './surfaces';
import { KEEP_SHIFT } from './life/config';
import { EXTENT } from './raster/geometry';
import { lngLatToTile } from './raster/tile-space';
import {
  groundFills,
  layersInView,
  roadCellBits,
  roadCovers,
  roadPlace,
  roadStrength,
  roadStripPass,
  streetFills,
  type RoadLayers,
} from './roads';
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
  const bits = surfaceCellBits(-1);
  const out = roadCellBits(bits);
  for (const name of ['road_major', 'road_mid', 'road_minor']) {
    expect(out[classId(name)]! >> KEEP_SHIFT).toBe(0);
    expect(out[classId(name)]).toBe(bits[classId(name)]! & ((1 << KEEP_SHIFT) - 1));
  }
  expect(out[classId('path')]).toBe(bits[classId('path')]);
  expect(out[classId('grass')]).toBe(bits[classId('grass')]);
  // The glyph pass compares its uniforms by identity first: the same table comes back each frame.
  expect(roadCellBits(bits)).toBe(out);
});

it('hides roads under crowns, roofs and markers', () => {
  const covers = roadCovers();
  expect(covers[classId('tree_crown')]).toBe(RoadCover.over);
  expect(covers[classId('building')]).toBe(RoadCover.standing);
  expect(covers[classId('marker_school')]).toBe(RoadCover.cell);
  for (const name of ['road_mid', 'water_river', 'grass', 'path'])
    expect(covers[classId(name)]).toBe(RoadCover.none);
});

it('comes in past zoom 15', () => {
  expect(roadStrength(15)).toBe(0);
  expect(roadStrength(15.5)).toBe(1);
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

it('leaves out the tiles that have nothing on screen', () => {
  const v = view();
  const [cols, rows] = [900, 500];
  const placement = placeGrid(v, v.cellDev, cols, rows, { cols: 300, rows: 200 });
  const { x, y } = lngLatToTile({ z: 16, x: 0, y: 0 }, v.camera.lng, v.camera.lat);
  const [atX, atY] = [Math.floor(x / EXTENT), Math.floor(y / EXTENT)];
  const around = [-1, 0, 1].flatMap((dy) =>
    [-1, 0, 1].map((dx) => ({ tile: { z: 16, x: atX + dx, y: atY + dy } })),
  );
  const layers = { region: around, tiles: around } as unknown as RoadLayers;
  const shown = layersInView(layers, placement, { cols, rows }, v, placement.grid);
  expect(shown.region).toEqual(shown.tiles);
  expect(shown.tiles).toContain(around[4]);
  expect(shown.tiles.length).toBeLessThan(5);
  // Farther out, all of them are in view.
  const far = view({ zoom: 15 });
  const wide = placeGrid(far, far.cellDev, cols, rows);
  expect(layersInView(layers, wide, { cols, rows }, far, wide.grid).tiles).toHaveLength(9);
});

it('lights the streets by what they are made of, and nothing else', () => {
  const fillColors = new Float32Array(MAX_CLASSES * 3).fill(0.5),
    fills = new Float32Array(MAX_CLASSES).fill(0.2);
  const at = (strength = 1) => streetFills({ fillColors, fills }, [0, 0, 0], strength);
  const minor = classId('road_minor');
  // At the layer's start they are the theme's own.
  expect(at(0).fillColors[minor * 3]).toBeCloseTo(0.1);
  expect(at().fillColors[minor * 3]).toBeGreaterThan(0.25);
  expect(at().fills[minor]).toBe(1);
  expect(at().fills[classId('grass')]).toBeCloseTo(0.2);
  expect(fills[minor]).toBeCloseTo(0.2);
  // The glyph pass compares its uniforms by identity first.
  expect(at()).toBe(at());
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
