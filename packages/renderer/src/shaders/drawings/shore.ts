/**
 * What the ground knows of the water's edge beside it (drawings/shore.ts), a texel to a character: how
 * far the nearest bank of a river is, which way the water lies from there, what the bank is made of
 * (`BankKind`), and how much of what stands there lies in the water. From that `shoreGlsl` gives the
 * banks their slopes and the water its reflections and the sky.
 *
 * On the water it is the distance to its edge, and on land that to the foot of the bank: at low water
 * the bed lies between the two.
 */
import { classId } from '../../classes';
import { SUB } from '../../glyphs/select';
import { BANK_WIDE, BankKind } from '../../life/river-look';
import { float } from '../float';

export const SHORE = {
  /** How far from a bank anything is known of it, m. */
  reach: 16,
  /** How far beyond its crown a tree still darkens the water, by its height, and at the most, m. */
  mirrored: [0.4, 6],
  /** How far out the bank itself lies in the water, m, by its kind, and a house that stands on it. */
  banks: [3.2, 2.2, 2.6, 4.2],
  houses: [2, 10],
  /** From how far off the bank the water has the sky in it, to where it has all of it, m. */
  sky: [2.5, 11],
} as const;

const uniforms = /* glsl */ `
uniform vec2 u_box;            // a character's box, canvas px
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_perMeter;      // canvas px in a meter
uniform vec4 u_place;          // tile units to canvas px: scale, offset
`;

/** A stretch between two samples of a bank (life/river-level.ts `BANK_STRIDE`). */
export const shoreVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_from;   // the bank, and the water's edge at its lowest
layout(location = 1) in vec4 a_fromTo; // its edge at its highest; how sandy it is, and whether it begins there
layout(location = 2) in float a_fromKind;
layout(location = 3) in vec4 a_to;
layout(location = 4) in vec4 a_toTo;
layout(location = 5) in float a_toKind;
${uniforms}
uniform vec2 u_level;          // 0-1: how far the river has drawn back, and how far it has risen
flat out vec4 v_foot;
flat out vec4 v_edge;
flat out vec4 v_in;            // the way to the water at both ends
flat out vec2 v_kinds;
vec2 px(vec2 at) { return at * u_place.xy + u_place.zw; }
void main() {
  gl_Position = vec4(-9.0, -9.0, 0.0, 1.0);
  if (a_toTo.w > 0.5) return;
  vec2 a = mix(a_from.xy, a_fromTo.xy, u_level.y), b = mix(a_to.xy, a_toTo.xy, u_level.y);
  v_foot = vec4(px(a), px(b));
  v_edge = vec4(px(a + (a_from.zw - a_from.xy) * u_level.x), px(b + (a_to.zw - a_to.xy) * u_level.x));
  v_in = vec4((a_from.zw - a_from.xy) * u_place.xy, (a_to.zw - a_to.xy) * u_place.xy);
  v_kinds = vec2(a_fromKind, a_toKind);
  vec2 low = min(min(v_foot.xy, v_foot.zw), min(v_edge.xy, v_edge.zw)), high = max(max(v_foot.xy, v_foot.zw), max(v_edge.xy, v_edge.zw));
  float past = ${float(SHORE.reach)} * u_perMeter;
  vec2 to = mix(low - past, high + past, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  gl_Position = vec4((to + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const shoreFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${uniforms}
uniform sampler2D u_subClass;
uniform vec2 u_shift;
uniform vec2 u_cell;
flat in vec4 v_foot;
flat in vec4 v_edge;
flat in vec4 v_in;
flat in vec2 v_kinds;
out vec4 o_shore;
void main() {
  vec2 mid = floor(gl_FragCoord.xy) * u_box - u_offset + 0.5 * u_box;
  // Only on the river's water is it the edge of that which is asked for (shaders/cell.ts).
  ivec2 sub = ivec2((mid + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0));
  vec4 at = texelFetch(u_subClass, clamp(sub, ivec2(0), textureSize(u_subClass, 0) - 1), 0);
  vec4 ends = at.g > 0.5 && int(at.r * 255.0 + 0.5) != ${classId('river_bed')} ? v_edge : v_foot;
  vec2 way = ends.zw - ends.xy;
  float t = clamp(dot(mid - ends.xy, way) / max(dot(way, way), 0.001), 0.0, 1.0);
  float far = length(mid - ends.xy - t * way) / u_perMeter / ${float(SHORE.reach)};
  if (far >= 1.0) discard;
  gl_FragDepth = far;
  vec2 in_ = mix(normalize(v_in.xy), normalize(v_in.zw), t);
  o_shore = vec4(far, atan(in_.y, in_.x) / 6.2831853 + 0.5, (t < 0.5 ? v_kinds.x : v_kinds.y) / 3.0, 0.0);
}
`;

/** The trees on the banks (raster/tree-records.ts), as far as each lies in the water round it. */
export const mirroredVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_tree;   // its trunk and radius, tile units, and how high it is, m
${uniforms}
out vec2 v_at;                 // m from the trunk
flat out vec2 v_reach;         // the crown's, and how far it lies in the water
void main() {
  float crown = a_tree.z * u_place.x / u_perMeter, far = crown + min(${float(SHORE.mirrored[0])} * a_tree.w, ${float(SHORE.mirrored[1])});
  v_reach = vec2(crown, far);
  v_at = (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * far;
  gl_Position = vec4((a_tree.xy * u_place.xy + u_place.zw + v_at * u_perMeter + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;
export const mirroredFragment = /* glsl */ `#version 300 es
precision highp float;
in vec2 v_at;
flat in vec2 v_reach;
out vec4 o_shore;
void main() {
  float shown = 1.0 - smoothstep(0.8 * v_reach.x, v_reach.y, length(v_at));
  if (shown <= 0.0) discard;
  o_shore = vec4(0.0, 0.0, 0.0, shown);
}
`;

const list = (values: readonly number[]) => values.map(float).join(', ');
/**
 * For the ground's own shader (streets.ts), after `placeGlsl` and `wetGlsl`; `none` is what a building
 * has for its ground.
 */
export const shoreGlsl = (none: number) => /* glsl */ `
uniform sampler2D u_shore;
uniform bool u_shored;
uniform bool u_rivers;         // the city's rivers are told from its other waters
uniform float u_banked;        // 0-1: how much of the banks a flood has left
uniform vec3 u_skies[3];       // the sky over the river, from its brightest to its deepest
uniform vec3 u_lit;            // the way the light comes from, x east and y south, and how strong it is
const float BANK_WIDE[4] = float[4](${list(BANK_WIDE)});
const float BANK_LIES[4] = float[4](${list(SHORE.banks)});
// The bank next to this character: how far off it is, m, or more than any is; what kind it is; the way
// from it to the water; and how much of a tree lies in the water here.
float bankOff = 99.0, treed = 0.0;
int bank = ${BankKind.grass};
vec2 inward = vec2(1.0, 0.0);
void askShore() {
  if (!u_shored) return;
  vec4 shore = texelFetch(u_shore, ivec2(gl_FragCoord.xy), 0);
  treed = shore.a;
  if (shore.r >= 1.0 || u_banked <= 0.0) return;
  bankOff = shore.r * ${float(SHORE.reach)};
  bank = int(shore.b * 3.0 + 0.5);
  float turn = (shore.g - 0.5) * 6.2831853;
  inward = vec2(cos(turn), sin(turn));
}
// How bright a slope is that falls toward the water: the more it faces the light.
float slopeLit() { return 1.0 + 0.34 * u_lit.z * dot(inward, u_lit.xy); }
// The slope down to the water, seen from above, or -1 beside it: grass that hangs down it, bare earth
// in steps, stones laid close, or the lip and the dark face of a cut.
int bankPart(ivec2 at, float patchy, out vec3 ink) {
  if (bankOff > 8.0 || u_box.x > 1.7 * u_perMeter) return -1;
  // Its upper edge runs in and out.
  float wide = BANK_WIDE[bank] * (0.72 + 0.56 * patchy) * u_banked, up = bankOff / wide, row = dot(abs(inward), u_box) / u_perMeter;
  if (up > 1.0) return -1;
  uint h = cellHash(at + 6100);
  float a = float(h & 255u) / 255.0, b = float(h >> 8u & 255u) / 255.0;
  int down = stroke(0.0, vec2(-inward.y, inward.x));   // a line that runs down the slope
  if (bank == ${BankKind.cut}) {
    // The lip catches the light; under it the earth is raw, with roots and runnels in it.
    if (bankOff > wide - max(row, 0.5)) {
      ink = vec3(0.95, 0.72, 0.42);
      int lip = stroke(0.0, inward);
      return a < 0.16 ? '#' : lip == '-' ? '=' : lip;
    }
    ink = mix(vec3(0.4, 0.23, 0.12), vec3(0.62, 0.38, 0.2), b) * slopeLit();
    return a < 0.5 ? down : a < 0.66 ? ':' : a < 0.76 ? ';' : ' ';
  }
  if (bank == ${BankKind.stone}) {
    ink = mix(vec3(0.42, 0.43, 0.44), vec3(0.82, 0.8, 0.74), b * b) * (0.75 + 0.35 * up) * slopeLit();
    // Weeds between them, more of them higher up.
    if (a > 0.97 - 0.12 * up) { ink = vec3(0.35, 0.55, 0.22); return '"'; }
    return a < 0.28 ? 'o' : a < 0.48 ? 'O' : a < 0.6 ? '0' : a < 0.7 ? '8' : a < 0.78 ? '@' : a < 0.88 ? '.' : ' ';
  }
  if (bank == ${BankKind.earth}) {
    // The river has left it in low steps along the water, darker where it is still wet.
    ink = mix(vec3(0.46, 0.32, 0.2), vec3(0.8, 0.59, 0.38), smoothstep(0.1, 0.8, up)) * (0.85 + 0.3 * b) * slopeLit();
    float apart = max(1.2, 1.6 * row);
    int edge = stroke((bankOff - (floor(bankOff / apart) + 0.5) * apart) * u_perMeter, inward);
    if (edge >= 0 && patchy > 0.38 && a < 0.8) { ink *= 0.78; return edge == '"' ? '-' : edge; }
    return a < 0.32 ? '.' : a < 0.52 ? ':' : a < 0.6 ? ',' : a < 0.64 ? 'o' : ' ';
  }
  // Tall by the water, and shorter up to the lawn or the field above.
  ink = mix(vec3(0.16, 0.42, 0.16), vec3(0.42, 0.66, 0.24), up) * (0.8 + 0.4 * b) * slopeLit();
  if (a < 0.34) return down == '-' || down == '_' ? (b < 0.5 ? ';' : ',') : down;
  return a < 0.56 ? '"' : a < 0.7 ? 'v' : a < 0.82 ? ',' : a < 0.92 ? ''' : ' ';
}
// The line where the water ends, in the bank's own characters: line is what it would be.
int shoreLine(ivec2 at, int line, out vec3 ink) {
  uint h = cellHash(at + 7300);
  float a = float(h & 255u) / 255.0, b = float(h >> 8u & 255u) / 255.0;
  if (bank == ${BankKind.cut}) { ink = vec3(0.72, 0.47, 0.26); return line; }
  if (bank == ${BankKind.stone}) { ink = mix(vec3(0.5), vec3(0.86, 0.84, 0.78), b); return a < 0.36 ? 'o' : a < 0.62 ? 'O' : a < 0.8 ? '0' : a < 0.9 ? '8' : line; }
  if (bank == ${BankKind.earth}) { ink = mix(vec3(0.7, 0.52, 0.34), vec3(0.88, 0.7, 0.48), b); return a < 0.12 ? '.' : a < 0.2 ? ':' : line; }
  ink = mix(vec3(0.34, 0.6, 0.22), vec3(0.56, 0.76, 0.32), b);
  return a < 0.2 ? '"' : a < 0.32 ? ''' : a < 0.42 ? ';' : a < 0.48 ? 'v' : line;
}
// How much of what stands on the bank lies in the water here, 0-1, and its color: the slope, a house
// on it, or a tree. By night only the lamps do (river/).
float lying(vec2 mid, out vec3 ink) {
  float own = 0.0, tree = 0.95 * treed;
  ink = vec3(0.08, 0.27, 0.17);
  if (bankOff < ${float(SHORE.reach)}) {
    own = 0.8 * (1.0 - smoothstep(0.2, 1.0, bankOff / BANK_LIES[bank]));
    if (tree < own) ink = bank == ${BankKind.stone} ? vec3(0.2, 0.26, 0.3) : bank == ${BankKind.grass} ? vec3(0.1, 0.3, 0.2) : vec3(0.27, 0.22, 0.16);
    if (bankOff < ${float(SHORE.houses[1])} && tree < 0.5 && madeAt(mid - inward * (2.0 * bankOff + ${float(SHORE.houses[0])}) * u_perMeter) == ${none}) {
      own = max(own, 0.75 * (1.0 - smoothstep(${list(SHORE.houses)}, bankOff)));
      ink = vec3(0.15, 0.22, 0.32);
    }
  }
  return max(own, tree) * (1.0 - 0.75 * u_lamps);
}
// How much of the open sky a place on the water has over it, and a piece of that, 0-1.
float skyward() { return smoothstep(${list(SHORE.sky)}, bankOff) * (1.0 - 0.8 * treed); }
vec3 skyHere(float part) { return part < 0.5 ? mix(u_skies[0], u_skies[1], 2.0 * part) : mix(u_skies[1], u_skies[2], 2.0 * part - 1.0); }
`;
