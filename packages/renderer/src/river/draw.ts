/**
 * Draws what the river's lights and boats make of the water (river/shaders.ts), into the frame's
 * characters: after the ground's and before whoever moves. What stands still is worked out as often as
 * the ground is, the rest in every frame, all of it only on water.
 */
import { characterMeters, ramp } from '../characters';
import { Marked, windUniforms, type DrawingFrame, drawingUniforms } from '../drawings/frame';
import { nightAt } from '../drawings/night';
import { litWindows, nobodyOf } from '../drawings/roofs';
import { placeUniforms } from '../drawings/streets';
import { showerUniforms } from '../life/cloudburst';
import type { LngLatBounds } from '../life/procession';
import { muddyUniforms } from '../life/river-look';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { fullscreenVertex } from '../shaders/fullscreen';
import { nightfall } from './glint-colors';
import {
  streakFragment,
  streakSizes,
  streakVertex,
  toneUniforms,
  WAKES,
  wakeFragment,
  wakeVertex,
} from './current';
import type { Glint } from './glints';
import { rainFragment } from './rain';
import {
  banksFragment,
  crestFragment,
  crestVertex,
  gleamFragment,
  glowFragment,
  glowVertex,
  washFragment,
  washVertex,
} from './shaders';
import { SWELL, swellSize } from './swell';
import type { Trails } from './trails';
import type { Post, Way } from './ways';

export const RIVER = {
  /** From how much ground to a character, m, the lights and the waves fade, to where there are none. */
  far: [3.4, 5.2],
  /** Two crests are at least so many rows of characters apart, or they would run together. */
  rows: 2.3,
  /** No more lamps than this lie in the water of a view. */
  most: 96,
} as const;

/** How far it is from crest to crest, m: only ever by steps, as the zoom changes, never in between. */
export function crestsApart(speed: number, tall: number): number {
  const least = 2 ** (Math.ceil(Math.log2(RIVER.rows * tall) * 2) / 2);
  return Math.max(least, SWELL.length * speed * speed);
}

/** 0-1: how far the lights and the waves are drawn at all, from up close to where they are too small. */
export const waterLit = ({
  view,
  weather,
  focused,
}: Pick<DrawingFrame, 'view' | 'focused'> & {
  weather: Pick<DrawingFrame['weather'], 'waterFeatures'>;
}) => (focused || !weather.waterFeatures ? 0 : 1 - ramp(characterMeters(view.camera), RIVER.far));

/** What `glowVertex` is given of a light, and `washVertex` of a point beside a boat's trail. */
const GLOW = [4, 4] as const,
  STRIP = [2, 4, 4] as const;

type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer };
type Records = { vao: WebGLVertexArrayObject; buffer: WebGLBuffer };
type Held = {
  slots: string;
  banks: Target;
  glow: Target;
  wash: Target;
  lights: Records;
  strips: Records;
  flows: Records;
  /** Whether `banks` has been drawn since the targets were made. */
  known: boolean;
};
/** Goes with the first program, and so with the context. */
const holds = new WeakMap<ProgramInfo, Held>();

function records(gl: GL, sizes: readonly number[], each: boolean): Records {
  const vao = gl.createVertexArray(),
    buffer = gl.createBuffer();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  const stride = sizes.reduce((sum, size) => sum + size, 0) * 4;
  let at = 0;
  sizes.forEach((size, i) => {
    gl.enableVertexAttribArray(i);
    if (each) gl.vertexAttribDivisor(i, 1);
    gl.vertexAttribPointer(i, size, gl.FLOAT, false, stride, at);
    at += size * 4;
  });
  return { vao, buffer };
}
const target = (gl: GL): Target => ({ texture: {}, framebuffer: gl.createFramebuffer() });

function heldBy(gl: GL, info: ProgramInfo, slots: readonly [number, number]): Held {
  let held = holds.get(info);
  if (!held) {
    held = {
      slots: '',
      banks: target(gl),
      glow: target(gl),
      wash: target(gl),
      lights: records(gl, GLOW, true),
      strips: records(gl, STRIP, false),
      flows: records(gl, STRIP, false),
      known: false,
    };
    holds.set(info, held);
  }
  if (held.slots !== slots.join()) {
    for (const one of [held.banks, held.glow, held.wash]) {
      if (held.slots) gl.deleteTexture(one.texture);
      one.texture = createTexture(gl, gl.RGBA8, gl.RGBA, ...slots);
      gl.bindFramebuffer(gl.FRAMEBUFFER, one.framebuffer);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, one.texture, 0); // prettier-ignore
    }
    held.slots = slots.join();
    held.known = false;
  }
  return held;
}

const GLOW_STRIDE = 8,
  STRIP_STRIDE = 10;
let list = new Float32Array(1024);
let count = 0;
const room = (more: number) => {
  if (count + more <= list.length) return;
  const longer = new Float32Array(Math.max(list.length * 2, count + more));
  longer.set(list);
  list = longer;
};

/** Where a place on the ground is, in characters from the first one of the screen. */
const slotOf = ({ placement, view, grid, offset, box }: DrawingFrame, lng: number, lat: number) => {
  const [col, row] = placement.toCell(lng, lat);
  return [
    (col * view.cellDev.w - grid.shiftX + offset[0]!) / box[0],
    (row * view.cellDev.h - grid.shiftY + offset[1]!) / box[1],
  ] as const;
};

function layGlints(glints: readonly Glint[], frame: DrawingFrame): number {
  const { box, metersPerPx } = frame;
  const [across, down] = [1 / (metersPerPx * box[0]), 1 / (metersPerPx * box[1])];
  count = 0;
  room(glints.length * GLOW_STRIDE);
  for (const { lng, lat, east, south, long, color, power } of glints) {
    const [x, y] = slotOf(frame, lng, lat);
    list[count++] = x;
    list[count++] = y;
    list[count++] = east * across;
    list[count++] = south * down;
    for (const part of color) list[count++] = part * power;
    list[count++] = long;
  }
  return count / GLOW_STRIDE;
}

/** Where each strip begins in the list, and how many points it has. */
const strips: [first: number, points: number][] = [];
/** How far beside a boat's way its waves may be seen, m: a trail that is farther off the screen is left out. */
const BESIDE = 60;

/** The water to the left and to the right of every trail, a strip each. */
function layTrails(trails: Trails, clock: number, frame: DrawingFrame) {
  const { box, metersPerPx, slots, view } = frame;
  const [wide, tall] = [metersPerPx * box[0], metersPerPx * box[1]];
  const { lng, lat } = view.camera;
  const from = trails.to([lng, lat]);
  const at = slotOf(frame, lng, lat);
  const [x0, y0] = [at[0] - from.x / wide, at[1] - from.y / tall];
  count = strips.length = 0;
  for (const { marks, high, beam } of trails.all) {
    if (marks.length < 2) continue;
    let [left, top, right, bottom] = [Infinity, Infinity, -Infinity, -Infinity];
    for (const { x, y } of marks) {
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
    if (x0 + (right + BESIDE) / wide < 0 || x0 + (left - BESIDE) / wide > slots[0]) continue;
    if (y0 + (bottom + BESIDE) / tall < 0 || y0 + (top - BESIDE) / tall > slots[1]) continue;
    room(marks.length * 4 * STRIP_STRIDE);
    // Either side by itself: over the middle the waves of one would run into the other's.
    for (const side of [-1, 1] as const) {
      strips.push([count / STRIP_STRIDE, marks.length * 2]);
      for (const { x, y, at, speed, east, south, room: banks } of marks) {
        const since = clock - at,
          long = crestsApart(speed, tall),
          bank = banks[side < 0 ? 0 : 1];
        // As far as its waves have come, and up the bank where they are there.
        const front = beam + SWELL.cusp * speed * since + 1.6 * long;
        const reach = Math.min(front, bank + 1.5 * Math.max(wide, tall));
        for (const off of [0, reach]) {
          list[count++] = x0 + (x - south * side * off) / wide;
          list[count++] = y0 + (y + east * side * off) / tall;
          list[count++] = off - beam;
          list[count++] = since;
          list[count++] = speed * since;
          list[count++] = long;
          list[count++] = Math.max(bank - beam, 0);
          list[count++] = east;
          list[count++] = south;
          list[count++] = side * high * swellSize(speed);
        }
      }
    }
  }
}

/** The streaks' strips, one down each river, and the wakes', one behind each post. */
const flows: [first: number, points: number][] = [];
const wakes: [first: number, points: number][] = [];
/** How far from its middle anything of a river may be, m, for one that is off the screen. */
const OFF = 80;

/** A point of a strip, `STRIP_STRIDE` numbers, into the `room` made for it. */
const lay = (...point: number[]) => {
  for (const one of point) list[count++] = one;
};

/** The rivers in the view, and what the water does behind the posts in them. */
function layFlow({ ways, posts, speed }: Flowing, frame: DrawingFrame, curls: boolean) {
  const { box, metersPerPx, slots } = frame;
  const [wide, tall] = [metersPerPx * box[0], metersPerPx * box[1]];
  const outside = ([x, y]: readonly [number, number]) =>
    x < -OFF / wide || x > slots[0] + OFF / wide || y < -OFF / tall || y > slots[1] + OFF / tall;
  count = flows.length = wakes.length = 0;
  for (const { seed, start, steps } of ways) {
    let from = count;
    const end = () => {
      const points = (count - from) / STRIP_STRIDE;
      if (points > 2) flows.push([from / STRIP_STRIDE, points]);
      else count = from;
      from = count;
    };
    for (const { at, east, south, along, left, right, share } of steps) {
      const slot = slotOf(frame, ...at);
      if (outside(slot)) {
        end();
        continue;
      }
      room(2 * STRIP_STRIDE);
      const runs = speed(share);
      for (const off of [-left, right])
        lay(
          slot[0] - (south * off) / wide,
          slot[1] + (east * off) / tall,
          start + along,
          off,
          left,
          right,
          east,
          south,
          runs,
          seed,
        );
    }
    end();
  }
  if (!curls) return;
  for (const { at, east, south, deck, share, seed, went } of posts) {
    const slot = slotOf(frame, ...at);
    if (outside(slot)) continue;
    const runs = speed(share);
    // They trail to where the water goes, which the tide may turn round.
    const [x, y] = runs < 0 ? [-east, -south] : [east, south];
    wakes.push([count / STRIP_STRIDE, 4]);
    room(4 * STRIP_STRIDE);
    for (const long of [-WAKES.ahead, WAKES.long])
      for (const off of [-WAKES.wide, WAKES.wide])
        lay(
          slot[0] + (x * long - y * off) / wide,
          slot[1] + (y * long + x * off) / tall,
          long,
          off,
          went,
          seed,
          x,
          y,
          Math.abs(runs),
          deck,
        );
  }
}

const fill = (gl: GL, { vao, buffer }: Records) => {
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count), gl.DYNAMIC_DRAW);
};

/** The rivers' water as it runs: where to, how fast (tide.ts `Currents.speed`), and round what. */
export type Flowing = {
  ways: readonly Way[];
  posts: readonly Post[];
  speed: (share: number) => number;
};
export type RiverScene = {
  /** Only asked for after dark. */
  glints: () => readonly Glint[];
  trails: Trails;
  clock: number;
  flowing: Flowing;
  /** The box round the water in the view, if there is any (`Shore.around`). */
  water: LngLatBounds | undefined;
};

/** That box in characters, for the scissors: first ones and how many. */
function boxed(frame: DrawingFrame, [west, south, east, north]: LngLatBounds) {
  const [a, b] = [slotOf(frame, west, north), slotOf(frame, east, south)];
  const from = a.map((at) => Math.max(0, Math.floor(at)));
  return [
    ...from,
    ...b.map((at, i) => Math.max(0, Math.min(frame.slots[i]!, Math.ceil(at) + 1) - from[i]!)),
  ] as [number, number, number, number];
}

/** Draws the light on the water and the boats' waves. */
export function drawRiver(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  { glints, trails, clock, water, flowing }: RiverScene,
): void {
  const { box, slots, metersPerPx, framebuffer, weather, lighting } = frame;
  const near = waterLit(frame);
  if (!near || !programs.roads || !water) return;
  const banks = optionalProgram(gl, programs, 'river-banks', fullscreenVertex, banksFragment);
  if (!banks) return;
  const place = placeUniforms(programs.roads, targets, frame);
  const dark = place.u_lamps * near;
  const shines = dark > 0;
  const held = heldBy(gl, banks, slots);
  strips.length = 0;
  if (trails.size) layTrails(trails, clock, frame);
  const wash = strips.length
    ? optionalProgram(gl, programs, 'river-wash', washVertex, washFragment)
    : undefined;
  const crest = strips.length
    ? optionalProgram(gl, programs, 'river-crests', crestVertex, crestFragment)
    : undefined;
  const glow = shines
    ? optionalProgram(gl, programs, 'river-glow', glowVertex, glowFragment)
    : undefined;
  const gleam = shines
    ? optionalProgram(gl, programs, 'river-gleam', fullscreenVertex, gleamFragment)
    : undefined;
  const rain =
    frame.time && (weather.rain > 0 || weather.bursts?.length)
      ? optionalProgram(gl, programs, 'river-rain', fullscreenVertex, rainFragment)
      : undefined;
  const [wide, tall] = [metersPerPx * box[0], metersPerPx * box[1]];
  const streak = flowing.ways.length
    ? optionalProgram(gl, programs, 'river-streaks', streakVertex, streakFragment)
    : undefined;
  const curls = 1 - ramp(wide, WAKES.far);
  const wake =
    curls && flowing.posts.length
      ? optionalProgram(gl, programs, 'river-wakes', wakeVertex, wakeFragment)
      : undefined;
  if (!crest && !gleam && !rain && !streak && !wake) return;

  const scissors = boxed(frame, water);
  gl.disable(gl.BLEND);
  gl.viewport(0, 0, ...slots);
  const drawing = drawingUniforms(targets, frame);
  const meters = { u_meterOrigin: lighting.u_meterOrigin, u_meterStep: lighting.u_meterStep };
  if (frame.fresh || !held.known) {
    held.known = true;
    gl.bindFramebuffer(gl.FRAMEBUFFER, held.banks.framebuffer);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(...scissors);
    gl.useProgram(banks.program);
    setChangedUniforms(
      banks,
      {
        ...place,
        ...meters,
        // Windows keep to the sun, not to the lamps (life/lamp-day.ts).
        u_windows: nightAt(frame.daylight) * near,
        u_ground: frame.groundPicks,
        u_subId: (frame.crowned ? targets.sub : targets.subBase).idTex,
        u_light: targets.lightTex,
        u_cut: frame.cut,
        u_homes: frame.homes?.texture(gl, programs) ?? nobodyOf(gl, programs),
        u_time: frame.time,
        u_lit: litWindows(weather.windowShare),
        u_spell: weather.windowSpell ?? 0,
        u_slots: slots,
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }
  const waves = !!(wash && crest);
  if (waves) {
    // Before the lights: both lists are laid out in the same place.
    fill(gl, held.strips);
    gl.bindFramebuffer(gl.FRAMEBUFFER, held.wash.framebuffer);
    gl.clearBufferfv(gl.COLOR, 0, [0.5, 0.5, 0, 0]);
    if (gleam) {
      gl.useProgram(wash.program);
      setChangedUniforms(wash, { u_slots: slots }, programs.fullUniforms);
      gl.enable(gl.BLEND);
      gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
      for (const strip of strips) gl.drawArrays(gl.TRIANGLE_STRIP, ...strip);
      gl.disable(gl.BLEND);
    }
  }
  gl.bindFramebuffer(gl.FRAMEBUFFER, held.glow.framebuffer);
  gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
  const lamps = glow ? glints() : [];
  if (glow && lamps.length) {
    const lights = layGlints(lamps, frame);
    fill(gl, held.lights);
    gl.useProgram(glow.program);
    const u_slim = [0.5 * box[0] * metersPerPx, 0.5 * box[1] * metersPerPx];
    setChangedUniforms(glow, { u_slots: slots, u_slim }, programs.fullUniforms);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, lights);
    gl.disable(gl.BLEND);
  }

  gl.bindFramebuffer(gl.FRAMEBUFFER, framebuffer);
  // Not over the crowns, which are drawn with the ground, nor over a building that leans.
  gl.enable(gl.STENCIL_TEST);
  gl.stencilOp(gl.KEEP, gl.KEEP, gl.KEEP);
  gl.stencilFunc(gl.EQUAL, 0, Marked.trees | Marked.leans);
  const lit = { u_banks: held.banks.texture, u_glow: held.glow.texture, u_slots: slots };
  if (gleam) {
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(...scissors);
    gl.useProgram(gleam.program);
    setChangedUniforms(
      gleam,
      {
        ...drawing,
        ...windUniforms(frame),
        ...lit,
        ...muddyUniforms(frame.mud, held.banks.texture),
        u_wash: held.wash.texture,
        u_waves: waves,
        u_ground: frame.groundPicks,
        // A storm that has the lamps on by day leaves the water as it is.
        u_night: near * nightfall(frame.daylight),
        u_rain: frame.time ? weather.rain : 0,
        u_veil: weather.mist ?? 0,
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }
  if (waves) {
    gl.useProgram(crest.program);
    setChangedUniforms(
      crest,
      { ...place, ...lit, u_ground: frame.groundPicks },
      programs.fullUniforms,
    );
    gl.bindVertexArray(held.strips.vao);
    for (const strip of strips) gl.drawArrays(gl.TRIANGLE_STRIP, ...strip);
  }
  if (rain) {
    gl.enable(gl.SCISSOR_TEST);
    gl.scissor(...scissors);
    gl.useProgram(rain.program);
    setChangedUniforms(
      rain,
      {
        ...place,
        ...lit,
        u_ground: frame.groundPicks,
        u_time: frame.time,
        u_near: near,
        u_rain: weather.rain,
        ...showerUniforms(frame),
      },
      programs.fullUniforms,
    );
    gl.bindVertexArray(programs.emptyVao);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disable(gl.SCISSOR_TEST);
  }
  // Last, for the rain and the waves lay the ground's own water anew between what they draw.
  if (streak || wake) {
    layFlow(flowing, frame, !!wake);
    fill(gl, held.flows);
    const runs = {
      ...place,
      ...lit,
      ...muddyUniforms(frame.mud, held.banks.texture),
      ...toneUniforms(weather.year),
      u_ground: frame.groundPicks,
      u_clock: frame.time ? clock : 0,
      u_rain: frame.time ? weather.rain : 0,
    };
    const { unit, lane, lasts } = streakSizes(wide, tall);
    for (const [info, own, all] of [
      [streak, { u_near: near, u_sizes: [unit, lane, lasts] }, flows],
      [wake, { u_near: near * curls }, wakes],
    ] as const) {
      if (!info) continue;
      gl.useProgram(info.program);
      setChangedUniforms(info, { ...runs, ...own }, programs.fullUniforms);
      for (const [first, points] of all) gl.drawArrays(gl.TRIANGLE_STRIP, first, points);
    }
  }
  gl.disable(gl.STENCIL_TEST);
  gl.bindVertexArray(null);
}
