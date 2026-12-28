/**
 * The shadows of whoever moves and whatever stands in the lights of the night: streetlights, lanterns, open
 * shops and windows, vendors' bulbs, LED screens, headlights, sirens, a train's lamps, fires, flashlights, candles, a near strike
 * of lightning, and a full moon. Each goes away from its light and is as long as the heights of both have
 * it, so it turns and stretches as somebody walks past (life/lamp-shadows.ts). They are cast by whoever casts
 * one by day (shade.ts) and by posts, lamps and trunks (standing.ts), and put on the ground's characters
 * before those are drawn over them. What is kept off of the light of headlights is dark in that, too
 * (headlights.ts), which is drawn after it.
 *
 * Most of them never move: what stands, in a light that stands. Those are kept in a target of their own
 * until the ground or those lights are others, and only what moves is drawn in every frame, and what the
 * moon makes.
 */
import { createTexture, setChangedUniforms, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { AROUND } from '../life/light-sources';
import { Form, LAMP_SHADE, shadesOf, type TellShade } from '../life/lamp-shadows';
import { optionalProgram, type AheadLink } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { lampKeptFragment, lampShadedFragment, lampShadeFragment, lampShadeVertex } from '../shaders/drawings/lamp-shadows'; // prettier-ignore
import { fullscreenVertex } from '../shaders/fullscreen';
import { coverUniforms } from './cover';
import { drawingUniforms, OFF_GROUND, type Drawing, type DrawingFrame } from './frame';
import { lampLight, lightField, lightsFound, linkField, MOON_AT, moonLight } from './light-field';
import { casters, DIMS, nightly, STRIDE as CASTER } from './shade';
import { standingNow, type Stands } from './standing';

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
const colored = { of: new Int8Array(MOON_AT + 1), asked: new Uint8Array(MOON_AT + 1), order: new Int16Array(MOON_AT + 1), given: 0 }; // prettier-ignore
/** The first `given` of `order` have theirs already. */
function giveColors(lights: ReturnType<typeof lightsFound>['lights'], count: number, given = 0) {
  const { of, asked, order } = colored;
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
  colored.given = given;
}

/** What those that move have to know of those that don't: the light round each of what stands, the colors of its lights, and how many they are. */
type Kept = { sums: Float64Array; of: Int8Array; order: Int16Array; given: number; many: number };
const nothingKept = (): Kept => ({
  sums: new Float64Array(0),
  of: new Int8Array(MOON_AT + 1),
  order: new Int16Array(MOON_AT + 1),
  given: 0,
  many: 0,
});

/**
 * Packs the shadows of all `casters` and of what stands in the lights that are found into `out`; returns how
 * many. `still` are only those of what stands in a lamp that stands, of which it tells `kept`, and `moving`
 * all others. The moon's are among these: its light isn't in the field, so they can't be made fainter by that.
 */
export function packLampShadows(
  out: Float32Array,
  frame: DrawingFrame,
  part: 'all' | 'still' | 'moving' = 'all',
  kept: Kept = nothingKept(),
  stands: Stands = standingNow(frame),
): number {
  const [rests, moves] = [part === 'still', part === 'moving'];
  const { box, offset, metersPerPx, view } = frame;
  const strength = lampLight(frame);
  const moon = moonLight(frame) > 0;
  const { lights, count: found, still: standing, same } = lightsFound();
  const lamps = strength > 0 ? (rests ? same : found) : 0;
  if (!moves) {
    kept.given = 0;
    // Without a light that stands there is only what is always there.
    if (kept.sums.length < stands.count) kept.sums = new Float64Array(stands.count);
    kept.sums.fill(AROUND);
  }
  if (!lamps && (rests || !moon)) return 0;
  const { list: all, count } = casters.now();
  const [right, bottom] = [view.width * metersPerPx + OFF, view.height * metersPerPx + OFF];
  let from: Float32Array = all,
    at = 0;
  filled.fill(0);
  colored.asked.fill(Asks.nobody);
  if (moves) {
    colored.of.set(kept.of);
    colored.order.set(kept.order);
  }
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
  const cast = (moonlit: boolean, still = -1) => {
    const [x, y] = [
      (from[at]! * box[0] - offset[0]!) * metersPerPx,
      (from[at + 1]! * box[1] - offset[1]!) * metersPerPx,
    ];
    if (x < -OFF || y < -OFF || x > right || y > bottom) return;
    if (still >= 0) [holdsX, holdsY, holds] = [x, y, from[at + 7]!];
    // How far they go to any side at most.
    const wide = Math.max(Math.abs(from[at + 2]! * box[0]) + Math.abs(from[at + 4]! * box[0]), Math.abs(from[at + 3]! * box[1]) + Math.abs(from[at + 5]! * box[1])) * metersPerPx; // prettier-ignore
    const low = from[at + 6]!;
    if (still < 0) {
      if (lamps) shadesOf(x, y, low, lights, lamps, tell, wide);
    } else if (moves) {
      if (lamps > same) shadesOf(x, y, low, lights, lamps, tellPost, wide, same, kept.sums[still]); // prettier-ignore
    } else {
      kept.sums[still] = lamps ? shadesOf(x, y, low, lights, lamps, tellPost, wide) : AROUND;
    }
    // The moon's lies over all of them.
    if (moonlit) put(LAMP_SHADE.each, MOON_AT);
  };
  // What is a building has one of its own (light-field.ts).
  if (!rests) for (let i = 0; i < count; i++) if (all[(at = i * CASTER) + 8] !== DIMS) cast(moon);
  from = stands.list;
  // What the moon makes of the trees is on the ground already (clouds.ts).
  for (let i = 0; i < stands.count; i++) {
    at = i * CASTER;
    board = i < stands.boards;
    cast(moon && !rests && i < stands.posts, i);
  }
  if (moves) for (let i = 0; i < kept.given; i++) colored.asked[kept.order[i]!] = Asks.nobody;
  giveColors(lights, lamps, moves ? kept.given : 0);
  if (!moves) {
    kept.of.set(colored.of);
    kept.order.set(colored.order);
    kept.given = colored.given;
  }
  let shades = 0;
  filled.forEach((many, rank) => {
    const more = Math.min(many, MOST - shades);
    out.set(ranks[rank]!.subarray(0, more * STRIDE), shades * STRIDE);
    shades += more;
  });
  for (let i = 0; i < shades; i++) out[i * STRIDE + 10] = colored.of[out[i * STRIDE + 9]!]!;
  return shades;
}

/** Three pictures of a texel a character (`lampShadeFragment`). */
type Sheet = {
  shade: WebGLTexture;
  kept: WebGLTexture;
  lost: WebGLTexture;
  framebuffer: WebGLFramebuffer;
};
type Target = {
  slots: string;
  /** The shadows of the frame, and those among them that don't move, as they lie in the light that doesn't. */
  all: Sheet;
  still: Sheet;
  /** What `still` is of: that light and how much of the lamps' shadows there is, and what stands. */
  made: string;
  stands: Float32Array;
  of: Kept;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Target>();

const linkCast = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'lamp-shade', lampShadeVertex, lampShadeFragment);
const linkKept = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'lamp-kept', fullscreenVertex, lampKeptFragment);
const linkShaded = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'lamp-shaded', fullscreenVertex, lampShadedFragment);
export const LAMP_SHADOWS_AHEAD: readonly AheadLink[] = [linkField, linkCast, linkKept, linkShaded];
const NOTHING = [0, 0, 0, 0] as const;

/** Whether what stands is where it was, and as it was; remembers it. */
function sameStands(target: Target, { list: now, count }: Stands): boolean {
  const size = count * CASTER;
  let same = target.stands.length === size;
  if (!same) target.stands = new Float32Array(size);
  const { stands } = target;
  for (let i = 0; i < size; i++) {
    if (stands[i] === now[i]) continue;
    same = false;
    stands[i] = now[i]!;
  }
  return same;
}

/** Puts them on the ground's copy, which is bound, once all who cast one are laid out (`layMoving`). */
export const drawLampShadows: Drawing = (gl, programs, targets, frame) => {
  if (programs.lite || !shadedByNight(frame)) return;
  const [cast, copy, shaded] = [linkCast(gl, programs), linkKept(gl, programs), linkShaded(gl, programs)]; // prettier-ignore
  const light = lightField(gl, programs, targets, frame);
  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  if (!light || !cast || !copy || !shaded) return;
  const { slots } = frame;
  const target = readyTarget(gl, cast, slots);
  const uniforms = {
    ...drawingUniforms(targets, frame),
    ...coverUniforms(targets, frame),
    u_lights: light.lights,
  };
  const throwAll = (count: number, field: WebGLTexture) => {
    gl.bindVertexArray(target.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
    gl.useProgram(cast.program);
    setChangedUniforms(cast, { ...uniforms, u_field: field, u_slots: slots, u_lampLight: lampLight(frame) }, programs.fullUniforms); // prettier-ignore
    gl.enable(gl.BLEND);
    gl.blendEquation(gl.MAX);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);
  };

  const stands = standingNow(frame);
  // Finer than that nothing in the target is.
  const made = [light.made, Math.round(lampLight(frame) * 255)].join();
  if (!sameStands(target, stands) || target.made !== made) {
    target.made = made;
    const many = packLampShadows(list, frame, 'still', target.of, stands);
    target.of.many = many;
    if (many) {
      wipe(gl, target.still, slots);
      throwAll(many, light.still);
    }
  }
  const [still, moving] = [target.of.many, packLampShadows(list, frame, 'moving', target.of, stands)]; // prettier-ignore
  if (!still && !moving) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
    return;
  }
  // As long as nothing moves they are the ones that are kept.
  const sheet = moving || light.moves ? target.all : target.still;
  if (sheet === target.all) {
    wipe(gl, sheet, slots);
    if (still) {
      gl.useProgram(copy.program);
      const { shade, kept, lost } = target.still;
      setChangedUniforms(copy, { u_shade: shade, u_kept: kept, u_lost: lost, u_field: light.field, u_stillField: light.still }, programs.fullUniforms); // prettier-ignore
      gl.bindVertexArray(programs.emptyVao);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
    }
    if (moving) throwAll(moving, light.field);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
  gl.useProgram(shaded.program);
  setChangedUniforms(shaded, { ...uniforms, u_field: light.field, u_shade: sheet.shade, u_kept: sheet.kept, u_ground: frame.groundPicks, u_moonlit: moonLight(frame) }, programs.fullUniforms); // prettier-ignore
  gl.bindVertexArray(programs.emptyVao);
  // The crowns are over them, and what stands in the street stays as it is.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilFunc(gl.EQUAL, 0, OFF_GROUND);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  gl.disable(gl.STENCIL_TEST);
  nightly.cast = sheet.shade;
  nightly.kept = sheet.kept;
  nightly.lost = sheet.lost;
};

/** Binds it, with nothing in it. */
function wipe(gl: GL, sheet: Sheet, slots: readonly [number, number]) {
  gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.framebuffer);
  gl.viewport(0, 0, ...slots);
  for (let i = 0; i < 3; i++) gl.clearBufferfv(gl.COLOR, i, NOTHING);
}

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
    const sheet = (): Sheet => ({ shade: {}, kept: {}, lost: {}, framebuffer: gl.createFramebuffer() }); // prettier-ignore
    held.set(info, (target = { slots: '', all: sheet(), still: sheet(), made: '', stands: new Float32Array(0), of: nothingKept(), vao, buffer })); // prettier-ignore
  }
  if (target.slots !== slots.join()) {
    const at = [gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1, gl.COLOR_ATTACHMENT2];
    for (const sheet of [target.all, target.still]) {
      if (target.slots)
        for (const old of [sheet.shade, sheet.kept, sheet.lost]) gl.deleteTexture(old);
      const three = (['shade', 'kept', 'lost'] as const).map(
        (name) => (sheet[name] = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots)),
      );
      gl.bindFramebuffer(gl.FRAMEBUFFER, sheet.framebuffer);
      three.forEach((one, i) => gl.framebufferTexture2D(gl.FRAMEBUFFER, at[i]!, gl.TEXTURE_2D, one, 0)); // prettier-ignore
      gl.drawBuffers(at);
    }
    target.slots = slots.join();
    target.made = '';
  }
  return target;
}
