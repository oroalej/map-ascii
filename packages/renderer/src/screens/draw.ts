/**
 * Draws the LED screens and all the colored light by night, theirs, the lone lamps' and that of
 * trains, sirens and burning fields (sources.ts) and of the shop signs (signs.ts), in one way (screens/shaders.ts): in every frame, over the ground and whoever moves on it. Those who glide are lit as they are
 * printed (shaders/drawings/headlights.ts `inBeam`). Without a light in view there is no target.
 */
import { ramp } from '../characters';
import { boxOf, steady } from '../drawings/board-top';
import { coverUniforms } from '../drawings/cover';
import { knownUniforms } from '../drawings/facades';
import { belowBoards, drawingUniforms, type ColoredLights, type Drawing, type DrawingFrame } from '../drawings/frame'; // prettier-ignore
import { sharesAt } from '../drawings/glow';
import { washed } from '../drawings/headlights';
import { fieldShown } from '../drawings/light-field';
import { nightly } from '../drawings/shade';
import { tiltUniforms } from '../drawings/tilt';
import { drawUprights, linkUprights } from '../drawings/upright';
import { drawEachWall } from '../drawings/walls';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { ROW_PAIR } from '../life/config';
import { inRow, type StreetFixture } from '../life/fixtures';
import { FLOODS, Form } from '../life/lamp-shadows';
import { ENDS, floodReach, PANEL, reachOf, SOURCES } from '../life/light-sources';
import { LampState, LAMP_TINTS } from '../life/lights';
import { STREAK } from '../life/streaks';
import { optionalProgram, type AheadLink } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { Lit } from '../raster/glow';
import { fullscreenVertex } from '../shaders/fullscreen';
import { raisedOf } from '../tilt';
import { shining, type Shine } from './sources';
import { SIGN_LIGHT, signFragment, signVertex } from './signs';
import { screenList, showPictures } from './stand';
import { castFragment, castVertex, faceFragment, faceVertex, washedFragment } from './shaders';

export const LIGHT = {
  /** The light goes as a character comes to cover so much ground, m; so does the screen itself. */
  far: [2.6, 4.2],
  /** At most so many lights a frame: those nearest to the middle of the view, promenades' last. */
  most: 48,
} as const;
/** Numbers a light: `a_at`, `a_size`, `a_left`, `a_right`, `a_form` and `a_more`, and 1 for a pair of lamps (light-field.ts). */
const PARTS = [4, 4, 4, 4, 3, 3] as const;
export const STRIDE = 23;
const list = new Float32Array(LIGHT.most * STRIDE);

const averageOf = (colors: readonly (readonly number[])[]) =>
  [0, 1, 2].map((k) => colors.reduce((sum, color) => sum + color[k]!, 0) / colors.length);

/** How cool the colored lights are for the shadows in others' (drawings/light-field.ts): they have colors of their own. */
const WARM = 0;
/** That of a light which shines all round. */
const NOWHERE = [0, 0] as const;
type Spot = { x: number; y: number };
/** Where a place is on the canvas, px. */
const placed =
  ({ view: { cellDev }, grid, placement }: DrawingFrame) =>
  (at: readonly [number, number]): Spot => {
    const [col, row] = placement.toCell(...at);
    return { x: col * cellDev.w - grid.shiftX, y: row * cellDev.h - grid.shiftY };
  };

type Lamp = Extract<StreetFixture, { kind: 'streetlight' }>;
/**
 * The lone lamps of a list of hardware, which is the same one until something changes, and the
 * lanterns of its promenades, by the places in the street that they stand beside.
 */
type Lamps = { lone: readonly Lamp[]; pairs: readonly (readonly Lamp[])[] };
const known = new WeakMap<readonly StreetFixture[], Lamps>();
const lampsOf = (fixtures: readonly StreetFixture[]) => {
  let own = known.get(fixtures);
  if (!own) {
    const lone: Lamp[] = [],
      pairs = new Map<string, Lamp[]>();
    for (const one of fixtures) {
      if (one.kind !== 'streetlight') continue;
      if (one.style === 'bulb') lone.push(one);
      if (!inRow(one)) continue;
      const beside = one.roadCenter.join();
      const pair = pairs.get(beside);
      if (pair) pair.push(one);
      else pairs.set(beside, [one]);
    }
    own = { lone, pairs: [...pairs.values()] };
    known.set(fixtures, own);
  }
  return own;
};

type Showing = Pick<DrawingFrame, 'metersPerPx' | 'box' | 'weather' | 'daylight' | 'focused' | 'beams'>; // prettier-ignore
/** How much of the light shows, 0-1: by the hour, and by from how `far` it is looked at. */
const shown = (
  { metersPerPx, box, weather, daylight, focused, beams }: Showing,
  far: readonly [number, number],
) =>
  // prettier-ignore
  focused || beams === false
    ? 0
    : (1 - ramp(metersPerPx * box[0], far)) *
      (1 - ramp(weather.lampDay ?? daylight, [0.25, 0.75]));

/** Packs the frame's lights into `out`; returns how many. */
export function packLights(out: Float32Array, frame: DrawingFrame): number {
  const { view, metersPerPx, fixtures, screens = [] } = frame;
  const shows = shown(frame, LIGHT.far);
  if (shows <= 0) return 0;
  const place = placed(frame);
  let lights: { off: number; parts: readonly number[] }[] = [];
  const shine = ({
    at,
    way = NOWHERE,
    ahead = 0,
    half = 0,
    source,
    share = 1,
    colors: [left, right],
    widens = 0,
    near = 0,
    windows = 0,
    both,
    pair,
    floods,
  }: Shine) => {
    // prettier-ignore
    const { high, size } = source;
    const candela = source.candela * share * shows;
    // A line of flames is as strong as all of it together, from where it is a point.
    const reach = floods
      ? floodReach({ high, candela }, FLOODS.beam, floods.heads & 7, ENDS)
      : reachOf({ high, candela: both ? 2 * half * candela : candela }, ENDS);
    if (!reach) return;
    const spot = place(at);
    const [x, y] = [spot.x + (way[0] * ahead) / metersPerPx, spot.y + (way[1] * ahead) / metersPerPx]; // prettier-ignore
    const far = (reach + half) / metersPerPx;
    if (x < -far || y < -far || x > view.width + far || y > view.height + far) return;
    const form = floods
      ? Form.flood
      : both
        ? Form.line
        : widens
          ? Form.beam
          : way === NOWHERE
            ? Form.round
            : Form.panel;
    lights.push({
      // From where its light ends: one that reaches far counts also while it is out of the view.
      off: Math.hypot(x - view.width / 2, y - view.height / 2) - far,
      parts: [x, y, ...way, reach, half, high, candela, ...left, floods?.heads ?? 0, ...right, floods?.before ?? 0, floods?.widens ?? widens, windows, form, size, floods?.near ?? near, WARM, pair ? 1 : 0], // prettier-ignore
    });
  };
  for (const { at, way, width, tall, high, columns } of screens) {
    if (!columns) continue;
    const middle = columns.length / 2;
    const colors = [averageOf(columns.slice(0, middle)), averageOf(columns.slice(middle))] as const;
    const candela = PANEL * width * tall;
    shine({ at, way, half: width / 2, source: { high, candela, size: tall }, colors });
  }
  shining(frame, shine);
  /** How much of a lamp's light is on the ground, and which one it is; one that comes on may blink. */
  const burns = ({ out: off, state, tip, rising }: Lamp) =>
    (off && !rising) || state === LampState.dead || frame.unpowered?.(tip)
      ? undefined
      : (rising ?? { pool: 1, tint: 0 });
  const { lone, pairs } = lampsOf(fixtures);
  for (const lamp of lone) {
    const { pool, tint } = burns(lamp) ?? { pool: 0, tint: 0 };
    if (!pool) continue;
    const color = LAMP_TINTS[(tint || lamp.seed >> 3) - 1] ?? STREAK.colors.lamp;
    shine({ at: lamp.tip, source: SOURCES.lone, share: pool, colors: [color, color] });
  }
  const nearest = () => lights.sort((a, b) => a.off - b.off).slice(0, LIGHT.most);
  // A long row must not put out what else shines there, so it gets what is left.
  const others = nearest();
  lights = [];
  const together = metersPerPx * frame.box[0] > ROW_PAIR.from;
  for (const pair of pairs) {
    let [sum, at, color]: [number, Lamp['tip'], readonly number[]] = [0, pair[0]!.roadCenter, STREAK.colors.lamp]; // prettier-ignore
    for (const lamp of pair) {
      const { pool, tint } = burns(lamp) ?? { pool: 0, tint: 0 };
      if (!pool) continue;
      const own = LAMP_TINTS[tint - 1] ?? STREAK.colors.lamp;
      if (!together) {
        shine({ at: lamp.tip, source: SOURCES.lantern, share: pool, colors: [own, own] });
        continue;
      }
      sum += pool;
      if (sum === pool) [at, color] = [lamp.tip, own];
      else at = lamp.roadCenter;
    }
    if (sum) shine({ at, source: SOURCES.lantern, share: sum, colors: [color, color], pair: true });
  }
  lights = [...others, ...nearest().slice(0, LIGHT.most - others.length)];
  lights.forEach(({ parts }, i) => out.set(parts, i * STRIDE));
  return lights.length;
}

/** How much of the shop signs' light shows: only where a map that leans shows the signs themselves. */
export const signsShow = (frame: Showing & Pick<DrawingFrame, 'shown' | 'past' | 'layers'>) =>
  frame.shown && !frame.past && frame.layers.tiles.some(({ mesh }) => mesh.walls?.shops)
    ? shown(frame, SIGN_LIGHT.far)
    : 0;

type Signs = {
  texture: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /** The tiles and the camera (`layersShown` makes a new one for each), and how else it was seen. */
  layers?: DrawingFrame['layers'];
  of?: string;
  at: number;
};
type Target = {
  slots: string;
  /** What reaches each character, and a copy of the picks to light them from. */
  wash: WebGLTexture;
  was: WebGLTexture;
  framebuffer: WebGLFramebuffer;
  /** What of it is the shop signs' (signs.ts), and of which view and when. */
  signs?: Signs | undefined;
  vao: WebGLVertexArrayObject;
  buffer: WebGLBuffer;
};
/** Goes with the program, and so with the context. */
const held = new WeakMap<ProgramInfo, Target>();

/** Those of the frame that is being drawn, if somebody has asked for them already. */
let early: number | undefined;
/** Packs the frame's lights ahead of `drawScreens`, for the shadows in them (drawings/lamp-shadows.ts). */
export const lightsNow = (frame: DrawingFrame): ColoredLights => ({
  list,
  stride: STRIDE,
  count: (early = packLights(list, frame)),
});

const linkCast = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-cast', castVertex, castFragment);
const linkWashed = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-washed', fullscreenVertex, washedFragment);
const linkSigns = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-signs', signVertex, signFragment);
const linkFaces = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'ascii-screens', faceVertex, faceFragment);
/** For `linkAhead`: what the light takes, and the screens. */
export const LIGHT_AHEAD: readonly AheadLink[] = [linkCast, linkWashed, linkSigns];
export const SCREENS_AHEAD: readonly AheadLink[] = [linkFaces, ...LIGHT_AHEAD];

/** The light, and then the screens over it. */
export const drawScreens: Drawing = (gl, programs, targets, frame) => {
  const count = programs.lite ? 0 : (early ?? packLights(list, frame));
  early = undefined;
  const shows = programs.lite ? 0 : signsShow(frame);
  const cast = count || shows ? linkCast(gl, programs) : undefined;
  const lit = cast && linkWashed(gl, programs);
  const signs = shows && lit && linkSigns(gl, programs);
  if (cast && lit && (count || signs)) {
    const uniforms = { ...drawingUniforms(targets, frame), u_slots: frame.slots };
    const target = readyTarget(gl, cast, frame.slots);
    gl.viewport(0, 0, ...frame.slots);
    // Lights add up, and what a character is made of stays that.
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.blendEquationSeparate(gl.FUNC_ADD, gl.MAX);
    if (signs) startFromSigns(gl, programs, signs, target, targets, frame, shows);
    else {
      gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
      gl.clearBufferfv(gl.COLOR, 0, DARK);
    }
    if (count) {
      gl.bindVertexArray(target.vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, target.buffer);
      gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count * STRIDE), gl.DYNAMIC_DRAW);
      gl.useProgram(cast.program);
      setChangedUniforms(cast, { ...uniforms, ...coverUniforms(targets, frame) }, programs.fullUniforms); // prettier-ignore
      gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, count);
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.disable(gl.BLEND);

    gl.bindFramebuffer(gl.FRAMEBUFFER, frame.framebuffer);
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, target.was);
    gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, ...frame.slots);
    gl.useProgram(lit.program);
    const field = fieldShown(programs);
    setChangedUniforms(
      lit,
      {
        ...uniforms,
        u_wash: target.wash,
        u_was: target.was,
        u_kept: nightly.kept ?? target.was,
        u_losing: nightly.kept ? 1 : 0,
        u_field: field ?? target.was,
        u_known: field ? 1 : 0,
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    belowBoards(gl, () => gl.drawArrays(gl.TRIANGLES, 0, 3));
    washed.by = target.wash;
  }
  drawFaces(gl, programs, targets, frame);
};

const DARK = [0, 0, 0, 0] as const;
/** Fills the target with the signs' light, for the others' to be added to it: with a copy, if that still holds. */
function startFromSigns(
  gl: GL,
  programs: Programs,
  program: ProgramInfo,
  target: Target,
  targets: CellTargets,
  frame: DrawingFrame,
  shows: number,
) {
  const { slots, theme } = frame;
  if (!target.signs) {
    const [texture, framebuffer] = [createTexture(gl, gl.RGBA8, gl.RGBA, ...slots), gl.createFramebuffer()]; // prettier-ignore
    gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0);
    target.signs = { texture, framebuffer, at: 0 };
  }
  const { signs } = target;
  gl.bindFramebuffer(gl.FRAMEBUFFER, signs.framebuffer);
  // They hang still: a view that rests keeps their light, but for a look at the hour and the power.
  const [now, of] = [performance.now() / 1000, [frame.tilt?.each, frame.cut].join()];
  const same =
    signs.layers === frame.layers && signs.of === of && now - signs.at < SIGN_LIGHT.stays;
  if (!signs.layers || (frame.fresh && !same)) {
    gl.clearBufferfv(gl.COLOR, 0, DARK);
    gl.useProgram(program.program);
    setChangedUniforms(
      program,
      {
        ...drawingUniforms(targets, frame),
        ...coverUniforms(targets, frame),
        u_slots: slots,
        u_awnings: theme.uniforms.awnings,
        ...knownUniforms(gl, programs, frame),
        u_subId: targets.subBase.idTex,
        u_light: targets.lightTex,
        u_cut: frame.cut,
        // They go out one by one with the lights of the market, as from afar (drawings/glow.ts).
        u_signs: frame.glow ? sharesAt(frame.glow.minutes, frame.glow.life)[Lit.market] : 1,
        u_shows: shows,
      },
      programs.fullUniforms,
    );
    drawEachWall(gl, programs, program, targets, frame, true);
    Object.assign(signs, { layers: frame.layers, of, at: now });
  }
  gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, target.framebuffer);
  gl.blitFramebuffer(0, 0, ...slots, 0, 0, ...slots, gl.COLOR_BUFFER_BIT, gl.NEAREST);
  gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
}

/** The pictures of those in view, on a map that leans: they stand up there, before their steel (`Screens.drawSteel`). */
const standing = screenList(true);
const drawFaces: Drawing = (gl, programs, targets, frame) => {
  const { view, metersPerPx, box, daylight, tilt, screens = [] } = frame;
  if (metersPerPx * box[0] > LIGHT.far[1]) return;
  const place = placed(frame);
  const character = steady([metersPerPx * box[0], metersPerPx * box[1]]);
  const near = screens.flatMap((screen) => {
    const [{ x, y }, reach] = [place(screen.at), screen.width / metersPerPx + 40];
    return x > -reach && y > -reach && x < view.width + reach && y < view.height + reach
      ? [{ ...screen, x, y }]
      : [];
  });
  if (!near.length) return;
  if (tilt && frame.shown && linkUprights(gl, programs)) {
    showPictures(standing, near, tilt, character);
    drawUprights(standing, false, gl, programs, targets, frame);
    return;
  }
  const face = linkFaces(gl, programs);
  if (!face) return;
  gl.useProgram(face.program);
  gl.bindVertexArray(programs.emptyVao);
  for (const { x, y, way, width, high, columns } of near) {
    const { half, deep } = boxOf(width / 2, character);
    setChangedUniforms(
      face,
      {
        ...drawingUniforms(targets, frame),
        ...tiltUniforms(targets, frame),
        u_slots: frame.slots,
        u_at: [x, y, ...way],
        u_top: [half, deep],
        u_raised: raisedOf(high),
        u_on: columns ? 1 : 0,
        u_lit: 0.65 + 0.35 * daylight,
        ...(columns && { u_columns: columns.flat() }),
      },
      programs.fullUniforms,
    );
    gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
};

function readyTarget(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Target {
  let target = held.get(info);
  if (!target) {
    const [vao, buffer] = [gl.createVertexArray(), gl.createBuffer()];
    gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
    let from = 0;
    PARTS.forEach((parts, i) => {
      gl.enableVertexAttribArray(i);
      gl.vertexAttribDivisor(i, 1);
      gl.vertexAttribPointer(i, parts, gl.FLOAT, false, STRIDE * 4, from);
      from += parts * 4;
    });
    held.set(info, (target = { slots: '', wash: {}, was: {}, framebuffer: gl.createFramebuffer(), vao, buffer })); // prettier-ignore
  }
  if (target.slots !== slots.join()) {
    if (target.slots) for (const old of [target.wash, target.was]) gl.deleteTexture(old);
    if (target.signs) {
      gl.deleteTexture(target.signs.texture);
      gl.deleteFramebuffer(target.signs.framebuffer);
      target.signs = undefined;
    }
    target.slots = slots.join();
    target.wash = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    target.was = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target.framebuffer);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, target.wash, 0);
  }
  return target;
}
