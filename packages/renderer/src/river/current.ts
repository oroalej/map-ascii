/**
 * The current of the rivers, as it is seen (SPEC.md §4 "Water"): the water lies in streaks along the
 * way that it goes, each one line of characters that opens out, slides along and closes again; the
 * faster it runs the longer they are and the more there are, and on still water there are none, only
 * the ground's own waves, which are dimmer under them. Behind each post of a
 * bridge the water curls, to its left and its right by turns, on the side that the river runs to.
 *
 * `river/ways.ts` says where the water goes and `river/tide.ts` how fast. A streak's place follows from
 * the time alone: it only lives for some seconds, or the parts of a river that run faster would pull
 * the pattern apart.
 */
import { muddyGlsl, riverTone } from '../life/river-look';
import { drawingGlsl, letters } from '../shaders/drawings';
import { placeGlsl } from '../shaders/drawings/streets';
import { overRainGlsl } from '../shaders/ascii';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { weedGlsl } from './weeds';

export const STREAKS = {
  /** How long one lives, s, how far it is to the next one in its lane, and how wide a lane is, rows. */
  lasts: 5,
  apart: 28,
  lane: 1.5,
  /** Half its length in still water, and how much more for each m/s. */
  long: [4, 9],
  more: 1.1,
  /** How much faster they go by than what floats there, or they would seem to stand still. */
  pace: 1.4,
  /** From what speed on there are any, m/s, and from which on they are as clear as they get. */
  from: [0.03, 0.3],
  /** The share of the lanes' places that have one, at the slowest and at `full` m/s. */
  share: [0.4, 0.8],
  /** The share of them that is pale with foam, more the faster it runs; and how far the waves dim. */
  pale: [0.12, 0.3],
  dims: 0.5,
  full: 1.6,
  /**
   * From how much ground to a character, m, the river takes on the look it has from afar
   * (characters.ts `BAND`), to where it has it: how much brighter its water is by then, and how much of
   * the month's color it has left. In between it was lost among the roofs.
   */
  far: [1.4, 3.4],
  shines: 0.75,
  tone: 0.35,
  /** How much slower the water is by the banks. */
  banks: 0.55,
} as const;
export const WAKES = {
  /** How far a post's goes, m, how wide it is on either side, and what is drawn ahead of the bridge. */
  long: 32,
  wide: 7,
  ahead: 9,
  /** From one curl to the next, m, and how fast they go, of the river's own speed. */
  apart: 8.5,
  pace: 0.7,
  /** How often one goes round while it is carried a meter on. */
  turns: 0.1,
  /** How large they are at first, and how much larger for each m, m. */
  size: [1.5, 0.1],
  most: 3.1,
  /** How much longer than wide they are, for the river pulls them along. */
  drawn: 1.35,
  /** How far beside the post their middles are at first, and how much farther for each m, m. */
  aside: [1.3, 0.06],
  /** From how much ground to a character, m, they fade to none, for a curl is but a dot there. */
  far: [0.85, 1.25],
} as const;

/** In a wild river, one big whirlpool turns behind each post, whose curls it swallows. */
export const WHIRLPOOLS = {
  /** How far behind the bridge the middle of one is, m, and how much farther that of every other. */
  behind: 10.5,
  next: 6.5,
  /** How far it reaches along the river and across it, m. */
  long: 7.6,
  wide: 6.2,
  /** Its arms of foam, and how far it is from one to the next, m. */
  arms: 2,
  apart: 2.3,
  /** How far round it goes with each m that the curls are carried on, turns. */
  turns: 0.13,
  /** How much of it is the hole in its middle. */
  hole: 0.2,
  /** How wild the river is as one opens, and as it has all its size, 0-1. */
  opens: [0.05, 0.7],
  /** From how much ground to a character, m, they fade to none. */
  far: [1.7, 2.5],
} as const;

/** The steps that the streaks go by at a zoom: only ever doubled, or they would slide as it changes. */
export function streakSizes(wide: number, tall: number) {
  const unit = 2 ** Math.ceil(Math.log2(Math.max(wide, 0.25)));
  const lane = 2 ** Math.ceil(Math.log2(STREAKS.lane * tall));
  return { unit, lane, lasts: STREAKS.lasts * Math.max(1, unit) };
}

/** A river's color in this month (life/river-look.ts), which its streaks have a little of. */
export const toneUniforms = (year: Parameters<typeof riverTone>[0]) => ({
  u_tone: riverTone(year),
});

const uniforms = /* glsl */ `
uniform sampler2D u_banks;
uniform sampler2D u_glow;
uniform sampler2D u_ground;
uniform float u_clock;
uniform float u_rain;
uniform float u_near;
uniform float u_wild;          // 0-1: how wild a storm has made the river
uniform vec4 u_tone;
${overRainGlsl}`;
const inkGlsl = /* glsl */ `
// Whether the current shows in this character at all: on open water, and not over a light that lies in it.
vec3 lit;
// 0-1: how far away it is.
float afar() { return smoothstep(${STREAKS.far.map(float).join(', ')}, u_box.x / u_perMeter); }
bool open_() {
  ivec2 here = ivec2(gl_FragCoord.xy);
  vec4 banks = texelFetch(u_banks, here, 0);
  if (banks.a < 0.75) return false;
  lit = texelFetch(u_glow, here, 0).rgb + banks.rgb;
  return max(lit.r, max(lit.g, lit.b)) < 0.12;
}
// The color of water that runs, of what the river has in it; foam is 1 on the crest of it.
vec3 ink(float bright, float foam) {
  vec3 water = mix(vec3(0.3, 0.68, 1.25), u_tone.rgb * 1.1, 0.7 * u_tone.a * mix(1.0, ${float(STREAKS.tone)}, afar()));
  water = mix(water, vec3(0.85, 1.05, 1.15), foam);
  vec2 mud = mudHere();
  water = mix(water, mudInk(vec2(mud.r, 0.0)) * 1.15, min(1.0, 1.4 * mud.r));
  // Whipped up like that, even mud has a pale foam, and it shows under the darkest sky.
  water = mix(water, vec3(1.0, 0.94, 0.82), 0.8 * foam * u_wild) * (1.0 + 0.7 * u_wild);
  return clear(water) * bright * (1.0 + ${float(STREAKS.shines)} * afar() * (1.0 - u_lamps)) * mix(1.0, 0.5 + 0.35 * u_moonlight, u_lamps);
}
`;

export const streakVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_at;     // in characters
layout(location = 1) in vec4 a_way;    // how far down the river, and to the right of its middle, m; how far the banks are to its left and right, m
layout(location = 2) in vec4 a_flow;   // the way it goes, east and south; how fast in the middle, m/s; which river
uniform vec2 u_slots;
out vec4 v_way;
out vec4 v_flow;
void main() {
  v_way = a_way;
  v_flow = a_flow;
  gl_Position = vec4(a_at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;
export const streakFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
${muddyGlsl}
${uniforms}
uniform vec3 u_sizes;          // streakSizes: m to a step along, m to a lane, and how long one lives, s
in vec4 v_way;
in vec4 v_flow;
${inkGlsl}
${weedGlsl}
float speedAt(float off) {
  float aside = off / max(off < 0.0 ? v_way.z : v_way.w, 1.0);
  return v_flow.z * (1.0 - ${float(STREAKS.banks)} * min(aside * aside, 1.0));
}
void main() {
  if (!open_()) discard;
  float s = v_way.x, off = v_way.y, apart = ${float(STREAKS.apart)} * u_sizes.x;
  vec2 way = normalize(v_flow.xy), side = vec2(-way.y, way.x);
  int river = int(v_flow.w + 0.5) * 613, glyph = -1;
  float bright = 0.0, foam = 0.0;
  // Two sets of lanes, half of one apart, or they would show as rows.
  for (int set_ = 0; set_ < 2; set_++) {
    float half_ = 0.5 * float(set_), lane = floor(off / u_sizes.y + half_);
    for (int i = -1; i <= 1; i++) {
      ivec2 cell = ivec2(int(floor(s / apart)) + i, int(lane) * 2 + set_ + river);
      float beat = u_clock / u_sizes.z + float(cellHash(cell & 4095) & 255u) / 256.0, age = fract(beat);
      uint hash = cellHash((cell + int(floor(beat)) * ivec2(919, 2729)) & 4095);
      vec4 dice = vec4(uvec4(hash, hash >> 8u, hash >> 16u, hash >> 24u) & 255u) / 255.0;
      float middle_ = (lane + 0.5 - half_ + 0.5 * (dice.x - 0.5)) * u_sizes.y, speed = speedAt(middle_), fast = abs(speed), full = min(1.0, fast / ${float(STREAKS.full)});
      if (dice.y > mix(mix(${STREAKS.share.map(float).join(', ')}, full), 1.0, 0.8 * u_wild)) continue;
      float at = (float(cell.x) + 0.5 + 0.5 * (dice.z - 0.5)) * apart + ${float(STREAKS.pace)} * speed * (age - 0.5) * u_sizes.z;
      float grown = sin(3.14159 * age), size = u_sizes.x * mix(${STREAKS.long.map(float).join(', ')}, dice.w) * (0.7 + ${float(STREAKS.more)} * fast) * (0.35 + 0.65 * grown);
      // From its tail to its head, 0-1.
      float along = 0.5 + 0.5 * (s - at) * sign(speed) / size;
      if (along < 0.0 || along > 1.0) continue;
      float line = middle_ + 0.16 * u_sizes.y * sin(s / (3.5 * u_sizes.x) + 6.28 * dice.x);
      float pale = step(fract(dice.x * 13.0 + dice.w * 7.0), mix(${STREAKS.pale.map(float).join(', ')}, full) + 0.35 * u_wild);
      float shows = smoothstep(${STREAKS.from.map(float).join(', ')}, fast) * smoothstep(0.0, 0.3, grown) * (0.35 + 0.65 * along) * mix(0.8, 1.0, pale);
      if (shows <= bright) continue;
      int drawn = stroke((off - line) * u_perMeter, side);
      if (drawn >= 0) { glyph = drawn; bright = shows; foam = pale * along; }
    }
  }
  bright *= u_near * (1.0 - 0.4 * u_rain * (1.0 - u_wild));
  look(middle());
  if (glyph < 0 || bright < 0.08) {
    // Under the current are the weeds.
    int leaf = float(cellHash(site() + 53) & 255u) / 256.0 >= u_near ? -1 : weedAt(s, off, off < 0.0 ? v_way.z + off : v_way.w - off, speedAt(off), river, side);
    if (leaf >= 0) {
      put(leaf, ink(1.0, 0.0) * 0.12 + clear(weed) * 0.95 * mix(1.0, 0.45 + 0.35 * u_moonlight, u_lamps), seen);
      return;
    }
    // The wind's waves are lower where the water runs.
    float runs = smoothstep(${STREAKS.from.map(float).join(', ')}, abs(speedAt(off))) * u_near * (1.0 - u_rain);
    float shines = ${float(STREAKS.shines)} * afar() * u_near * (1.0 - u_lamps);
    if (runs < 0.05 && shines < 0.01) discard;
    vec4 ground = texelFetch(u_ground, ivec2(gl_FragCoord.xy), 0);
    put(int(ground.a * 255.0 + 0.5) - 128, ground.rgb * (mix(1.0 - ${float(STREAKS.dims)} * runs, 1.0, afar() * (1.0 - u_lamps)) + shines) * mix(1.0, 0.5, u_lamps), seen);
    return;
  }
  // From afar a line of dots would be no water.
  if (glyph == '"') glyph = afar() > float(cellHash(site() + 19) & 255u) / 256.0 ? '~' : ''';
  // Its tail thins out before it is gone.
  if (bright < 0.25) glyph = glyph == '|' ? ':' : glyph == '-' ? '.' : glyph;
  else if (glyph == '-') glyph = bright > 0.75 && foam > 0.5 ? '=' : '~';
  // Of a wild river's the rain hides only the faint ones.
  if (bright * u_wild > 0.3) glyph = overRain(glyph);
  put(glyph, ink(0.7 + 0.75 * bright, foam), seen);
}
`);

export const wakeVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_at;     // in characters
layout(location = 1) in vec4 a_way;    // how far behind the post, and to the right of that, m; how far the water has gone since; which post
layout(location = 2) in vec4 a_flow;   // the way the river runs, east and south; how fast, m/s; how far the bridge reaches, m
uniform vec2 u_slots;
out vec4 v_way;
out vec4 v_flow;
void main() {
  v_way = a_way;
  v_flow = a_flow;
  gl_Position = vec4(a_at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;
export const wakeFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
${muddyGlsl}
${uniforms}
in vec4 v_way;
in vec4 v_flow;
${inkGlsl}
void main() {
  if (!open_()) discard;
  vec2 way = normalize(v_flow.xy), side = vec2(-way.y, way.x);
  float x = v_way.x, y = v_way.y, fast = v_flow.z, strong = smoothstep(0.05, 0.4, fast) * u_near;
  ivec2 here = ivec2(gl_FragCoord.xy);
  if (x < 0.0) {
    // The water piles up white against the post, where the bridge begins.
    vec2 next = way * 1.2 * max(u_box.x, u_box.y) / u_box;
    if (abs(y) > 0.9 + 0.5 * min(fast, 1.5) || texelFetch(u_banks, here + ivec2(round(next)), 0).a > 0.6) discard;
    uint dice = cellHash(site() + int(floor(u_clock * 5.0)) * ivec2(919, 2729) & 4095);
    look(middle());
    put((dice & 3u) == 0u ? '*' : (dice & 3u) == 1u ? '"' : (dice & 3u) == 2u ? 'o' : ':', ink(0.8 + 0.4 * strong, 1.0) * (0.4 + 0.6 * strong) * max(u_near, u_wild), seen);
    return;
  }
  float went = v_way.z;
  float grown = clamp((u_wild - ${float(WHIRLPOOLS.opens[0])}) / ${float(WHIRLPOOLS.opens[1] - WHIRLPOOLS.opens[0])}, 0.0, 1.0);
  if (grown > 0.0) {
    // The whirlpool: arms of foam that wind down into a hole, by its own hand.
    float hand = (int(v_way.w + 0.5) & 1) == 0 ? 1.0 : -1.0;
    vec2 to = vec2(x - v_flow.w - ${float(WHIRLPOOLS.behind)} - (hand < 0.0 ? ${float(WHIRLPOOLS.next)} : 0.0), y);
    float squeeze = ${float(WHIRLPOOLS.wide / WHIRLPOOLS.long)};
    to.x *= squeeze;
    float far = length(to), size = ${float(WHIRLPOOLS.wide)} * grown, tall = u_box.y / u_perMeter;
    if (far < size) {
      float pitch = max(${float(WHIRLPOOLS.apart)} * grown, 1.9 * tall);
      float arm = far / pitch - hand * ${float(WHIRLPOOLS.arms)} * atan(to.y, to.x) / 6.28318 - ${float(WHIRLPOOLS.arms * WHIRLPOOLS.turns)} * went;
      vec2 out_ = far > 0.01 ? to / far : vec2(1.0, 0.0);
      vec2 grows = out_ / pitch - hand * ${float(WHIRLPOOLS.arms)} / (6.28318 * max(far, 0.3)) * vec2(-out_.y, out_.x);
      grows.x *= squeeze;
      float steep = length(grows);
      grows /= steep;
      int drawn = stroke((arm - floor(arm + 0.5)) / steep * u_perMeter, grows.x * way + grows.y * side);
      float rim = 1.0 - smoothstep(0.75, 1.0, far / size);
      look(middle());
      if (far < 0.5 * tall) drawn = '@';
      else if (far < ${float(WHIRLPOOLS.hole)} * size) drawn = ' ';
      else if (drawn == '-') drawn = far < 0.55 * size ? '=' : '~';
      else if (drawn == '"') drawn = ''';
      put(overRain(drawn < 0 ? ' ' : drawn), ink((0.75 + 0.75 * rim) * mix(0.5, 1.0, grown), 0.45 + 0.5 * rim), seen);
      return;
    }
  }
  int glyph = -1;
  float bright = 0.0;
  // The curls there, each let go one after the other and carried on.
  for (int i = 0; i <= 1; i++) {
    float turn = floor((went - x) / ${float(WAKES.apart)}) + float(i), at = went - turn * ${float(WAKES.apart)};
    float hand = mod(turn, 2.0) < 0.5 ? 1.0 : -1.0;
    float size = min(${float(WAKES.size[0])} + ${float(WAKES.size[1])} * at, ${float(WAKES.most)});
    vec2 to = vec2((x - at) / ${float(WAKES.drawn)}, y - hand * (${float(WAKES.aside[0])} + ${float(WAKES.aside[1])} * at));
    float far = length(to), shows = strong * smoothstep(0.0, 2.0, at) * (1.0 - smoothstep(0.45, 1.0, at / ${float(WAKES.long)}));
    if (far > size || shows <= bright) continue;
    // One arm that winds out from its middle, and goes round as the water does.
    float pitch = max(0.62 * size, 1.7 * u_box.y / u_perMeter), arm = far / pitch - hand * atan(to.y, to.x) / 6.28318 - ${float(WAKES.turns)} * went;
    vec2 out_ = far > 0.01 ? to / far : vec2(1.0, 0.0);
    // How it grows from place to place: across the arm, which leans in. Across a ring its characters would not meet.
    vec2 grows = out_ / pitch - hand / (6.28318 * max(far, 0.3)) * vec2(-out_.y, out_.x);
    grows.x /= ${float(WAKES.drawn)};
    float steep = length(grows);
    grows /= steep;
    int drawn = stroke((arm - floor(arm + 0.5)) / steep * u_perMeter, grows.x * way + grows.y * side);
    // Within it the water is smooth, so it stands out from the streaks.
    glyph = drawn >= 0 ? drawn : ' ';
    bright = shows;
  }
  if (glyph < 0 || bright < 0.1) discard;
  if (glyph == '"') glyph = ''';
  else if (glyph == '-') glyph = '~';
  look(middle());
  if (bright * u_wild > 0.4) glyph = overRain(glyph);
  put(glyph, ink(0.5 + 0.75 * bright, 0.75), seen);
}
`);
