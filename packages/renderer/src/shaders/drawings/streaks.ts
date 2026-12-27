/**
 * The night's lights in the wet ground (drawings/streaks.ts): each streak (life/streaks.ts) is a
 * quad over the characters it may reach, and each character there is one of its light or none. It
 * comes in short pieces of its own width, one to a row or column, that shift, break and come back,
 * as light does on water; whole in a puddle, thin on a film that dries, and gone where the ground is
 * dry. A character that says something, as a kerb or paint, stays and only takes on the color.
 */
import { Source } from '../../life/streaks';
import { drawingGlsl, letters } from '../drawings';
import { floodedGlsl, Ground, placeGlsl } from './streets';
import { waterGlsl } from './wet';

/** How wet a place is, for whoever shows it: needs `placeGlsl`, and `wetPlaceUniforms`. */
export const wetPlaceGlsl = /* glsl */ `
uniform float u_rain;          // 0-1: how hard it rains, and how wet the streets are
uniform float u_wet;
${floodedGlsl}${waterGlsl}
// How much a film shows of a light: less and less as it dries.
float thinly() { return mix(0.35, 1.0, smoothstep(0.05, 0.7, soaking)); }
float edge = 0.0;              // how far inside a street the place is that wetHere was asked for, px
// Whether water stands here (above 1), and else how much of a film there is, 0-1; none on a roof, nor
// where it sinks in.
float wetHere(vec2 at) {
  int made = madeAt(at);
  edge = inside(at);
  if (made == ${Ground.none}) return 0.0;
  float flood = floodOn(at, made, edge);
  if (flood > 0.0) return 1.0 + flood;
  if (edge <= 0.0 && !pavedAt(made)) return 0.0;
  vec2 water = waterAt(at, metersAt(at), edge);
  return water.x > 0.0 ? 1.0 + water.x : water.y * thinly();
}
`;
/** Whether one step along a streak is a row of characters or a column, and how large one aside is. */
const paceGlsl = /* glsl */ `
bool isSteep(vec2 way) { return abs(way.y) * u_box.x >= abs(way.x) * u_box.y; }
// How far aside of its middle it is seen at most, for a streak half_ px to each side.
float spreads(float half_, float pace) { return max(1.5 * half_, 0.5 * pace) + 0.3 * half_ + 0.18 * pace; }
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
${paceGlsl}flat out vec4 v_from;
flat out vec4 v_shape;
flat out vec3 v_ink;
flat out float v_beam;          // 1 where it is a vehicle's own, whose tires run right under it
void main() {
  vec2 way = a_from.zw, side = vec2(-way.y, way.x);
  int source = int(a_ink.w + 0.5);
  v_beam = source == ${Source.beam} ? 1.0 : 0.0;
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
    // The brightest of the characters over its foot, which are its lights; as it is beside the view.
    ivec2 at = ivec2(floor((a_from.xy + u_offset) / u_box)), all = textureSize(u_ground, 0);
    if (all == max(all, at + 2) && at == max(at, ivec2(1, 2))) {
      float most = 0.0;
      for (int i = 0; i < 9; i++) {
        vec3 one = texelFetch(u_ground, at + ivec2(i % 3 - 1, -i / 3), 0).rgb;
        float bright = max(one.r, max(one.g, one.b));
        if (bright > most) { most = bright; v_ink = one / bright; }
      }
      v_shape.z *= smoothstep(0.2, 0.6, most);
    }
  }
  gl_Position = vec4(-9.0, -9.0, 0.0, 1.0);
  if (v_shape.z < 0.05) return;
  // Every character with its middle in it.
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  float wide = spreads(a_shape.y, isSteep(way) ? u_box.x : u_box.y);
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
${paceGlsl}
flat in vec4 v_from;
flat in vec4 v_shape;
flat in vec3 v_ink;
flat in float v_beam;
void main() {
  vec2 mid = middle(), way = v_from.zw, off = mid - v_from.xy;
  float along = dot(off, way), aside = dot(off, vec2(-way.y, way.x)), far = along / v_shape.x;
  // One step along it is a row where it is steep, and a column where it is flat; so is a step aside.
  bool steep = isSteep(way);
  float pace = steep ? u_box.x : u_box.y;
  if (far > 1.0 || along < -0.5 * dot(abs(way), u_box)) discard;
  far = max(far, 0.0);
  // Pieces of it, each at a pace of its own; in the rain more and more of them take a faster one.
  ivec2 at = site();
  int piece = steep ? at.y : at.x;
  uint own = cellHash(ivec2(piece, int(v_shape.w)));
  float hard = max(u_rain, showerAt(v_from.xy));
  int turn = int(floor(u_time * (float(own >> 8u & 255u) / 256.0 < hard ? 4.0 : 1.1) + float(own & 255u) / 256.0));
  uint h = cellHash(ivec2(piece + turn * 7919, int(v_shape.w) + 3001));
  float dice = float(h & 255u) / 255.0, shift = float(h >> 8u & 255u) / 255.0 - 0.5, gap = float(h >> 16u & 255u) / 255.0;
  float wide = max(v_shape.y * (0.6 + 0.4 * far + 0.5 * dice), 0.5 * pace);
  float over = abs(aside - shift * (0.6 * v_shape.y + 0.35 * pace)) / wide;
  if (over > 1.0) discard;
  float water = wetHere(mid);
  // Lamps shine along the tracks that their own tires dry: there it is fainter, but not cut.
  if (water == 0.0) water = 0.6 * v_beam * untracked * thinly();
  bool pool = water > 1.0;
  if (water <= 0.0 || gap < (pool ? 0.03 : 0.07) + 0.45 * far * far + 0.1 * hard) discard;
  float shine = v_shape.z * (pool ? 1.2 : water) * (1.0 - far * far) * (1.0 - 0.65 * over * over) * (0.8 + 0.4 * dice);
  if (shine < 0.1) discard;
  vec4 pick = texelFetch(u_ground, ivec2(gl_FragCoord.xy), 0);
  int glyph = int(pick.a * 255.0 + 0.5) & 127;
  float most = max(pick.r, max(pick.g, pick.b));
  // The gaps of a crossing are left on purpose, and black (streets.ts).
  if (glyph == ' ' && most == 0.0) discard;
  // Only the ground's own grain gives way to it: paint, kerbs, iron and names stay.
  bool grain = glyph == ' ' || glyph == '.' || glyph == ':' || glyph == ''' || glyph == '~' || (pool && glyph == '-' && edge > 1.5 * u_box.y);
  vec3 ink = v_ink * min(0.3 + 0.95 * shine, 1.2);
  if (grain) {
    // Bright in the middle, and thinner to its sides and its end.
    uint grit = cellHash(at + ivec2(turn, 911));
    float full = shine * (0.8 + 0.4 * float(grit & 255u) / 255.0);
    vec2 crossed = abs(way.yx) * u_box;
    float slope = min(crossed.x, crossed.y) / max(crossed.x, crossed.y);
    int strong = slope > (steep ? 0.5 : 0.42) ? (way.x * way.y > 0.0 ? '\\' : '/') : steep ? (full > 0.62 ? '|' : '!') : full > 0.6 ? '~' : '-';
    glyph = full > 0.4 ? strong : full > 0.2 ? (steep || slope > 0.42 ? ':' : '-') : (grit & 256u) == 0u ? ''' : '.';
    // The stronger it is the less is seen of the ground's own color, or red turns pink on a lit street.
    ink = max(ink, mix(0.8, 0.25, min(1.2 * shine, 1.0)) * pick.rgb);
  } else ink = mix(pick.rgb, max(pick.rgb, v_ink * max(shine, most)), min(0.85, 1.2 * shine));
  o_pick = vec4(ink, float(glyph + 128) / 255.0);
  // Where two cross, the brighter one is seen.
  gl_FragDepth = 1.0 - min(shine, 0.99);
}
`,
  );
