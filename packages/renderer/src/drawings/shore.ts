/**
 * Where the rivers' banks are and what stands on them (shaders/drawings/shore.ts), a texel for each
 * character, for the ground to read as it draws the slopes, the reflections and the sky in the water.
 * Drawn again only when the view, the tiles or the level of the rivers have changed.
 */
import { altitudeOf, skyAt } from '../fields/mirror';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { moonShown } from '../life/moon';
import { risen } from '../life/river-look';
import { clamp } from '../math';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { roadPlace, type RoadLayers } from '../roads';
import {
  mirroredFragment,
  mirroredVertex,
  shoreFragment,
  shoreVertex,
} from '../shaders/drawings/shore';
import { shadowFall } from '../sunlight';
import type { DrawingFrame } from './frame';
import { sunShade } from './shade';

type Held = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  depth: WebGLRenderbuffer;
  slots: string;
  drawn?: { layers: RoadLayers; key: string };
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Held>();
/** What the ground was last drawn with. */
const shown = new WeakMap<Programs, WebGLTexture>();

function targetOf(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Held {
  const old = held.get(info);
  if (old?.slots === slots.join()) return old;
  if (old) {
    gl.deleteTexture(old.texture);
    gl.deleteRenderbuffer(old.depth);
  }
  const framebuffer = old?.framebuffer ?? gl.createFramebuffer();
  gl.activeTexture(gl.TEXTURE0);
  const texture = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
  const depth = gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER, depth);
  gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, ...slots);
  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, depth);
  const anew: Held = { texture, framebuffer, depth, slots: slots.join() };
  held.set(info, anew);
  return anew;
}

export const linkShore = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'shore', shoreVertex, shoreFragment);
export const linkShoreTrees = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'shore-trees', mirroredVertex, mirroredFragment);

/** Draws it, if a river is near; the picks of what stands still are bound again after it. */
export function castShore(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
): void {
  shown.delete(programs);
  const { layers, slots, box, offset, base, view, grid, placement, metersPerPx, weather } = frame;
  // None of it in past years: what the banks are like is an impression of today's.
  if (!frame.brooks || !layers.tiles.some(({ mesh }) => mesh.shore)) return;
  const info = linkShore(gl, programs);
  const trees = linkShoreTrees(gl, programs);
  if (!info || !trees) return;
  const own = targetOf(gl, info, slots);
  shown.set(programs, own.texture);
  const river = weather.year?.river ?? 0;
  const key = [view.camera.zoom, ...base, ...offset, ...box, river, !!frame.crowned].join();
  if (own.drawn?.layers === layers && own.drawn.key === key) return;
  own.drawn = { layers, key };
  const same = { u_box: box, u_offset: offset, u_slots: slots, u_perMeter: 1 / metersPerPx };
  const places = layers.tiles.map(({ tile, mesh }) => ({
    mesh,
    u_place: roadPlace(placement.tileMatrix(tile), targets, view, grid),
  }));
  const draw = (program: ProgramInfo, kind: 'shore' | 'trees') => {
    for (const { mesh, u_place } of places) {
      const records = mesh[kind];
      if (!records?.count) continue;
      setChangedUniforms(program, { u_place }, programs.fullUniforms);
      gl.bindVertexArray(records.vao);
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, records.count);
    }
  };
  gl.bindFramebuffer(gl.FRAMEBUFFER, own.framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.clearBufferfv(gl.COLOR, 0, [1, 0, 0, 0]);
  gl.clearBufferfv(gl.DEPTH, 0, [1]);
  gl.enable(gl.DEPTH_TEST);
  gl.depthFunc(gl.LESS);
  gl.depthMask(true);
  gl.useProgram(info.program);
  setChangedUniforms(
    info,
    {
      ...same,
      u_level: [Math.max(0, -river), risen(river)],
      u_subClass: (frame.crowned ? targets.sub : targets.subBase).classTex,
      u_shift: [grid.shiftX, grid.shiftY],
      u_cell: [view.cellDev.w, view.cellDev.h],
    },
    programs.fullUniforms,
  );
  draw(info, 'shore');
  gl.disable(gl.DEPTH_TEST);
  // Over that, in alpha alone, what of the trees lies in the water.
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  gl.colorMask(false, false, false, true);
  gl.useProgram(trees.program);
  setChangedUniforms(trees, same, programs.fullUniforms);
  draw(trees, 'trees');
  gl.colorMask(true, true, true, true);
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);
  gl.bindVertexArray(null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.ground);
}

/** From which level on a river stands over its banks and not at them, to where nothing of them is left. */
const DROWNS = [1, 1.4] as const;

/** What `shoreGlsl` asks for; `none` is any texture, for a frame without a river. */
export function shoreUniforms(programs: Programs, frame: DrawingFrame, none: WebGLTexture) {
  const { sun, daylight, moon, weather, view } = frame;
  const texture = shown.get(programs);
  const river = weather.year?.river ?? 0;
  const { sky } = skyAt(
    sun?.altitude ?? altitudeOf(daylight),
    weather.cloudCover ?? 0,
    moonShown(moon, daylight),
  );
  const [east, south] = shadowFall(sun);
  return {
    u_shore: texture ?? none,
    u_shored: !!texture,
    u_rivers: !!frame.rivers,
    u_banked: clamp((DROWNS[1] - river) / (DROWNS[1] - DROWNS[0])),
    // Not what lies right beside the sun: that glitters by itself.
    u_skies: sky.slice(3, 12),
    u_lit: [-east, -south, sun ? sunShade(view.camera, frame) : 0],
  };
}
