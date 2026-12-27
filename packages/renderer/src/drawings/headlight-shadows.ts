/**
 * The long shadows in headlights by night: whoever and whatever stands in a vehicle's light throws one
 * over the ground behind, away from its lamps, and as those pass it swings round. Drawn after the
 * headlights, over the light that falls there (headlights.ts), and in every frame, as they move.
 */
import { characterMeters, ramp } from '../characters';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { lightOn, SHADE, shadesOf, stillCasters, tileAt, type Still } from '../life/headlight-shadows'; // prettier-ignore
import { LONGEST } from '../life/headlight-looks';
import { HEADLIGHTS, type Stander } from '../life/headlights';
import { optionalProgram, type AheadLink } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { roadPlace } from '../roads';
import { headlightShadeFragment, headlightShadeVertex, shadedFragment } from '../shaders/drawings/headlight-shadows'; // prettier-ignore
import { fullscreenVertex } from '../shaders/fullscreen';
import type { TileId } from '../tiles';
import { coverUniforms } from './cover';
import { drawingUniforms, OFF_GROUND, type Drawing, type DrawingFrame } from './frame';
import { headlightsNow, MOST, type Lamps } from './headlights';
import { fieldNow } from './light-field';

/** From how large a character is, m, they go, to where they would be specks. */
const FAR = [1.5, 1.9] as const;
/** How far off the screen something may stand whose shadow comes onto it, m. */
const OUT = lightOn({ reach: HEADLIGHTS.reach * LONGEST })[0];
/** Numbers a vehicle: `a_lamp`, `a_light` and four for each caster. */
export const STRIDE = 8 + 4 * SHADE.casters;
const list = new Float32Array(MOST * STRIDE);

/** How dark they are now, 0-1. */
export function headlightShade({ view, daylight, focused }: DrawingFrame): number {
  if (focused) return 0;
  return (1 - ramp(characterMeters(view.camera), FAR)) * (1 - ramp(daylight, SHADE.day));
}

/** Packs what the vehicles light, and who stands in it, into `out`; returns how many of them there are. */
export function packHeadlightShadows(
  out: Float32Array,
  lamps: readonly Lamps[],
  moving: readonly Stander[],
  still: readonly Still[],
  perMeter: number,
  dark: number,
): number {
  out.fill(0);
  let count = 0;
  for (const lamp of lamps) {
    const { x, y, way, light } = lamp;
    // A driver who blinks them (`HEADLIGHTS.flash`) lights up the road ahead, but not all round.
    const bright = Math.min(light.strength, 1) * dark;
    if (bright < 0.05) continue;
    const from = count++ * STRIDE;
    out.set([x * perMeter, y * perMeter, ...way, ...lightOn(light), bright, light.cool], from);
    shadesOf(lamp, moving, still).forEach((one, i) => out.set(one, from + 8 + 4 * i));
  }
  return count;
}

/** The posts and trunks about, and what they were worked out from. */
type Stands = { of: readonly unknown[]; tile: TileId; all: Still[] };
const stands = new WeakMap<Programs, Stands>();
function standing(
  programs: Programs,
  { fixtures, layers, view, boardPosts = [] }: DrawingFrame,
): Stands {
  const of = [fixtures, ...boardPosts, ...layers.tiles.map(({ mesh }) => mesh.trees?.records)];
  const held = stands.get(programs);
  if (held?.of.length === of.length && held.of.every((one, i) => one === of[i])) return held;
  const tile = tileAt(view.camera.lng, view.camera.lat);
  const now = { of, tile, all: stillCasters(fixtures, layers.tiles, tile, boardPosts.flat()) };
  stands.set(programs, now);
  return now;
}

type Target = {
  slots: string;
  shade: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Target>();

const linkCast = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'headlight-shade', headlightShadeVertex, headlightShadeFragment);
const linkShaded = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'headlight-shaded', fullscreenVertex, shadedFragment);
export const HEADLIGHT_SHADOWS_AHEAD: readonly AheadLink[] = [linkCast, linkShaded];

export const drawHeadlightShadows: Drawing = (gl, programs, targets, frame) => {
  const now = headlightsNow();
  const dark = now ? headlightShade(frame) : 0;
  if (!now || dark <= 0) return;
  const { grid, view, placement, metersPerPx, slots } = frame;
  const { tile, all } = standing(programs, frame);
  const [wide, tall, left, top] = roadPlace(placement.tileMatrix(tile), targets, view, grid);
  const [east, south] = [view.width * metersPerPx, view.height * metersPerPx];
  const still: Still[] = [];
  for (const { x, y, half } of all) {
    const at = { x: (x * wide + left) * metersPerPx, y: (y * tall + top) * metersPerPx, half };
    // Farther out nobody sees what it shades.
    if (Math.max(-at.x, -at.y, at.x - east, at.y - south) < OUT) still.push(at);
  }
  const count = packHeadlightShadows(list, now.lamps, now.standing, still, 1 / metersPerPx, dark);
  if (!count) return;
  const [cast, shaded] = [linkCast(gl, programs), linkShaded(gl, programs)];
  if (!cast || !shaded) return;
  const target = readyTarget(gl, cast, slots);
  const uniforms = { ...drawingUniforms(targets, frame), u_beams: now.beams };

  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.bindVertexArray(target.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
  gl.useProgram(cast.program);
  setChangedUniforms(
    cast,
    { ...uniforms, ...coverUniforms(targets, frame), u_slots: slots },
    programs.fullUniforms,
  );
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);

  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  gl.useProgram(shaded.program);
  const field = fieldNow(programs);
  setChangedUniforms(
    shaded,
    { ...uniforms, u_shade: target.shade, u_was: now.was, u_ground: frame.groundPicks, u_field: field ?? target.shade, u_lamps: field ? 1 : 0 }, // prettier-ignore
    programs.fullUniforms,
  );
  gl.bindVertexArray(programs.emptyVao);
  // The crowns are over them, and what stands in the street stays as it is.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, OFF_GROUND);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
};

function readyTarget(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Target {
  let target = held.get(info);
  if (!target) {
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    for (let i = 0; i < STRIDE / 4; i++) {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, 4, gl.FLOAT, false, STRIDE * 4, i * 16);
    }
    held.set(info, (target = { slots: '', shade: {}, framebuffer: gl.createFramebuffer(), vao, buffer })); // prettier-ignore
  }
  if (target.slots !== slots.join()) {
    if (target.slots) gl.deleteTexture(target.shade);
    target.slots = slots.join();
    target.shade = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.shade, 0);
  }
  return target;
}
