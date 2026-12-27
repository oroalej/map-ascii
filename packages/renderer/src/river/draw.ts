/**
 * Draws what the river's lights and boats make of the water (river/shaders.ts), into the frame's
 * characters: after the ground's and before whoever moves. What stands still is worked out as often as
 * the ground is, the rest in every frame, all of it only on water.
 */
import { ASCII, characterMeters, ramp } from '../characters';
import { Marked, windUniforms, type DrawingFrame, drawingUniforms } from '../drawings/frame';
import { nightAt } from '../drawings/night';
import { flatRiver, layRiver } from '../drawings/low';
import { litWindows, nobodyOf } from '../drawings/roofs';
import { placeUniforms } from '../drawings/streets';
import { showerUniforms } from '../life/cloudburst';
import type { LngLatBounds } from '../life/procession';
import { rainMid } from '../life/rain-front';
import { muddyUniforms } from '../life/river-look';
import { createTexture, setChangedUniforms, type CellTargets, type GL } from '../gpu';
import type { Programs } from '../gpu-context';
import { optionalProgram, type AheadLink } from '../optional-programs';
import type { ProgramInfo } from '../program-info';
import { fullscreenVertex } from '../shaders/fullscreen';
import { nightfall } from './glint-colors';
import {
  streakFragment,
  streakSizes,
  streakVertex,
  toneUniforms,
  WAKES,
  WHIRLPOOLS,
  wakeFragment,
  wakeVertex,
} from './current';
import type { Glint } from './glints';
import type { Jam } from './jams';
import { matFragment, MATS, matVertex } from './mats';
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
import { records, slotOf, STRIP, Strips, type Records } from './strips';
import type { Trails } from './trails';
import { inside } from '../wildlife/plane';
import { WEEDS } from './weeds';
import type { Post, Way } from './ways';

export const RIVER = {
  /** From how much ground to a character, m, the lights and the waves fade, to where a river is one band (`bandShows`). */
  far: [2.9, ASCII.band[1]],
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

/** What `glowVertex` is given of a light. */
const GLOW = [4, 4] as const;

type Target = { texture: WebGLTexture; framebuffer: WebGLFramebuffer };
type Held = {
  slots: string;
  banks: Target;
  glow: Target;
  wash: Target;
  lights: Records;
  strips: Records;
  /** Whether `banks` has been drawn since the targets were made. */
  known: boolean;
  /** Whether there is anything in `glow`. */
  glowing: boolean;
};
/** Goes with the first program, and so with the context. */
const holds = new WeakMap<ProgramInfo, Held>();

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
      known: false,
      glowing: false,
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
    held.known = held.glowing = false;
  }
  return held;
}

/** One list for the lamps and the trails: each goes to the GPU before the next. */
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
const flows = new Strips();
const wakes = new Strips();
/** Those of the hyacinths that are piled up, one for each bridge. */
const piles = new Strips();
/** How far from its middle anything of a river may be, m, for one that is off the screen. */
const OFF = 80;

/**
 * The rivers in the view, and what the water does behind the posts in them. The box round the view's
 * water tells what is far off the screen, before anything is worked out for it.
 */
function layFlow(
  { ways, posts, speed }: Flowing,
  frame: DrawingFrame,
  water: LngLatBounds,
  curls: boolean,
) {
  const { box, metersPerPx } = frame;
  const [wide, tall] = [metersPerPx * box[0], metersPerPx * box[1]];
  flows.clear();
  wakes.clear();
  for (const { seed, start, steps } of ways) {
    for (const { at, east, south, along, left, right, share } of steps) {
      if (!inside(water, at, OFF)) {
        flows.end();
        continue;
      }
      const [x, y] = slotOf(frame, at[0], at[1]);
      const runs = speed(share);
      flows.room(2);
      for (let side = 0; side < 2; side++) {
        const off = side ? right : -left;
        flows.point(x - (south * off) / wide, y + (east * off) / tall, start + along, off, left, right, east, south, runs, seed); // prettier-ignore
      }
    }
    flows.end();
  }
  if (!curls) return;
  for (const { at, east, south, deck, share, seed, went } of posts) {
    if (!inside(water, at, OFF)) continue;
    const [x, y] = slotOf(frame, at[0], at[1]);
    const runs = speed(share);
    // They trail to where the water goes, which the tide may turn round.
    const down = runs < 0 ? -1 : 1;
    const [e, s] = [down * east, down * south];
    wakes.room(4);
    for (let corner = 0; corner < 4; corner++) {
      const long = corner < 2 ? -WAKES.ahead : WAKES.long,
        off = corner % 2 ? WAKES.wide : -WAKES.wide;
      wakes.point(x + (e * long - s * off) / wide, y + (s * long + e * off) / tall, long, off, went, seed, e, s, Math.abs(runs), deck); // prettier-ignore
    }
    wakes.end();
  }
}

const fill = (gl: GL, { vao, buffer }: Records) => {
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, list.subarray(0, count), gl.DYNAMIC_DRAW);
};

/** What is piled up at the bridges in view: up the river from each, and askew if that is. */
function layPiles(jams: readonly Jam[], frame: DrawingFrame, water: LngLatBounds) {
  const { box, metersPerPx } = frame;
  const [wide, tall] = [metersPerPx * box[0], metersPerPx * box[1]];
  piles.clear();
  for (const { bridge, up, cleared } of jams) {
    const { at, along, from, to, east, south, deck, posts } = bridge;
    if (!up || !inside(water, at, OFF)) continue;
    const [x, y] = slotOf(frame, ...at);
    // Along the bridge from the left bank to the right one; how much of that is across the river.
    const right = along[0] * -south - along[1] * east;
    const way = right < 0 ? -1 : 1;
    const [e, s] = [along[0] * way, -along[1] * way];
    const across = Math.abs(right);
    const [left, end] = (way < 0 ? [to, -from] : [-from, to]).map((far) => far + PILE_ENDS);
    const starts = deck / across - 1;
    piles.room(4);
    for (const off of [-left!, end!])
      for (const far of [0, MATS.long + 3])
        piles.point(
          x + (e * off - east * (starts + far)) / wide,
          y + (s * off - south * (starts + far)) / tall,
          far,
          off * across,
          (left! - PILE_ENDS) * across,
          (end! - PILE_ENDS) * across,
          east,
          south,
          up,
          // Both in one: a strip has no more room.
          2 * posts + cleared,
        );
    piles.end();
  }
}
/** So far past the water's ends under a bridge its strip goes, m: the banks may go back beside it. */
const PILE_ENDS = 6;

/** The rivers' water as it runs: where to, how fast (tide.ts `Currents.speed`), and round what. */
export type Flowing = {
  ways: readonly Way[];
  posts: readonly Post[];
  speed: (share: number) => number;
  /** How wild a storm has made them, 0-1. */
  wild: number;
  /** How thick the weeds stand in them; how much of the hyacinths along the banks holds on, and is in flower, 0-1. */
  weeds: number;
  holds: number;
  bloom: number;
  jams: readonly Jam[];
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

const linkBanks = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-banks', fullscreenVertex, banksFragment);
const linkWash = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-wash', washVertex, washFragment);
const linkCrests = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-crests', crestVertex, crestFragment);
const linkGlow = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-glow', glowVertex, glowFragment);
const linkGleam = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-gleam', fullscreenVertex, gleamFragment);
const linkRain = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-rain', fullscreenVertex, rainFragment);
const linkMats = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-mats', matVertex, matFragment);
const linkStreaks = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-streaks', streakVertex, streakFragment);
const linkWakes = (gl: GL, programs: Programs) =>
  optionalProgram(gl, programs, 'river-wakes', wakeVertex, wakeFragment);
/** What a view that is close to a river may need of them; the rain's comes with the rain. */
export const RIVER_AHEAD: readonly AheadLink[] = [
  linkBanks,
  linkStreaks,
  linkMats,
  linkWash,
  linkCrests,
  linkWakes,
  linkGlow,
  linkGleam,
];

/** Draws the light on the water and the boats' waves. */
export function drawRiver(
  gl: GL,
  programs: Programs,
  targets: CellTargets,
  frame: DrawingFrame,
  { glints, trails, clock, water, flowing }: RiverScene,
): void {
  const { box, slots, metersPerPx, weather, lighting } = frame;
  const near = waterLit(frame);
  if (!near || !programs.roads || !water) return;
  const banks = linkBanks(gl, programs);
  if (!banks) return;
  const place = placeUniforms(programs.roads, targets, frame);
  const dark = place.u_lamps * near;
  const shines = dark > 0;
  const held = heldBy(gl, banks, slots);
  const [wide, tall] = [metersPerPx * box[0], metersPerPx * box[1]];
  const curls = 1 - ramp(wide, WAKES.far);
  const whirls = flowing.wild * (1 - ramp(wide, WHIRLPOOLS.far));
  layFlow(flowing, frame, water, !!(curls || whirls));
  strips.length = 0;
  if (trails.size) layTrails(trails, clock, frame);
  const wash = strips.length ? linkWash(gl, programs) : undefined;
  const crest = strips.length ? linkCrests(gl, programs) : undefined;
  const glow = shines ? linkGlow(gl, programs) : undefined;
  const gleam = shines ? linkGleam(gl, programs) : undefined;
  const rain =
    frame.time && (weather.rain > 0 || weather.bursts?.length) ? linkRain(gl, programs) : undefined;
  const mats = 1 - ramp(wide, MATS.far);
  piles.clear();
  if (mats && flowing.jams.length) layPiles(flowing.jams, frame, water);
  const fringed = mats && flowing.holds && flows.all.length;
  const mat = fringed || piles.all.length ? linkMats(gl, programs) : undefined;
  const streak = flows.all.length ? linkStreaks(gl, programs) : undefined;
  const wake = wakes.all.length ? linkWakes(gl, programs) : undefined;
  if (!crest && !gleam && !rain && !streak && !wake && !mat) {
    // The ground is another now, and whoever needs its banks next has to draw them.
    if (frame.fresh) held.known = false;
    return;
  }

  // Where it lies under the streets, all of this is drawn on the flat river, and then seen as that is.
  const flat = flatRiver(gl, programs, frame);
  const { framebuffer, groundPicks: u_ground } = flat ?? frame;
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
        // The windows are where the houses are seen.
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
  const lamps = glow ? glints() : [];
  // By day it stays as empty as it is.
  if (lamps.length || held.glowing) {
    gl.bindFramebuffer(gl.FRAMEBUFFER, held.glow.framebuffer);
    gl.clearBufferfv(gl.COLOR, 0, [0, 0, 0, 0]);
    held.glowing = lamps.length > 0;
  }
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
        u_ground,
        // A storm that has the lamps on by day leaves the water as it is.
        u_night: near * nightfall(frame.daylight),
        u_rain: frame.time ? rainMid(frame) : 0,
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
    setChangedUniforms(crest, { ...place, ...lit, u_ground }, programs.fullUniforms);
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
        u_ground,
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
  if (streak || wake || mat) {
    const runs = {
      ...place,
      ...lit,
      ...muddyUniforms(frame.mud, held.banks.texture),
      ...toneUniforms(weather.year),
      ...meters,
      u_ground,
      u_clock: frame.time ? clock : 0,
      u_rain: frame.time ? rainMid(frame) : 0,
    };
    const { unit, lane, lasts } = streakSizes(wide, tall);
    const u_weeds = flowing.weeds * (1 - ramp(wide, WEEDS.far));
    const { bloom: u_bloom, holds: u_holds } = flowing;
    const grown = { u_near: mats, u_bloom, u_holds };
    for (const [info, own, all] of [
      [
        streak,
        { u_near: near, u_sizes: [unit, lane, lasts], u_wild: flowing.wild, u_weeds },
        flows,
      ],
      [wake, { u_near: near * curls, u_wild: near * whirls }, wakes],
      // Over the current, which goes on under them.
      [fringed ? mat : undefined, { ...grown, u_piled: false }, flows],
      [mat, { ...grown, u_piled: true }, piles],
    ] as const) {
      if (info && all.all.length) all.draw(gl, programs, info, { ...runs, ...own });
    }
  }
  gl.disable(gl.STENCIL_TEST);
  gl.bindVertexArray(null);
  if (flat) layRiver(gl, programs, targets, frame);
}
