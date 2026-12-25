/**
 * Mud on the pavement (life/mud.ts, drawings/mud.ts): behind whoever came off a dirt road a line of
 * characters for each of their wheels, printed by the tread, and what lies at the mouth of the road
 * itself. Each character of the ground keeps its own dice, so a track thins out and breaks up one by
 * one, and none moves when the map does. It lies on bare asphalt only, which the characters that are
 * already there tell: paint, a curb, a puddle and a manhole show.
 */
import { utilitySeed } from '@atlas/shared';
import { drawingGlsl, letters } from '../drawings';
import { cellHashGlsl } from '../hash';
import { BAND, placeGlsl } from './streets';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const vec = (color: readonly number[]) => `vec3(${color.map(float).join()})`;

/** How it looks. */
export const MUDDY_LOOK = {
  /** From how much mud on every character of a line has some, and from how much on it is thick, 0-1. */
  whole: 0.42,
  thick: 0.5,
  /** How many characters beside a thick line have a clod that came off the tire, and how far off, m. */
  clods: 0.2,
  flung: 0.5,
  /** Its colors in the sun: fresh and wet, and dry; how much its characters differ, 0-1. */
  fresh: [0.68, 0.45, 0.26],
  dried: [0.8, 0.68, 0.5],
  tone: 0.3,
  /** A tire prints more and less of it by turns: how long a stretch is, m, and how much that makes. */
  prints: 1.1,
  uneven: 0.34,
  /** How uneven its rim is at a mouth, m between two bays. */
  bays: 1.3,
} as const;

/** One of its pieces, `MUD_STRIDE` numbers. */
export const mudVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;   // m: from and to; or the middle of a mouth, half how long and how deep it is
layout(location = 1) in vec4 a_turns;  // which way it goes at either end; from left to right wheels, and how wide a tire is, m
layout(location = 2) in vec4 a_much;   // how much mud: left from and to, right from and to; or at a mouth
layout(location = 3) in vec4 a_look;   // how dry, its seed, how much of it has come; 1 at a mouth, or less how far along the track it begins, m
uniform vec4 u_place;                  // m to canvas px: scale, offset
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
flat out vec4 v_ends;                  // canvas px
flat out vec2 v_much;
flat out vec4 v_look;                  // how dry, how much has come, how wide it is, px, and what: 0 a wheel's line, 1 of both, 2 a mouth
flat out ivec2 v_seed;
flat out float v_run;
vec2 rightOf(float turn) { return vec2(-sin(turn), cos(turn)); }
// Lines are whole steps apart, so there is always the same room between them, and some as soon as it can be.
float gaugeOf(vec2 right) {
  float pace = max(abs(right.x) * u_box.x, abs(right.y) * u_box.y), steps = a_turns.z * u_perMeter / pace;
  return pace * (steps > 1.2 ? max(2.0, floor(steps + 0.5)) : floor(steps + 0.5));
}
void main() {
  gl_Position = vec4(-9.0, -9.0, 0.0, 1.0);
  int line = gl_VertexID / 6, corner = gl_VertexID % 6;
  vec2 q = vec2(corner == 1 || corner == 3 || corner == 5, corner == 2 || corner == 4 || corner == 5);
  bool mouth = a_look.w > 0.5;
  v_seed = ivec2(a_look.y, line);
  v_run = -a_look.w;
  v_look = vec4(a_look.x, a_look.z, a_turns.w * u_perMeter, 0.0);
  vec2 at;
  if (mouth) {
    if (line > 0) return;
    vec2 heart = a_ends.xy * u_place.xy + u_place.zw, dir = vec2(cos(a_turns.x), sin(a_turns.x));
    v_ends = vec4(heart, dir);
    v_much = a_ends.zw * u_perMeter;
    v_look.yw = vec2(a_much.x, 2.0);
    vec2 size = 1.25 * v_much + length(u_box);
    at = heart + dir * mix(-size.x, size.x, q.x) + vec2(-dir.y, dir.x) * mix(-size.y, size.y, q.y);
  } else {
    vec2 right = rightOf(a_turns.x), right_ = rightOf(a_turns.y);
    float apart = gaugeOf(right), apart_ = gaugeOf(right_), side = float(line) - 0.5;
    // Too close together to tell apart, they are one.
    if (apart + apart_ == 0.0) {
      if (line > 0) return;
      v_look.w = a_turns.z > 0.0 ? 1.0 : 0.0;
    }
    vec2 a = a_ends.xy * u_place.xy + u_place.zw + right * side * apart, b = a_ends.zw * u_place.xy + u_place.zw + right_ * side * apart_;
    v_ends = vec4(a, b);
    v_much = line == 0 ? a_much.xy : a_much.zw;
    float span = length(b - a), past = length(u_box);
    if (span < 0.01) return;
    vec2 dir = (b - a) / span;
    float wide = 0.5 * v_look.z + ${float(MUDDY_LOOK.flung)} * u_perMeter + past;
    at = a + dir * mix(-past, span + past, q.x) + vec2(-dir.y, dir.x) * mix(-wide, wide, q.y);
  }
  gl_Position = vec4((at + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const mudFragment = letters(/* glsl */ `${drawingGlsl}${placeGlsl}
flat in vec4 v_ends;
flat in vec2 v_much;
flat in vec4 v_look;
flat in ivec2 v_seed;
flat in float v_run;
uniform sampler2D u_picks;     // the ground's characters under it
uniform float u_wet;
${cellHashGlsl}
// How uneven the mud lies at a mouth, 0-1, by where that is, m.
float bays(vec2 at) {
  vec2 whole = floor(at), part = at - whole;
  part *= part * (3.0 - 2.0 * part);
  ivec2 c = ivec2(whole) + v_seed.x + ${utilitySeed('mud:bays') % 4096};
  vec4 near = cornerHash(ivec4(c.x, c.x + 1, c.x, c.x + 1), ivec4(c.y, c.y, c.y + 1, c.y + 1));
  vec2 rows = mix(near.xz, near.yw, part.x);
  return mix(rows.x, rows.y, part.y);
}
void main() {
  vec2 mid = middle(), p = mid - v_ends.xy;
  uint h = cellHash(site() + ivec2(1723, 409));
  vec4 dice = vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0;
  float size = u_box.x / u_perMeter, much, thick;
  bool band = size > ${float(BAND)}, clod = false;
  vec2 dir, n;
  int kind = int(v_look.w + 0.5), line = -1;
  if (kind == 2) {
    dir = v_ends.zw;
    n = vec2(-dir.y, dir.x);
    vec2 off = vec2(dot(p, dir), dot(p, n));
    float rim = length(off / v_much);
    // Thick in the middle, with a ragged rim, and drawn out along the street.
    much = v_look.y * (1.25 - rim - 0.75 * bays(off / (${float(MUDDY_LOOK.bays)} * u_perMeter)));
    if (dice.x >= 1.15 * much) discard;
    thick = much;
  } else {
    vec2 way = v_ends.zw - v_ends.xy;
    float span = length(way);
    dir = way / span;
    n = vec2(-dir.y, dir.x);
    float x = dot(p, dir), y = dot(p, n), pace = max(abs(n.x) * u_box.x, abs(n.y) * u_box.y);
    float over = 0.5 * max(abs(dir.x) * u_box.x, abs(dir.y) * u_box.y);
    if (x < -over || x > span + over) discard;
    much = mix(v_much.x, v_much.y, clamp(x / span, 0.0, 1.0)) * v_look.y;
    line = stroke(y, n);
    // Two tires side by side are wider than a character close up.
    if (line < 0 && abs(y) < 0.5 * v_look.z - 0.2 * pace) line = '#';
    if (line < 0) {
      clod = much > ${float(MUDDY_LOOK.thick)} && !band && abs(y) < 0.5 * v_look.z + ${float(MUDDY_LOOK.flung)} * u_perMeter && dice.y < ${float(MUDDY_LOOK.clods)} * much;
      if (!clod) discard;
    }
    float print = float(cellHash(ivec2(int(floor((x / u_perMeter + v_run) / ${float(MUDDY_LOOK.prints)})) + 512, v_seed.x + 97 * v_seed.y)) & 255u) / 255.0;
    thick = much + ${float(MUDDY_LOOK.uneven)} * (print - 0.5);
    if (dice.x >= (0.5 * (much + thick)) / ${float(MUDDY_LOOK.whole)}) discard;
  }
  // On the pavement only: a dirt road has its own.
  vec4 road = strip(mid);
  if (unpackInside(road.b) <= 0.0) discard;
  vec4 was = texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0);
  int lies = int(was.a * 255.0 + 0.5) & 127;
  // A gap between two bars of a crossing is black.
  if (lies == ' ' ? max(was.r, max(was.g, was.b)) <= 0.0 : lies != '.' && lies != ':' && lies != ''') discard;
  look(mid);

  float steep = abs(dir.y) / max(abs(dir.x), 0.001);
  bool up = steep > 2.2, flat_ = steep < 0.5;
  int slant = dir.x * dir.y > 0.0 ? '\\' : '/', glyph;
  thick += 0.24 * (dice.y - 0.5);
  if (kind == 2) glyph = thick > 0.8 ? '%' : thick > 0.55 ? (dice.z < 0.6 ? ';' : '%') : thick > 0.3 ? (dice.z < 0.6 ? ':' : ',') : '.';
  else if (clod) glyph = dice.z < 0.4 ? ''' : dice.z < 0.7 ? ',' : '.';
  // The bars of the tread lie across the way it went.
  else if (thick > ${float(MUDDY_LOOK.thick)}) glyph = band ? (up ? '"' : flat_ ? '=' : '%') : up ? (dice.z < 0.6 ? '=' : '#') : flat_ ? (dice.z < 0.75 ? '#' : 'H') : dice.z < 0.6 ? '%' : slant;
  else if (thick > 0.24) glyph = up ? (dice.z < 0.5 ? '-' : ':') : flat_ ? (dice.z < 0.6 ? '"' : ':') : dice.z < 0.6 ? slant : ':';
  else glyph = dice.z < 0.45 ? ':' : dice.z < 0.75 ? '.' : ''';
  float dry = v_look.x * (1.0 - u_wet);
  vec3 ink = mix(${vec(MUDDY_LOOK.fresh)}, ${vec(MUDDY_LOOK.dried)}, dry) * (${float(1 - MUDDY_LOOK.tone / 2)} + ${float(MUDDY_LOOK.tone)} * dice.w);
  // From farther up it has to stand out from the streets, which are brighter there.
  ink *= mix(0.72, 1.0, smoothstep(0.1, 0.6, much)) * (band ? 1.18 : 1.0);
  put(glyph, clear(ink), seen);
}
`);
