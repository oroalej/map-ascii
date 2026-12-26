/**
 * Water hyacinths that no longer drift (SPEC.md §4 "Water"): they hold on along the banks in clumps,
 * with bare bank between them, and where a bridge stands on posts they pile up against those (river/jams.ts), from
 * each post on until the whole river is under them. When they flower, the leaves are all but hidden under
 * the violet.
 */
import { drawingGlsl, letters } from '../shaders/drawings';
import { placeGlsl } from '../shaders/drawings/streets';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { streakVertex } from './current';
import { JAMS } from './jams';
import { groundAtGlsl, noiseGlsl } from './weeds';

export const MATS = {
  /** Stretches of a bank that may have a fringe, m, the share that has, and how wide one gets, m, and of the river. */
  stretch: 58,
  share: 0.56,
  wide: 7.4,
  most: 0.27,
  /**
   * In such a stretch they hang on in clumps, large ones with small ones between, m, each as wide as it has
   * grown, and bare bank after it: from how much of the noise there is one, and on how much it is full.
   */
  clumps: [17, 5.5],
  bare: 0.42,
  full: 0.74,
  /** How far its edge goes in and out, m. */
  uneven: 1.7,
  /** A pile: how far up the river it reaches from a bridge at the most, m, and how it spreads from a post. */
  long: JAMS.long,
  spreads: [1.6, 1.25],
  /** How large a plant is, m, and a patch that flowers at one time. */
  plant: 1.15,
  patch: 7,
  /** The share of the characters that are flowers where all is in flower. */
  flowers: 0.66,
  /** From how much ground to a character, m, they go one by one, as the river's band comes. */
  far: [2.2, 3.6],
} as const;

/** Both kinds of mats, on a strip each: down the banks, and up the river from a bridge. */
export const matVertex = streakVertex;
export const matFragment = letters(/* glsl */ `${drawingGlsl}
${placeGlsl}
${cellHashGlsl}
${noiseGlsl}
uniform sampler2D u_banks;
uniform float u_clock;
uniform float u_near;
uniform bool u_piled;          // at a bridge: v_way.x is how far up the river from it, v_flow.zw how high it is, 0-1, and twice its posts plus how much of it the crew has cleared
${groundAtGlsl}
uniform float u_holds;         // 0-1: how much of the fringe holds on
uniform float u_bloom;         // 0-1: how many are in flower
in vec4 v_way;
in vec4 v_flow;
// How far inside a mat a place is, m; less than 0 on open water. Where there is none it is far outside
// of one for a character of any size: a meter is still its rim where one covers four.
const float NONE = -1e3;
float mat_(vec2 at) {
  float left = at.y + v_way.z, right = v_way.w - at.y, wide = v_way.z + v_way.w, bank = min(left, right);
  float most = min(${float(MATS.wide)}, ${float(MATS.most)} * wide);
  // Out on the river no fringe can be: most characters are done here.
  if (!u_piled && bank > most + ${float(MATS.uneven)}) return NONE;
  float rough = ${float(MATS.uneven)} * (drifts(at / 2.3 + 40.0) + 0.6 * drifts(at / 0.9) - 0.8);
  if (u_piled) {
    float up = v_flow.z, posts = floor(0.5 * v_flow.w + 0.1), cleared = v_flow.w - 2.0 * posts;
    if (up <= 0.0) return NONE;
    // The crew works its way from the one bank to the other.
    float open = cleared > 5e-4 ? left - cleared * (wide + 3.0) + 1.5 : 99.0;
    float gap = wide / (posts + 1.0);
    float near = abs(left - clamp(floor(left / gap + 0.5), 1.0, posts) * gap);
    float spread = ${float(MATS.spreads[0])} + ${float(MATS.spreads[1])} * gap * up;
    float deep = ${float(MATS.long)} * pow(up, 0.8) * (1.0 - near / spread);
    // Once they meet, whatever comes down the river stays on all of it.
    deep = max(deep, ${float(MATS.long * 0.8)} * (up - 0.55) / 0.45);
    return min(min(deep, 60.0) - at.x + rough, open + 0.5 * rough);
  }
  int side = left < right ? 0 : 1;
  float has = drifts(groundAt() / ${float(MATS.stretch)} + float(side) * 37.3);
  float grown = smoothstep(1.0 - ${float(MATS.share)}, 1.0 - ${float(MATS.share)} + 0.2, has) * u_holds;
  if (grown <= 0.0) return NONE;
  // By its place on the ground, which is so far across and down from this character's.
  vec2 off = at - v_way.xy, down = normalize(v_flow.xy);
  vec2 clump = groundAt() + down * off.x + vec2(-down.y, down.x) * off.y + float(side) * 211.0;
  float thick = 0.68 * drifts(clump / ${float(MATS.clumps[0])}) + 0.32 * drifts(clump / ${float(MATS.clumps[1])} + 19.0);
  grown *= smoothstep(${float(MATS.bare)}, ${float(MATS.full)}, thick);
  return grown > 0.02 ? grown * most - bank + rough * min(1.0, 0.35 + 2.0 * grown) : NONE;
}
void main() {
  if (texelFetch(u_banks, ivec2(gl_FragCoord.xy), 0).a < 0.4) discard;
  vec2 here = v_way.xy, way = normalize(v_flow.xy), side = vec2(-way.y, way.x), size = u_box / u_perMeter;
  if (u_piled) way = -way;
  float inside_ = mat_(here), cell = max(size.x, 0.6 * size.y);
  if (inside_ < -0.3 * cell) discard;
  look(middle());
  uint hash = cellHash(site());
  float luck = float(hash & 255u) / 255.0, other = float(hash >> 8u & 255u) / 255.0;
  // Farther off they go one by one: dimmed, all of them would lie as a dark edge on the river's band.
  if (float(hash >> 16u & 255u) / 256.0 >= u_near) discard;
  int glyph;
  float tone;
  if (inside_ < 0.55 * cell) {
    // Its rim: leaves that hang on those further in.
    vec2 right_ = vec2(way.x, side.x) * size.x, down_ = vec2(way.y, side.y) * size.y;
    bool inRight = mat_(here + right_) > 0.4 * cell, inLeft = mat_(here - right_) > 0.4 * cell;
    bool inDown = mat_(here + down_) > 0.4 * cell;
    glyph = inRight && !inLeft ? '(' : inLeft && !inRight ? ')' : inDown ? (luck < 0.5 ? ',' : '.') : ''';
    tone = inRight || inDown ? 0.62 : 0.35;
  } else {
    // Rosettes, each in the light at its upper left. They rock a little, and other leaves catch it.
    float gleam = float(cellHash(site() + int(floor(u_clock * 0.5 + 2.0 * other)) * ivec2(919, 2729) & 4095) & 255u) / 255.0;
    vec2 to = fract((vec2(gl_FragCoord.xy) + vec2(u_base & 4095)) * size / ${float(MATS.plant)}) - 0.5;
    float close_ = clamp(1.4 - size.x / ${float(MATS.plant)} * 1.6, 0.0, 1.0);
    tone = 0.55 - close_ * 0.55 * (to.x * 0.6 + to.y * 0.8) + 0.34 * (luck - 0.5) + (gleam > 0.9 ? 0.25 : 0.0);
    glyph = tone < 0.42 ? '%' : '&';
  }
  vec3 green = mix(vec3(0.1, 0.36, 0.16), vec3(0.36, 0.78, 0.28), clamp(tone, 0.0, 1.0));
  green = mix(green, vec3(0.5, 0.72, 0.2), 0.35 * drifts(here / 9.0 + 7.0));
  vec3 color = green;
  // Whole patches flower at one time, and not at the rim.
  float patch_ = smoothstep(1.02 - 1.15 * u_bloom, 1.3 - 1.15 * u_bloom, 0.25 + drifts(here / ${float(MATS.patch)} + 90.0));
  if (inside_ > 0.7 * cell && luck < ${float(MATS.flowers)} * patch_) {
    glyph = other < 0.62 ? '*' : other < 0.86 ? '%' : '"';
    color = mix(vec3(0.6, 0.36, 1.0), vec3(0.9, 0.72, 1.15), other * other);
  }
  put(glyph, clear(color) * (0.8 + 0.35 * tone) * mix(1.0, 0.5 + 0.35 * u_moonlight, u_lamps), seen);
}
`);

/** How much of the fringes a flood has left, 0-1. */
export const holding = (wild: number, rush = 0) => Math.max(0, 1 - 1.2 * Math.max(wild, rush));
