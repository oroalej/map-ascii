/**
 * What is laid along a road (grounds/ribbon.ts): every character over it knows how far along it is and
 * how far to the side, so that joints, trenches and curbs run with it round every bend.
 */
import { SHADOW } from '../../glyphs/select';
import { drawingGlsl } from '../drawings';
import { floodedGlsl, Ground, placeGlsl, UNDER } from '../drawings/streets';
import { float } from '../float';

/** Where each of a ribbon's numbers goes: its place, m; along and aside, m; the room to its left and right, m. */
export const RIBBON = { at: 0, way: 1, room: 2 } as const;

export const ribbonVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = ${RIBBON.at}) in vec2 a_at;
layout(location = ${RIBBON.way}) in vec2 a_way;
layout(location = ${RIBBON.room}) in vec2 a_room;
uniform vec2 u_ground;         // where the corner of the cells is on the ground, m
uniform vec2 u_meterStep;
uniform vec2 u_cell;
uniform vec2 u_shift;
uniform vec2 u_offset;
uniform vec2 u_box;
uniform vec2 u_slots;
out vec2 v_way;
flat out vec2 v_room;
void main() {
  v_way = a_way;
  v_room = a_room;
  vec2 px = (a_at - u_ground) / u_meterStep * u_cell - u_shift;
  gl_Position = vec4((px + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** Before `main`. */
export const ribbonGlsl = /* glsl */ `${drawingGlsl}${placeGlsl}${floodedGlsl}
in vec2 v_way;                 // m along the road and to its right
flat in vec2 v_room;
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is (drawings/shade.ts)
uniform float u_wet;           // 0-1: how wet the streets are
float diceOf(uint hash, int from) { return float(hash >> uint(from) & 255u) / 256.0; }
// Which way is to the right of the road, and along it, on the screen; and what a character covers of both, m.
vec2 right_, on_;
vec2 reach;
void lie() {
  vec2 x = vec2(dFdx(v_way.y), dFdy(v_way.y)) / u_box;
  right_ = x / max(length(x), 1e-6);
  on_ = vec2(right_.y, -right_.x);
  reach = vec2(dot(abs(on_), u_box), dot(abs(right_), u_box)) / u_perMeter;
}
// The character of a line that runs along it, so far to its right, or of one across it; or -1.
int alongAt(float aside) { return stroke((v_way.y - aside) * u_perMeter, right_); }
int acrossAt(float along) { return stroke((v_way.x - along) * u_perMeter, on_); }
// The nearest one of those that are so far apart.
float nearest(float at, float pitch) { return (floor(at / pitch) + 0.5) * pitch; }
float sunAt(vec2 mid) {
  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  return u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
}
vec3 sunned(vec3 ink, float sun, float gain) {
  return mix(quiet(ink, gain), ink * min(1.35, 1.0 / max(ink.r, max(ink.g, ink.b))), sun);
}
// Whether something that lies on the ground is seen there: not under a roof, a tree's own spot or the water.
bool bare(int made) { return made != ${Ground.none} && made != ${Ground.water}; }
`;
/** At the start of `main`. */
export const laidGlsl = /* glsl */ `  vec2 mid = middle();
  int made = madeAt(mid);
  if (!bare(made)) discard;
  look(mid);
  float d = inside(mid);
  if (floodOn(mid, made, d) > ${float(UNDER.shore)}) discard;
  lie();
  uint hash = cellHash(site() + 4400);
  float dice = diceOf(hash, 0), tone = 0.86 + 0.28 * diceOf(hash, 8), other = diceOf(hash, 16), wide = u_box.x / u_perMeter;
  float sun = sunAt(mid);
`;
