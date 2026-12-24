/**
 * The night's lights in the wet ground (drawings/streaks.ts): each streak (life/streaks.ts) is a
 * quad over the characters it may reach, and each character there is one of its light or none. It
 * comes in short pieces of its own width, one to a row or column, that shift, break and come back,
 * as light does on water; whole in a puddle, thin on a film that dries, and gone where the ground is
 * dry. A character that says something, as a kerb or paint, stays and only takes on the color.
 */
import { showerGlsl } from '../../life/cloudburst';
import { DAMP, dampGlsl } from '../../life/damp';
import { puddleGlsl } from '../../life/puddles';
import { skyNoiseGlsl } from '../../life/sky';
import { Source } from '../../life/streaks';
import { drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { Ground, placeGlsl } from './streets';

/** The ground that rain stands on, and does not drink. */
const PAVED = [Ground.street, Ground.paving, Ground.yard, Ground.walk, Ground.parking];
const paved = PAVED.reduce((bits, ground) => bits | (1 << ground), 0);

/** How wet a place is, for whoever shows it: needs `placeGlsl`, and `wetPlaceUniforms`. */
export const wetPlaceGlsl = /* glsl */ `
uniform vec2 u_meterOrigin;    // the cells' corner on the ground, m, and a cell's size
uniform vec2 u_meterStep;
uniform float u_rain;          // 0-1: how hard it rains, and how wet the streets are
uniform float u_wet;
${cellHashGlsl}
${skyNoiseGlsl}${puddleGlsl}${dampGlsl}${showerGlsl}
float raining = 0.0;
// Whether water stands here (above 1), and else how much of a film there is, 0-1; -1 where it sinks in.
float wetHere(vec2 at) {
  float d = inside(at);
  if (d <= 0.0 && ((${paved} >> madeAt(at)) & 1) == 0) return -1.0;
  float wet = max(u_wet, soakedAt(at));
  raining = max(u_rain, showerAt(at));
  if (wet <= 0.001) return 0.0;
  float hollow = hollowAt(u_meterOrigin + (at + u_shift) / u_cell * u_meterStep);
  float puddle = puddleIn(hollow, d > 0.0 ? d / u_perMeter : 1.0, wet);
  if (puddle > 0.0) return 1.0 + puddle;
  // The same dice as the ground's own (streets.ts), so both are dry in the same places.
  uint drop = cellHash(site() + ivec2(877, 311));
  float lane = d > 0.0 ? ${float(DAMP.reach)} * (1.0 - strip(at).g) : ${float(DAMP.reach)};
  float damp = dampIn(hollow, lane, wet, u_box.x / u_perMeter, raining, float(drop & 255u) / 256.0);
  return damp > float(drop >> 8u & 255u) / 256.0 ? mix(0.35, 1.0, smoothstep(0.05, 0.7, wet)) : 0.0;
}
`;

export const streakVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_from;   // canvas px, and which way
layout(location = 1) in vec4 a_shape;  // length and half width, px, glow, seed
layout(location = 2) in vec4 a_ink;    // color, and what it comes from
uniform sampler2D u_scene;
uniform sampler2D u_ground;
uniform vec2 u_size;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_lamps;
uniform float u_most;          // how much of all of them there is
flat out vec4 v_from;
flat out vec4 v_shape;
flat out vec3 v_ink;
void main() {
  vec2 way = a_from.zw, side = vec2(-way.y, way.x);
  int source = int(a_ink.w + 0.5);
  v_from = a_from;
  v_shape = a_shape;
  v_ink = a_ink.rgb;
  v_shape.z *= u_most * u_lamps;
  if (source == ${Source.lamp}) {
    // It blinks and goes out as the lamp does (streets.ts), in the scene's light there.
    vec3 lit = textureLod(u_scene, vec2(a_from.x, u_size.y * 2.0 - a_from.y) / (u_size * 2.0), 1.5).rgb;
    float light = max(dot(lit, vec3(0.32, 0.55, 0.13)), 0.7 * max(lit.r, max(lit.g, lit.b)));
    v_shape.z *= smoothstep(0.06, 0.22, light);
  } else if (source == ${Source.drawn}) {
    ivec2 at = ivec2(floor((a_from.xy + u_offset) / u_box));
    vec4 pick = texelFetch(u_ground, clamp(at, ivec2(0), textureSize(u_ground, 0) - 1), 0);
    float most = max(pick.r, max(pick.g, pick.b));
    if (most > 0.2) v_ink = pick.rgb / most;
    v_shape.z *= smoothstep(0.2, 0.6, most);
  }
  gl_Position = vec4(-9.0, -9.0, 0.0, 1.0);
  if (v_shape.z < 0.05) return;
  // Every character with its middle in it, and as wide as one at least, moved aside by up to as much.
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float wide = max(1.6 * a_shape.y, 0.0) + 1.1 * dot(abs(side), u_box);
  vec2 to = a_from.xy + way * mix(-0.5 * dot(abs(way), u_box), a_shape.x, q.x) + side * mix(-wide, wide, q.y);
  gl_Position = vec4((to + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const streakFragment = () =>
  letters(
    drawingGlsl +
      placeGlsl +
      wetPlaceGlsl +
      /* glsl */ `
uniform sampler2D u_ground;    // the picks of all that stands still
uniform float u_time;
flat in vec4 v_from;
flat in vec4 v_shape;
flat in vec3 v_ink;
void main() {
  vec2 mid = middle(), way = v_from.zw, off = mid - v_from.xy;
  float along = dot(off, way), aside = dot(off, vec2(-way.y, way.x)), far = along / v_shape.x;
  // One step along it is a row where it is steep, and a column where it is flat; so is a step aside.
  bool steep = abs(way.y) * u_box.y > abs(way.x) * u_box.x;
  float pace = steep ? u_box.x : u_box.y;
  if (far > 1.0 || along < -0.5 * dot(abs(way), u_box)) discard;
  far = max(far, 0.0);
  float water = wetHere(mid);
  if (water <= 0.0) discard;
  bool pool = water > 1.0;
  // Pieces of it, each at a pace of its own; the drops of the rain break them more.
  ivec2 at = site();
  int piece = steep ? at.y : at.x;
  uint own = cellHash(ivec2(piece, int(v_shape.w)));
  int turn = int(floor(u_time * mix(1.1, 4.0, raining) + float(own & 255u) / 256.0));
  uint h = cellHash(ivec2(piece + turn * 7919, int(v_shape.w) + 3001));
  float dice = float(h & 255u) / 255.0, shift = float(h >> 8u & 255u) / 255.0 - 0.5, gap = float(h >> 16u & 255u) / 255.0;
  float wide = max(v_shape.y * (0.6 + 0.4 * far + 0.5 * dice), 0.5 * pace);
  float over = abs(aside - shift * (0.6 * v_shape.y + 0.35 * pace)) / wide;
  if (over > 1.0 || gap < (pool ? 0.03 : 0.07) + 0.45 * far * far + 0.1 * raining) discard;
  float shine = v_shape.z * (pool ? 1.2 : water) * (1.0 - far * far) * (1.0 - 0.65 * over * over) * (0.8 + 0.4 * dice);
  if (shine < 0.1) discard;
  vec4 pick = texelFetch(u_ground, ivec2(gl_FragCoord.xy), 0);
  int code = int(pick.a * 255.0 + 0.5), glyph = code & 127;
  float d = inside(mid);
  // Only the ground's own grain gives way to it: paint, kerbs, iron and names stay.
  bool grain = (glyph == ' ' || glyph == '.' || glyph == ':' || glyph == ''' || glyph == '~' || (glyph == '-' && pool)) && (d <= 0.0 || d > 0.35 * u_box.y || pool);
  vec3 ink = v_ink * min(0.3 + 0.95 * shine, 1.2);
  if (grain) {
    // Bright in the middle, and thinner to its sides and its end.
    uint grit = cellHash(at + ivec2(turn, 911));
    float full = shine * (0.8 + 0.4 * float(grit & 255u) / 255.0);
    int strong = !steep ? (full > 0.6 ? '~' : '-') : abs(way.x) * u_box.x > 0.42 * abs(way.y) * u_box.y ? (way.x * way.y > 0.0 ? '\\' : '/') : full > 0.62 ? '|' : '!';
    glyph = full > 0.4 ? strong : full > 0.2 ? (steep ? ':' : '-') : (grit & 256u) == 0u ? ''' : '.';
    ink = max(ink, 0.8 * pick.rgb);
  } else ink = mix(pick.rgb, max(pick.rgb, v_ink * max(shine, max(pick.r, max(pick.g, pick.b)))), min(0.85, 1.2 * shine));
  o_pick = vec4(ink, float(glyph + 128) / 255.0);
  // Where two cross, the brighter one is seen.
  gl_FragDepth = 1.0 - min(shine, 0.99);
}
`,
  );
