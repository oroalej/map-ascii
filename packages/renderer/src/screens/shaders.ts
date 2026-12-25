/**
 * Colored light on the streets by night (screens/draw.ts), one fragment a character: that of the LED
 * screens, and of the lone lamps. `castFragment` adds up in a small target what reaches each
 * character, and what stands in the way keeps its shadow; `washedFragment` goes over the picks:
 * what is lit takes on its color, and bare ground fuller characters. `faceFragment` is a screen
 * itself from above: its steel, and the row of colors before it.
 */
import { SUB } from '../glyphs/select';
import { drawingGlsl, letters } from '../shaders/drawings';
import { inkedGlsl, walledGlsl } from '../shaders/drawings/headlights';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { leaningGlsl, tiltGlsl } from '../shaders/tilt';
import { SLIDES } from './slides';

export const WASH = {
  /** How many looks for what is in the way, and how high above the light it may reach, m. */
  looks: 16,
  slack: 0.6,
  /** Of what is higher than the light only the near edge is lit, so deep, m: its wall. */
  wall: 1.4,
  /** From how bright on it shows, 0-1. */
  least: 0.05,
} as const;
/** A screen from above: how deep its colors and its steel are, m, and a character each at least. */
export const FACE = { colors: 1.4, steel: 0.8, foot: 0.32 } as const;

/** What a character is that is lit, in the target's alpha. */
const Made = { ground: 0.3, leaf: 0.6, roof: 1 } as const;

export const castVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_at;     // where it is, canvas px, and the way it shines; 0: all round
layout(location = 1) in vec4 a_size;   // how far it reaches, half its width and how high it is, m; how bright
layout(location = 2) in vec3 a_left;   // its color at its left end, as one looks at it, and at its right one
layout(location = 3) in vec3 a_right;
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
flat out vec4 v_at;
flat out vec4 v_size;
flat out vec3 v_left;
flat out vec3 v_right;
void main() {
  v_at = a_at;
  v_size = a_size;
  v_left = a_left;
  v_right = a_right;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec2 at = (a_at.xy + corner * (a_size.x + a_size.y) * u_perMeter + u_offset) / u_box;
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const castFragment = /* glsl */ `${drawingGlsl}
flat in vec4 v_at;
flat in vec4 v_size;
flat in vec3 v_left;
flat in vec3 v_right;
${walledGlsl}
// How high a building is there, m, or 0.
float builtAt(vec2 at) {
  if (!walled(at)) return 0.0;
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return texelFetch(u_subAttr, clamp(ivec2(sub), ivec2(0), textureSize(u_subAttr, 0) - 1), 0).r * 255.0;
}
void main() {
  vec2 at = middle();
  if (u_tilt.z > 0.0) {
    // Of a building that leans over, its wall is lit as high up as the light is.
    Seen seen = seenIn(ivec2(gl_FragCoord.xy));
    if (seen.raised > raisedOf(v_size.z)) discard;
    at -= vec2(seen.by) * u_box;
  }
  vec2 off = (at - v_at.xy) / u_perMeter, way = v_at.zw, along = vec2(way.y, -way.x);
  bool round = way == vec2(0.0);
  float front = dot(off, way), side = dot(off, along);
  if (!round && front <= 0.0) discard;
  // From the nearest part of it, and the less the more from the side it is seen.
  vec2 from = round ? vec2(0.0) : along * clamp(side, -v_size.y, v_size.y), ray = off - from;
  float far = length(ray), light = v_size.w * pow(max(1.0 - far / v_size.x, 0.0), 1.1);
  if (!round) light *= smoothstep(0.0, 0.6, front / max(far, 0.001));
  if (light < ${float(WASH.least / 2)}) discard;
  float own = builtAt(at), made = own > 0.0 ? ${float(Made.roof)} : leaves(at) ? ${float(Made.leaf)} : ${float(Made.ground)};
  vec2 start = v_at.xy + from * u_perMeter, reach = ray * u_perMeter;
  if (own > v_size.z) {
    // A character deep at least, whichever way it is looked at.
    vec2 to = ray / max(far, 0.001) * u_perMeter;
    float edge = max(${float(WASH.wall)}, 1.2 * min(u_box.x / max(abs(to.x), 0.001), u_box.y / max(abs(to.y), 0.001)));
    if (walled(at - to * edge)) discard;
    own = v_size.z;
    reach -= to * edge;
  }
  for (int i = 0; i < ${WASH.looks}; i++) {
    float so = (float(i) + 0.5) / ${float(WASH.looks)};
    if (so * far > 0.8 && builtAt(start + reach * so) > mix(v_size.z, own, so) + ${float(WASH.slack)}) discard;
  }
  float across = round ? 0.5 : clamp(0.5 + 0.35 * side / max(v_size.y, 0.001), 0.0, 1.0);
  o_pick = vec4(mix(v_left, v_right, across) * light, made);
}
`;

/** The letters by how much they shine, for the ground and for a screen. */
export const washedFragment = letters(/* glsl */ `${drawingGlsl}
uniform sampler2D u_wash;
uniform sampler2D u_was;       // the picks as they were
${cellHashGlsl}
float peakOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
${inkedGlsl}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 wash = texelFetch(u_wash, at, 0), was = texelFetch(u_was, at, 0);
  float light = peakOf(wash.rgb), peak = peakOf(was.rgb);
  // Black is no ground: it is kept clear round someone.
  if (light < ${float(WASH.least)} || peak <= 0.0) discard;
  uint hash = cellHash(site());
  float dice = float(hash & 255u) / 256.0, other = float((hash >> 8) & 255u) / 256.0;
  int glyph = int(was.a * 255.0 + 0.5) & 127;
  // In steps, each character of the ground with its own, so that an edge is one of characters.
  float most = min(float(int(light * 5.0 + dice)) / 5.0, 1.0);
  if (most <= 0.0) discard;
  bool roof = wash.a > ${float((Made.roof + Made.leaf) / 2)}, leaf = !roof && wash.a > ${float((Made.leaf + Made.ground) / 2)}, ink = inked(was.rgb);
  bool thin = glyph == ' ' || glyph == '.' || glyph == ''' || glyph == '\`' || glyph == ',' || glyph == ':' || glyph == ';' || ink;
  if (thin && !roof && !leaf)
    glyph = most > 0.75 ? (other < 0.5 ? '*' : '+') : most > 0.55 ? (other < 0.6 ? '+' : ':') : most > 0.35 || other < 0.4 ? ':' : '.';
  // Bare ground takes the color of the light, and what has one of its own keeps more of that.
  float takes = (thin ? 0.9 : roof ? 0.62 : leaf ? 0.5 : 0.65) * min(0.45 + most, 1.0);
  put(glyph, mix(was.rgb / peak, wash.rgb / light, takes) * max(peak, 0.25 + 0.7 * most), vec4(1.0));
}
`);

export const faceVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform vec4 u_at;             // the middle of its foot, canvas px, and the way it shines
uniform float u_half;          // half its width, m
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  vec2 at = (u_at.xy + corner * ((u_half + 1.0) * u_perMeter + 2.0 * max(u_box.x, u_box.y)) + u_offset) / u_box;
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const faceFragment = letters(/* glsl */ `${drawingGlsl}
uniform vec4 u_at;
uniform float u_half;
uniform float u_raised;        // how high it stands, as a building's height counts
uniform float u_on;            // 1 while it has power
uniform float u_lit;           // how bright steel is at this hour
uniform vec3 u_columns[${SLIDES.columns}];
${cellHashGlsl}
${tiltGlsl}${leaningGlsl}
void main() {
  if (behindHouse(ivec2(gl_FragCoord.xy), u_raised)) discard;
  vec2 off = (middle() - u_at.xy) / u_perMeter, way = u_at.zw;
  float front = dot(off, way), side = dot(off, vec2(way.y, -way.x));
  // How much ground one row of characters takes, along the way it shines and across it.
  vec2 one = u_box / u_perMeter;
  float deep = abs(way.x) * one.x + abs(way.y) * one.y, wide = abs(way.y) * one.x + abs(way.x) * one.y;
  float half_ = max(u_half, 1.5 * wide);
  if (abs(side) > half_) discard;
  uint hash = cellHash(site());
  float dice = float(hash & 255u) / 256.0;
  if (front >= 0.0 && front < max(${float(FACE.colors)}, deep)) {
    float across = (side / half_ * 0.5 + 0.5) * ${float(SLIDES.columns)};
    vec3 color = u_columns[clamp(int(across), 0, ${SLIDES.columns - 1})];
    float light = max(color.r, max(color.g, color.b)) * (0.85 + 0.15 * dice);
    put(u_on < 0.5 ? (dice < 0.5 ? '=' : '-') : light > 0.85 ? (dice < 0.6 ? '@' : '#') : light > 0.6 ? '%' : '*', u_on < 0.5 ? vec3(0.3, 0.32, 0.36) * u_lit : color, vec4(1.0));
    return;
  }
  if (front < 0.0 && front >= -max(${float(FACE.steel)}, deep)) {
    // Two posts, and the frame between them.
    bool post = abs(abs(side) - u_half * 0.6) < max(${float(FACE.foot)}, 0.5 * wide);
    put(post ? 'H' : abs(way.y) > 0.7 ? '=' : abs(way.x) > 0.7 ? '|' : way.x * way.y > 0.0 ? '/' : '\\', vec3(0.62, 0.66, 0.72) * u_lit, vec4(1.0));
    return;
  }
  discard;
}
`);
