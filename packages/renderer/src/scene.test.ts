import { expect, it, vi } from 'vitest';
import type { GL } from './gpu';
import type { Programs } from './gpu-context';
import { cellAt, placeGrid, type Grid, type View } from './grid';
import {
  bindFrame,
  coarse,
  coarseView,
  SCENE,
  sceneGrid,
  sceneTarget,
  sceneView,
  type SceneTarget,
} from './scene';
import { bootGlyphFragment } from './shaders/boot';
import { glyphFragmentFor } from './shaders/glyph';

const view = (width = 641, height = 399): View => ({
  camera: { lat: 13.62, lng: 123.19, zoom: 17.4 },
  dpr: 2,
  cellDev: { w: 7, h: 11 },
  labelDev: { w: 18, h: 36 },
  detailZoom: 18,
  width,
  height,
});
const scene = { width: 321, height: 200, framebuffer: 'scene fbo' } as unknown as SceneTarget;

/** Every GL constant is its own name, and every call is recorded. */
const fakeGl = () => {
  const calls: Record<string, ReturnType<typeof vi.fn>> = {};
  const gl = new Proxy(
    {},
    {
      get: (_, key: string) =>
        /^[A-Z]/.test(key) ? key : (calls[key] ??= vi.fn(() => ({ made: key }))),
    },
  ) as unknown as GL;
  return { gl, calls };
};

it('covers every pixel of the canvas, whatever its size', () => {
  const { gl } = fakeGl();
  for (const [width, height] of [
    [640, 400],
    [641, 399],
    [1, 1],
  ] as const) {
    const target = sceneTarget(gl, {} as Programs, view(width, height));
    for (const [across, canvas] of [
      [target.width, width],
      [target.height, height],
    ] as const) {
      expect(Number.isInteger(across)).toBe(true);
      expect(across * SCENE).toBeGreaterThanOrEqual(canvas);
      expect((across - 1) * SCENE).toBeLessThan(canvas);
    }
  }
});

it('keeps its textures until the canvas changes size, and frees them then', () => {
  const { gl, calls } = fakeGl();
  const programs = {} as Programs;
  const first = sceneTarget(gl, programs, view());
  expect(programs.scene).toBe(first);
  expect(calls.createTexture).toHaveBeenCalledTimes(2);
  expect(calls.bindFramebuffer).toHaveBeenLastCalledWith('FRAMEBUFFER', null);
  expect(sceneTarget(gl, programs, view())).toBe(first);
  expect(calls.createTexture).toHaveBeenCalledTimes(2);
  expect(calls.deleteTexture).toBeUndefined();

  const second = sceneTarget(gl, programs, view(800));
  expect(second).not.toBe(first);
  expect(programs.scene).toBe(second);
  expect(calls.deleteTexture!.mock.calls).toEqual([[first.texture], [first.blank]]);
  expect(calls.deleteFramebuffer).toHaveBeenCalledExactlyOnceWith(first.framebuffer);
});

it('keeps every point of the ground where it is on the canvas', () => {
  const v = view();
  const { cellDev, labelDev } = v;
  const cells = placeGrid(v, cellDev, 200, 80).grid;
  const labels = placeGrid(v, labelDev, 80, 30).grid;
  const half = sceneView(v, scene);
  expect(half).toMatchObject({
    camera: v.camera,
    width: scene.width,
    height: scene.height,
    detailZoom: v.detailZoom,
  });
  // As large in CSS px as the canvas, to within the pixel an odd one lacks.
  expect(half.width / half.dpr - v.width / v.dpr).toBeCloseTo((SCENE - 1) / v.dpr);
  const cell = (at: number, grid: Grid, { w, h }: { w: number; h: number }) =>
    cellAt([at, at], 1, { ...grid, cellWidth: w, cellHeight: h });
  for (const px of [0, 1, 57.5, 199])
    for (const [grid, size, smaller] of [
      [cells, cellDev, half.cellDev],
      [labels, labelDev, half.labelDev],
    ] as const) {
      const [col, row] = cell(px, sceneGrid(grid), smaller);
      const [wasCol, wasRow] = cell(px * SCENE, grid, size);
      expect(col).toBeCloseTo(wasCol, 6);
      expect(row).toBeCloseTo(wasRow, 6);
    }
  expect(sceneGrid(cells)).toMatchObject({
    originCol: cells.originCol,
    originRow: cells.originRow,
  });
});

it('gives a pass that reads whole glyphs the canvas’s own pixels, drawn into the scene', () => {
  const v = view();
  const whole = coarseView(v, scene);
  expect(whole).toMatchObject({ dpr: v.dpr, cellDev: v.cellDev, labelDev: v.labelDev });
  // Its pixels are the scene's, a whole number each: `coarse` steps over the rest.
  expect([whole.width, whole.height]).toEqual([scene.width * SCENE, scene.height * SCENE]);
  expect(whole.frame).toEqual({ framebuffer: 'scene fbo', width: 321, height: 200 });
  expect(sceneView(v, scene).frame).toEqual(whole.frame);
  expect(v.frame).toBeUndefined();
});

it('scales every pixel a shader asks for', () => {
  const sources = [
    'a = gl_FragCoord.xy; b = gl_FragCoord.y;',
    bootGlyphFragment,
    glyphFragmentFor(),
  ];
  const scaled = `(gl_FragCoord * vec4(${SCENE}.0, ${SCENE}.0, 1.0, 1.0))`;
  for (const source of sources) {
    const uses = source.split('gl_FragCoord').length - 1;
    expect(uses).toBeGreaterThan(0);
    const out = coarse(source);
    expect(out.split(scaled).length - 1).toBe(uses);
    expect(out.replaceAll(scaled, 'gl_FragCoord')).toBe(source);
  }
});

it('binds the scene for a view of it, and the canvas for any other', () => {
  const { gl, calls } = fakeGl();
  bindFrame(gl, coarseView(view(), scene));
  expect(calls.bindFramebuffer).toHaveBeenLastCalledWith('FRAMEBUFFER', 'scene fbo');
  expect(calls.viewport).toHaveBeenLastCalledWith(0, 0, 321, 200);
  bindFrame(gl, view());
  expect(calls.bindFramebuffer).toHaveBeenLastCalledWith('FRAMEBUFFER', null);
  expect(calls.viewport).toHaveBeenLastCalledWith(0, 0, 641, 399);
});
