import { expect, it, vi } from 'vitest';
import type { CellTargets, GL } from './gpu';
import type { Programs } from './gpu-context';
import { placeGrid, type View } from './grid';
import type { ProgramInfo } from './program-info';
import { surfacePass } from './road-letters';
import type { RoadLayers } from './roads';

const view = (lng = 123.19, width = 640): View => ({
  camera: { lat: 13.62, lng, zoom: 19 },
  dpr: 1,
  cellDev: { w: 3, h: 5 },
  labelDev: { w: 9, h: 18 },
  detailZoom: 20,
  width,
  height: 400,
});

it('draws the street surface again only when the view, the tiles or the size change', () => {
  const draw = vi.fn();
  const freed = vi.fn();
  const gl = new Proxy(
    { drawArraysInstanced: draw, deleteTexture: freed },
    {
      get: (target, key: string) => (target[key] ??= /^[A-Z]/.test(key) ? key : vi.fn(() => ({}))),
    },
  ) as unknown as GL;
  const info = { program: {}, uniformSetters: {} };
  const programs = {
    optional: new Map([['road-letters', { info }]]),
    inkAtlas: { font: 'mono', texture: {} },
  } as unknown as Programs;
  const targets = { cols: 260, rows: 100 } as CellTargets;
  const mesh = { roads: { vao: {}, count: 7, unitMeters: 0.14 }, region: {} };
  const layers = () =>
    ({
      region: [],
      tiles: [{ tile: { z: 16, x: 55_247, y: 30_252 }, mesh }],
    }) as unknown as RoadLayers;
  const pass = (v: View, l: RoadLayers) => {
    const placement = placeGrid(v, v.cellDev, targets.cols, targets.rows);
    surfacePass(gl, programs, targets, v, placement.grid, placement, l, {}, 0.14, 'mono');
    return draw.mock.calls.length;
  };
  const first = layers();
  expect(pass(view(), first)).toBe(1);
  expect(draw).toHaveBeenCalledWith('TRIANGLE_STRIP', 0, 4, 7);
  expect(pass(view(), first)).toBe(1);
  expect(pass(view(123.1901), first)).toBe(2);
  const other = layers();
  expect(pass(view(123.1901), other)).toBe(3);
  expect(freed).not.toHaveBeenCalled();
  // A new size takes a new target, and lets the old one go.
  expect(pass(view(123.1901, 800), other)).toBe(4);
  expect(freed).toHaveBeenCalledTimes(1);
});
