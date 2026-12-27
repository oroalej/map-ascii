/**
 * The shadows of whoever moves and whatever stands in the lights of the night: streetlights, lanterns, open
 * shops and windows, vendors' bulbs, LED screens, headlights, sirens, a train's lamps, fires, flashlights, candles, a near strike
 * of lightning, and a full moon. Each goes away from its light and is as long as the heights of both have
 * it, so it turns and stretches as somebody walks past (life/lamp-shadows.ts). They are cast by whoever casts
 * one by day (shade.ts) and by posts, lamps and trunks (standing.ts), and put on the ground's characters
 * before those are drawn over them. What is kept off of the light of headlights is dark in that, too
 * (headlights.ts), which is drawn after it.
 */
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { Form, LAMP_SHADE, shadesOf, type TellShade } from '../life/lamp-shadows';
import { optionalProgram, type AheadLink } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { lampShadedFragment, lampShadeFragment, lampShadeVertex } from '../shaders/drawings/lamp-shadows'; // prettier-ignore
import { fullscreenVertex } from '../shaders/fullscreen';
import { coverUniforms } from './cover';
import { drawingUniforms, OFF_GROUND, type Drawing, type DrawingFrame } from './frame';
import { lampLight, lightField, lightsFound, linkField, MOON_AT, moonLight } from './light-field';
import { casters, DIMS, nightly, STRIDE as CASTER } from './shade';
import { standingNow } from './standing';

/** At most so many shadows a frame. */
export const MOST = 1600;
/** So far off the screen, m, somebody may stand whose shadow still comes onto it. */
const OFF = 30;
/**
 * A post that is so much of a lamp's height, no farther from it than this, m, holds it up. A billboard's own
 * floodlights are no higher over it; and it, or a screen, is no farther behind where its light begins.
 */
const HOLDS = { of: 0.9, within: 1.2, over: 1, behind: 1.5 } as const;
/** Numbers a shadow: `a_at`, `a_reach`, `a_high` and `a_light`. */
const PARTS = [2, 4, 3, 2] as const;
export const STRIDE = 11;
const list = new Float32Array(MOST * STRIDE);
/** Everybody's first shadow, then their second and so on: if there is no room for all, the faintest are left out. */
const ranks = Array.from({ length: LAMP_SHADE.each + 1 }, () => new Float32Array(MOST * STRIDE)); // prettier-ignore
const filled = ranks.map(() => 0);

/** Whether whoever moves has a shadow by night now, of a lamp or of the moon. */
export const shadedByNight = (frame: DrawingFrame): boolean =>
  lampLight(frame) > 0 || moonLight(frame) > 0;

/**
 * The three colors of the target: shadows of one color join up, and those of two lie over each other. So
 * the lights that shine on one place have to differ, as far as three go: each takes the color whose
 * nearest light is farthest off. First those that stand, for what stands: whoever comes by changes none of these.
 */
const Asks = { nobody: 0, passing: 1, standing: 2 } as const;
const colored = { of: new Int8Array(MOON_AT + 1), asked: new Uint8Array(MOON_AT + 1), order: new Int16Array(MOON_AT + 1) }; // prettier-ignore
function giveColors(lights: ReturnType<typeof lightsFound>['lights'], count: number) {
  const { of, asked, order } = colored;
  let given = 0;
  for (const turn of [Asks.standing, Asks.passing])
    for (let which = 0; which < count; which++) {
      if (asked[which] !== turn) continue;
      const { x, y } = lights[which]!;
      let [red, green, blue] = [Infinity, Infinity, Infinity];
      for (let i = 0; i < given; i++) {
        const [one, color] = [lights[order[i]!]!, of[order[i]!]!];
        const off = (one.x - x) ** 2 + (one.y - y) ** 2;
        if (color === 0) red = Math.min(red, off);
        else if (color === 1) green = Math.min(green, off);
        else blue = Math.min(blue, off);
      }
      of[which] = red >= green && red >= blue ? 0 : green >= blue ? 1 : 2;
      order[given++] = which;
    }
}

/** Packs the shadows of all `casters` in the lights that are found into `out`; returns how many. */
export function packLampShadows(out: Float32Array, frame: DrawingFrame): number {
  const { box, offset, metersPerPx, view } = frame;
  const strength = lampLight(frame);
  const moon = moonLight(frame) > 0;
  const { lights, count: found, still: standing } = lightsFound();
  const lamps = strength > 0 ? found : 0;
  if (!lamps && !moon) return 0;
  const { list: all, count } = casters.now();
  const [right, bottom] = [view.width * metersPerPx + OFF, view.height * metersPerPx + OFF];
  let from: Float32Array = all,
    at = 0;
  filled.fill(0);
  colored.asked.fill(Asks.nobody);
  colored.of[MOON_AT] = 2;
  const put = (rank: number, which: number) => {
    const [own, many] = [ranks[rank]!, filled[rank]!];
    if (many === MOST) return;
    filled[rank] = many + 1;
    const to = many * STRIDE;
    for (let i = 0; i < CASTER; i++) own[to + i] = from[at + i]!;
    own[to + 9] = which;
  };
  const tell: TellShade = (which, rank) => {
    colored.asked[which] ||= Asks.passing;
    put(rank, which);
  };
  // What is as high as a lamp that stands there and right under it holds it up, with its light all round.
  let [holdsX, holdsY, holds] = [0, 0, 0],
    board = false;
  const tellPost: TellShade = (which, rank) => {
    // A billboard and a screen shine themselves, away from what they are made of.
    // Floodlights know which of their light the board under them keeps off, but not the next one below.
    if (board) {
      const { x, y, wayX, wayY, half, form, high, before } = lights[which]!;
      const own = form === Form.panel || (form === Form.flood && high > holds && high - holds < HOLDS.over); // prettier-ignore
      const [dx, dy] = [holdsX - x, holdsY - y];
      const behind = -dx * wayX - dy * wayY;
      if (own && Math.abs(dx * wayY - dy * wayX) <= half && Math.abs(behind) <= before + HOLDS.behind) return; // prettier-ignore
    }
    if (which < standing) {
      const { x, y, high, inside } = lights[which]!;
      if (!inside && holds >= HOLDS.of * high && Math.hypot(x - holdsX, y - holdsY) <= HOLDS.within)
        return;
      colored.asked[which] = Asks.standing;
    }
    tell(which, rank);
  };
  const cast = (moonlit: boolean, still = false) => {
    const [x, y] = [
      (from[at]! * box[0] - offset[0]!) * metersPerPx,
      (from[at + 1]! * box[1] - offset[1]!) * metersPerPx,
    ];
    if (x < -OFF || y < -OFF || x > right || y > bottom) return;
    if (still) [holdsX, holdsY, holds] = [x, y, from[at + 7]!];
    // How far they go to any side at most.
    const wide = Math.max(Math.abs(from[at + 2]! * box[0]) + Math.abs(from[at + 4]! * box[0]), Math.abs(from[at + 3]! * box[1]) + Math.abs(from[at + 5]! * box[1])) * metersPerPx; // prettier-ignore
    if (lamps) shadesOf(x, y, from[at + 6]!, lights, lamps, still ? tellPost : tell, wide);
    // The moon's lies over all of them.
    if (moonlit) put(LAMP_SHADE.each, MOON_AT);
  };
  // What is a building has one of its own (light-field.ts).
  for (let i = 0; i < count; i++) if (all[(at = i * CASTER) + 8] !== DIMS) cast(moon);
  const stands = standingNow(frame);
  from = stands.list;
  // What the moon makes of the trees is on the ground already (clouds.ts).
  for (let i = 0; i < stands.count; i++) {
    at = i * CASTER;
    board = i < stands.boards;
    cast(moon && i < stands.posts, true);
  }
  giveColors(lights, lamps);
  let shades = 0;
  filled.forEach((many, rank) => {
    const more = Math.min(many, MOST - shades);
    out.set(ranks[rank]!.subarray(0, more * STRIDE), shades * STRIDE);
    shades += more;
  });
  for (let i = 0; i < shades; i++) out[i * STRIDE + 10] = colored.of[out[i * STRIDE + 9]!]!;
  return shades;
}

type Target = {
  slots: string;
  shade: WebGLTexture;
  kept: WebGLTexture;
  lost: WebGLTexture;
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
const NOTHING = [0, 0, 0, 0] as const;

/** Puts them on the ground's copy, which is bound, once all who cast one are laid out (`layMoving`). */
export const drawLampShadows: Drawing = (gl, programs, targets, frame) => {
  if (programs.lite || !shadedByNight(frame)) return;
  const [cast, shaded] = [linkCast(gl, programs), linkShaded(gl, programs)];
  const light = lightField(gl, programs, targets, frame);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  const count = light && cast && shaded ? packLampShadows(list, frame) : 0;
  if (!count || !light || !cast || !shaded) return;
  const { slots } = frame;
  const target = readyTarget(gl, cast, slots);
  const uniforms = {
    ...drawingUniforms(targets, frame),
    ...coverUniforms(targets, frame),
    u_field: light.field,
    u_lights: light.lights,
  };

  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
  gl.viewport(0, 0, ...slots);
  gl.clearBufferfv(gl.COLOR, 0, NOTHING);
  gl.clearBufferfv(gl.COLOR, 1, NOTHING);
  gl.clearBufferfv(gl.COLOR, 2, NOTHING);
  gl.bindVertexArray(target.vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
  gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
  gl.useProgram(cast.program);
  setChangedUniforms(cast, { ...uniforms, u_slots: slots, u_lampLight: lampLight(frame) }, programs.fullUniforms); // prettier-ignore
  gl.enable(gl.BLEND);
  gl.blendEquation(gl.MAX);
  gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
  gl.blendEquation(gl.FUNC_ADD);
  gl.disable(gl.BLEND);

  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  gl.useProgram(shaded.program);
  setChangedUniforms(shaded, { ...uniforms, u_shade: target.shade, u_kept: target.kept, u_ground: frame.groundPicks, u_moonlit: moonLight(frame) }, programs.fullUniforms); // prettier-ignore
  gl.bindVertexArray(programs.emptyVao);
  // The crowns are over them, and what stands in the street stays as it is.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, OFF_GROUND);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
  nightly.cast = target.shade;
  nightly.kept = target.kept;
  nightly.lost = target.lost;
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
    held.set(info, (target = { slots: '', shade: {}, kept: {}, lost: {}, framebuffer: gl.createFramebuffer(), vao, buffer })); // prettier-ignore
  }
  if (target.slots !== slots.join()) {
    if (target.slots)
      for (const old of [target.shade, target.kept, target.lost]) gl.deleteTexture(old);
    target.slots = slots.join();
    const all = (['shade', 'kept', 'lost'] as const).map(
      (name) => (target[name] = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots)),
    );
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    const at = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2];
    all.forEach((one, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, at[i]!, gl.TEXTURE_2D, one, 0));
    gl.drawBuffers(at);
  }
  return target;
}
