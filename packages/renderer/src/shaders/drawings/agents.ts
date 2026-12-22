/**
 * Whoever moves, in characters (drawings/agents.ts): each is a quad of whole characters, which takes
 * its drawing out of `u_stamps` (drawings/stamps.ts) and colors it by what each character is.
 */
import { MAX_CLASSES } from '../../classes';
import { Role } from '../../drawings/stamps';
import { SUB } from '../../glyphs/select';
import { CellBit } from '../../life/config';
import { BRAKE_COLOR } from '../../life/lamps';
import { TURN_SIGNAL_COLOR } from '../../life/turn-signals';
import { drawingGlsl } from '../drawings';
import { ambientGlsl } from '../glyph';

/** What `a_look`'s last number says, over the kinds of ground it goes on (config.ts `CellBit`). */
export const Flag = {
  /** It stands on one spot, and is all there while that spot shows. */
  upright: 1 << 7,
  held: 1 << 8,
  off: 1 << 9,
  brake: 1 << 10,
  left: 1 << 11,
  right: 1 << 12,
  candle: 1 << 13,
  /** The color of its beacon's two halves, two bits each: dark, red, blue or white. */
  beacon: 14,
} as const;

const vec = (color: readonly number[]) => `vec3(${color.map((c) => c.toFixed(3)).join(', ')})`;
const bits = CellBit.vehicle | CellBit.person | CellBit.boat | CellBit.bird | CellBit.train;

/** Whether whoever goes on these kinds of ground may be seen on what is there. */
const shownGlsl = /* glsl */ `
uniform int u_bits[${MAX_CLASSES}];
uniform sampler2D u_subAttr;
bool shown(ivec2 at, int bits) {
  if ((bits & ${CellBit.bird}) != 0) return true;
  int cls = int(texelFetch(u_subClass, at, 0).r * 255.0 + 0.5);
  return (u_bits[cls] & bits) != 0 || ((bits & ${CellBit.person}) != 0 &&
    (u_bits[cls] & ${CellBit.grounds}) != 0 && texelFetch(u_subAttr, at, 0).r == 0.0);
}
`;
const subAt = (at: string) =>
  `clamp(ivec2((${at} + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_subClass, 0) - 1)`;

export const agentVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_place;  // the character of its top left, and where it stands, canvas px
layout(location = 1) in vec4 a_stamp;  // where its drawing is in u_stamps, and how large
layout(location = 2) in vec3 a_look;   // its paint, its second color, and Flag
uniform sampler2D u_subClass;
uniform vec2 u_slots;
uniform vec2 u_shift;
uniform vec2 u_cell;
flat out ivec2 v_from;
flat out vec3 v_paint;
flat out vec3 v_accent;
flat out int v_flags;
${shownGlsl}
vec3 unpacked(float color) {
  int c = int(color);
  return vec3(c >> 16, (c >> 8) & 255, c & 255) / 255.0;
}
void main() {
  v_from = ivec2(a_stamp.xy) - ivec2(a_place.xy);
  v_paint = unpacked(a_look.x);
  v_accent = unpacked(a_look.y);
  v_flags = int(a_look.z);
  bool gone = (v_flags & ${Flag.upright}) != 0 && !shown(${subAt('a_place.zw')}, v_flags & ${bits});
  vec2 at = a_place.xy + vec2(gl_VertexID & 1, gl_VertexID >> 1) * a_stamp.zw;
  gl_Position = gone ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const agentFragment = () => /* glsl */ `${drawingGlsl}
uniform sampler2D u_stamps;
uniform bool u_clear;          // clear the ground around them; the drawings themselves come after
uniform float u_daylight;
uniform vec3 u_noonLift;
// Clouds and the moon's phase pass over them unnoticed.
const float cloudShade = 1.0;
const float u_moon = 0.5;
flat in ivec2 v_from;
flat in vec3 v_paint;
flat in vec3 v_accent;
flat in int v_flags;
${shownGlsl}
${ambientGlsl}
vec3 beacon(int color) {
  return color == 0 ? v_accent * 0.4 : color == 1 ? vec3(1.0, 0.25, 0.2) : color == 2 ? vec3(0.35, 0.5, 1.0) : vec3(1.0);
}
void main() {
  vec2 drawn = texelFetch(u_stamps, ivec2(gl_FragCoord.xy) + v_from, 0).rg * 255.0 + 0.5;
  int role = int(drawn.g);
  if (role == ${Role.none} || (role == ${Role.clear}) != u_clear) discard;
  vec4 seen = sceneAt(middle(), 3.0);
  if (sparked(seen)) discard;
  if ((v_flags & ${Flag.upright}) == 0 && !shown(${subAt('middle()')}, v_flags & ${bits})) discard;
  float night = darkness();
  bool lit = (v_flags & ${Flag.off}) == 0;
  vec3 color = v_paint, glow = vec3(0.0);
  if (role == ${Role.roof}) color *= 0.86;
  else if (role == ${Role.glass}) color = vec3(0.45, 0.76, 0.95);
  else if (role == ${Role.trim}) color = mix(color, vec3(0.5, 0.52, 0.56), 0.7);
  else if (role == ${Role.accent}) color = v_accent;
  else if (role == ${Role.wheel}) color = vec3(0.5, 0.52, 0.58);
  else if (role == ${Role.skin}) color = vec3(0.96, 0.78, 0.6);
  else if (role == ${Role.legs}) color = vec3(0.5, 0.58, 0.78);
  else if (role == ${Role.pale}) color = vec3(0.9, 0.93, 0.9);
  else if (role == ${Role.beak}) color = vec3(1.0, 0.74, 0.25);
  else if (role >= ${Role.beacon}) glow = color = beacon((v_flags >> (${Flag.beacon} + 2 * (role - ${Role.beacon}))) & 3);
  else if (role >= ${Role.head}) {
    // Lamps: white ahead, red behind, brighter as it brakes, and amber on the side it turns to.
    bool front = role < ${Role.tail};
    int side = (role - ${Role.head}) & 1;
    color = front ? vec3(1.0, 0.95, 0.74) : vec3(0.95, 0.24, 0.18);
    if (lit) glow = color * night;
    color = mix(v_paint, color, 0.55);
    if (!front && (v_flags & ${Flag.brake}) != 0) glow = mix(${vec(BRAKE_COLOR.day)}, ${vec(BRAKE_COLOR.night)}, night);
    if ((v_flags & (side == 0 ? ${Flag.left} : ${Flag.right})) != 0) glow = ${vec(TURN_SIGNAL_COLOR)};
  }
  // At night whatever light falls on the ground there falls on it too, and it never goes black.
  float pool = night * smoothstep(0.06, 0.4, lightOf(seen.rgb));
  vec3 ink = max(mix(daylit(color), color, pool), color * vec3(0.72, 0.74, 0.82));
  if ((v_flags & ${Flag.candle}) != 0) ink = max(ink, color * mix(vec3(0.7), vec3(1.0, 0.8, 0.5), night));
  seen.a = (v_flags & ${Flag.held}) != 0 ? 1.0 : 0.0;
  put(int(drawn.r), max(ink, glow), seen);
}
`;
