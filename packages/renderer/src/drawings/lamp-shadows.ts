/**
 * The shadows of whoever moves in the lights of the night: streetlights, open shops, vendors' bulbs,
 * LED screens, sirens, a train's lamps, fires, and a full moon. Each goes away from its light, so it
 * turns and stretches as somebody walks past (life/lamp-shadows.ts). They are cast by whoever casts
 * one by day (shade.ts), and put on the ground's characters before those are drawn over them.
 * Headlights have a drawing of their own (headlight-shadows.ts).
 */
import { characterMeters, ramp } from '../characters';
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { LAMP_SHADE, RULE, shadesOf, type TellShade } from '../life/lamp-shadows';
import { optionalProgram, type AheadLink } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { lampShadedFragment, lampShadeFragment, lampShadeVertex, Ray } from '../shaders/drawings/lamp-shadows'; // prettier-ignore
import { fullscreenVertex } from '../shaders/fullscreen';
import { shadowFall } from '../sunlight';
import { moonShade } from './clouds';
import { coverUniforms } from './cover';
import { drawingUniforms, OFF_GROUND, type Drawing, type DrawingFrame } from './frame';
import { lightField, lightsFound, linkField } from './light-field';
import { casters, DIMS, nightly, STRIDE as CASTER } from './shade';

/** From how large a character is, m, they go, to where they would be specks. */
const FAR = [1.5, 2] as const;
/** From how much daylight of the lamps on they fade, and where they are gone. */
const DAY = [0.25, 0.75] as const;
/** At most so many shadows a frame. */
export const MOST = 600;
/** And somebody whose shadow still comes onto it. */
const OFF = LAMP_SHADE.longest + 3;
/** Numbers a shadow: `a_at`, `a_reach`, `a_high`, `a_fall` and `a_light`. */
const PARTS = [2, 4, 3, 4, 4] as const;
export const STRIDE = 17;
const list = new Float32Array(MOST * STRIDE);
/** Everybody's first shadow, then their second and so on: if there is no room for all, the faintest are left out. */
const ranks = Array.from({ length: LAMP_SHADE.each + 1 }, () => new Float32Array(MOST * STRIDE)); // prettier-ignore
const filled = ranks.map(() => 0);

/** How much of the lamps' light there is to have a shadow in, 0-1. */
export function lampLight({ view, weather, daylight, focused, beams }: DrawingFrame): number {
  if (focused || beams === false) return 0;
  const lit = 1 - ramp(weather.lampDay ?? daylight, DAY);
  return lit && lit * (1 - ramp(characterMeters(view.camera), FAR));
}
/** And how much of the moon's: from no farther than that of the lamps, which outshine it. */
const moonLight = (frame: DrawingFrame): number =>
  frame.beams === false ? 0 : moonShade(frame) * (1 - ramp(characterMeters(frame.view.camera), FAR)); // prettier-ignore
/** Whether whoever moves has a shadow by night now, of a lamp or of the moon. */
export const shadedByNight = (frame: DrawingFrame): boolean =>
  lampLight(frame) > 0 || moonLight(frame) > 0;

/** Packs the shadows of all `casters` in the lights that are found into `out`; returns how many. */
export function packLampShadows(out: Float32Array, frame: DrawingFrame): number {
  const { box, offset, metersPerPx, moonCast, view } = frame;
  const strength = lampLight(frame);
  const shine = moonLight(frame);
  const [moonX, moonY, long] = shadowFall(moonCast);
  const moon = shine > 0 && long ? { east: moonX * long, south: moonY * long, dark: LAMP_SHADE.moon * shine } : undefined; // prettier-ignore
  const { lights, count: found } = lightsFound();
  if (!found && !moon) return 0;
  const { list: all, count } = casters.now();
  const [across, down] = [box[0] * metersPerPx, box[1] * metersPerPx];
  const [right, bottom] = [view.width * metersPerPx + OFF, view.height * metersPerPx + OFF];
  let at = 0;
  filled.fill(0);
  const tell: TellShade = (east, south, there, of, ray, rank) => {
    const [own, many] = [ranks[rank]!, filled[rank]!];
    if (many === MOST) return;
    filled[rank] = many + 1;
    const to = many * STRIDE;
    const round = !of || (!of.wayX && !of.wayY);
    for (let i = 0; i < CASTER; i++) own[to + i] = all[at + i]!;
    own[to + 9] = east / across;
    own[to + 10] = south / down;
    own[to + 11] = of ? there * strength : there;
    // As bright as it would be right at the lamp, for each place to work out what comes there.
    own[to + 12] = of ? ray.light / Math.max(1 - ray.far / of.reach, 0.05) ** (round ? RULE.falls.round : RULE.falls.beam) : 0; // prettier-ignore
    own[to + 13] = of ? (ray.fromX / metersPerPx + offset[0]!) / box[0] : 0;
    own[to + 14] = of ? (ray.fromY / metersPerPx + offset[1]!) / box[1] : 0;
    own[to + 15] = of ? of.reach : 0;
    own[to + 16] = of
      ? (of.inside ? 0 : Ray.outside) | (of.wash ? Ray.wash : 0) | (round ? 0 : Ray.beam)
      : 0;
  };
  for (let i = 0; i < count; i++) {
    at = i * CASTER;
    // What is up over the lights has none of them, nor has a building.
    if (all[at + 8] === DIMS || all[at + 6]! > LAMP_SHADE.aloft) continue;
    const x = (all[at]! * box[0] - offset[0]!) * metersPerPx;
    const y = (all[at + 1]! * box[1] - offset[1]!) * metersPerPx;
    if (x < -OFF || y < -OFF || x > right || y > bottom) continue;
    shadesOf(x, y, all[at + 7]!, lights, strength > 0 ? found : 0, moon, tell);
  }
  let shades = 0;
  filled.forEach((many, rank) => {
    const more = Math.min(many, MOST - shades);
    out.set(ranks[rank]!.subarray(0, more * STRIDE), shades * STRIDE);
    shades += more;
  });
  return shades;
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
  optionalProgram(gl, programs, 'lamp-shade', lampShadeVertex, lampShadeFragment);
const linkShaded = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'lamp-shaded', fullscreenVertex, lampShadedFragment);
export const LAMP_SHADOWS_AHEAD: readonly AheadLink[] = [linkField, linkCast, linkShaded];

/** Puts them on the ground's copy, which is bound, once all who cast one are laid out (`layMoving`). */
export const drawLampShadows: Drawing = (gl, programs, targets, frame) => {
  if (programs.lite || !casters.now().count || !shadedByNight(frame)) return;
  const [cast, shaded] = [linkCast(gl, programs), linkShaded(gl, programs)];
  const field = lightField(gl, programs, targets, frame);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  const count = field && cast && shaded ? packLampShadows(list, frame) : 0;
  if (!count || !cast || !shaded) return;
  const { slots } = frame;
  const target = readyTarget(gl, cast, slots);
  const uniforms = { ...drawingUniforms(targets, frame), ...coverUniforms(targets, frame) };

  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  gl.bindVertexArray(target.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
  gl.useProgram(cast.program);
  setChangedUniforms(cast, { ...uniforms, u_slots: slots, u_field: field }, programs.fullUniforms);
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);

  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  gl.useProgram(shaded.program);
  setChangedUniforms(shaded, { ...uniforms, u_shade: target.shade, u_ground: frame.groundPicks }, programs.fullUniforms); // prettier-ignore
  gl.bindVertexArray(programs.emptyVao);
  // The crowns are over them, and what stands in the street stays as it is.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, OFF_GROUND);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
  nightly.cast = target.shade;
};

function readyTarget(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Target {
  let target = held.get(info);
  if (!target) {
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let at = 0;
    PARTS.forEach((size, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, size, gl.FLOAT, false, STRIDE * 4, at * 4);
      at += size;
    });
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
