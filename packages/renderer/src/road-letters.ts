/**
 * The street surface's CPU side (shaders/road-letters.ts): draws the tiles' road records a second
 * time, into the characters, slabs and ironwork that the road layer (roads.ts) then lights.
 */
import { createTexture, setChangedUniforms, type CellTargets, type GL } from './gpu';
import type { Programs } from './gpu-context';
import type { Grid, GridPlacement, View } from './grid';
import { charScale, INK, inkAtlas } from './ink';
import { optionalProgram } from './optional-programs';
import type { ProgramInfo } from './program-info';
import { roofType } from './roof-letters';
import { roadPlace, type RoadLayers } from './roads';
import { INK_SLOT } from './shaders/ink';
import { roadLettersFragment } from './shaders/road-letters';
import { ROAD_LOOK, roadStripVertex } from './shaders/roads';

/** A street's characters stand this wide, to the ink's own. */
export const ROAD_CHAR = 0.95;

export type SurfaceTarget = {
  width: number;
  height: number;
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  depth: WebGLRenderbuffer;
  /** What it was last drawn for. */
  drawn?: { layers: RoadLayers; lng: number; lat: number; zoom: number };
};

export function releaseSurface(gl: GL, target: SurfaceTarget): void {
  gl.deleteFramebuffer(target.framebuffer);
  gl.deleteRenderbuffer(target.depth);
  gl.deleteTexture(target.texture);
}

function surfaceTarget(gl: GL, programs: Programs, { width, height }: View): SurfaceTarget {
  const old = programs.roadSurface;
  if (old?.width === width && old.height === height) return old;
  if (old) releaseSurface(gl, old);
  const texture = createTexture(gl, gl.RGBA8, gl.RGBA, width, height);
  const framebuffer = gl.createFramebuffer();
  const depth = gl.createRenderbuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, width, height);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  return (programs.roadSurface = { width, height, texture, framebuffer, depth });
}

export const surfaceProgram = (gl: GL, programs: Programs): ProgramInfo | undefined =>
  optionalProgram(gl, programs, 'road-letters', roadStripVertex, roadLettersFragment);

/** Draw every street's surface into the target, unless it already holds this view of these tiles. */
export function surfacePass(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  view: View,
  grid: Grid,
  placement: GridPlacement,
  layers: RoadLayers,
  ribbons: WebGLTexture,
  metersPerPx: number,
  font: string,
): SurfaceTarget | undefined {
  const program = surfaceProgram(gl, programs);
  if (!program) return undefined;
  const target = surfaceTarget(gl, programs, view);
  const { lng, lat, zoom } = view.camera;
  const last = target.drawn;
  if (last?.layers === layers && last.lng === lng && last.lat === lat && last.zoom === zoom)
    return target;
  target.drawn = { layers, lng, lat, zoom };
  const { dpr } = view;
  const atlas = inkAtlas(gl, programs, font);
  const { wide, next } = roofType(
    INK.char.size[0] * charScale(zoom) * dpr * ROAD_CHAR,
    metersPerPx,
  );
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, view.width, view.height);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0.5, 0, 0]);
  gl.clearBufferfv(gl.DEPTH, 0, [1]);
  gl.useProgram(program.program);
  setChangedUniforms(
    program,
    {
      u_size: [view.width, view.height],
      u_dpr: dpr,
      u_least: ROAD_LOOK.least.map((px) => px * dpr),
      u_outside: ROAD_LOOK.outside * dpr,
      u_scale: ROAD_LOOK.scale * dpr,
      u_road: ribbons,
      u_wide: [...wide, next],
      u_lod: wide.map((m) => Math.max(0, Math.log2((INK_SLOT[0] * metersPerPx) / m))),
      u_atlas: atlas,
    },
    programs.fullUniforms,
  );
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  for (const layer of ['tiles', 'region'] as const)
    for (const { tile, mesh } of layers[layer]) {
      const roads = layer === 'region' ? mesh.region.roads : mesh.roads;
      if (!roads) continue;
      const place = roadPlace(placement.tileMatrix(tile), targets, view, grid);
      setChangedUniforms(
        program,
        { u_place: place, u_perMeter: place[0] / roads.unitMeters },
        programs.fullUniforms,
      );
      gl.bindVertexArray(roads.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, roads.count);
    }
  gl.disable(gl.DEPTH_TEST);
  gl.bindVertexArray(null);
  return target;
}
