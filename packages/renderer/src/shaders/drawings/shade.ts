/**
 * What whoever moves shades of the ground (drawings/shade.ts), one fragment a character: how much of
 * it lies in what is drawn of someone, swept away from the sun by their height. Blended by MAX, so
 * shadows that meet join up.
 */
import { shownGlsl } from './shown';

/** From how much of a shadow on it a character of the ground is one of the shadow's. */
export const FROM = 0.4;
/** How dark it is at most in one that only dims the ground, as a mapped building's does. */
export const DIM = 0.39;

/**
 * Whether a character of the ground is in a shadow, which goes right up to who casts it. Not where
 * somebody stands: whoever goes by clears those characters as ever, or two drawings would run together.
 */
export const feetGlsl = /* glsl */ `
uniform sampler2D u_shade;
uniform float u_shaded;        // how dark they are, 0-1
// How dark it is there, 0-1, whoever stands on it: by night the three colors are of different lamps.
float shadeOn(ivec2 at) { return min(dot(texelFetch(u_shade, at, 0).rgb, vec3(1.0)) * u_shaded, 1.0); }
bool inShade(ivec2 at) { return shadeOn(at) > ${FROM} && texelFetch(u_shade, at, 0).a < 0.5; }
`;

export const shadeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec2 a_at;     // its middle, in characters
layout(location = 1) in vec4 a_reach;  // how far it goes along and across, from there
layout(location = 2) in vec3 a_high;   // from how high to how high it is, m; and its Flag if it is a whole one, or -1
uniform vec2 u_slots;
uniform sampler2D u_subClass;
uniform float u_perMeter;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_fall;                   // how far a shadow falls to a m of height, in characters
flat out vec2 v_from;                  // where the shadow starts
flat out mat2 v_own;                   // characters to its own two ways, each -1 to 1
flat out vec2 v_sweep;                 // how far it falls, in those
flat out float v_stands;               // 1 on the ground, 0 in the air
flat out float v_most;                 // how dark it is at most
${shownGlsl}
void main() {
  vec2 reach = abs(a_reach.xy) + abs(a_reach.zw), fall = u_fall * (a_high.y - a_high.x);
  v_from = a_at + u_fall * a_high.x;
  v_own = inverse(mat2(a_reach.xy, a_reach.zw));
  v_sweep = v_own * fall;
  v_stands = a_high.x > 0.0 ? 0.0 : 1.0;
  vec2 low = floor(v_from + min(fall, vec2(0.0)) - reach), high = ceil(v_from + max(fall, vec2(0.0)) + reach);
  int flags = int(a_high.z);
  v_most = flags < 0 ? ${DIM} : 1.0;
  // Nobody sees who is under a tree or a roof, and a shadow with nobody there looks like a fault.
  bool gone = flags > 0 && covered(a_at * u_box - u_offset, flags);
  gl_Position = gone ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(mix(low, high, vec2(gl_VertexID & 1, gl_VertexID >> 1)) / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** How many of twelve parts of a character lie in what is swept (x), and how many right under who casts it (y). */
export const sweptGlsl = /* glsl */ `ivec2 swept() {
  // Nothing divides by zero: a shadow that falls right along one of its ways never leaves it.
  vec2 sweep = mix(v_sweep, vec2(1e-4), lessThan(abs(v_sweep), vec2(1e-4)));
  int inside = 0, under = 0;
  for (int i = 0; i < 12; i++) {
    vec2 at = v_own * (floor(gl_FragCoord.xy) + (vec2(i % 3, i / 3) + 0.5) / vec2(3.0, 4.0) - v_from);
    // Between which parts of the fall it is over this place, both ways.
    vec2 one = (at - 1.0) / sweep, other = (at + 1.0) / sweep;
    vec2 first = min(one, other), last = max(one, other);
    if (max(max(first.x, first.y), 0.0) <= min(min(last.x, last.y), 1.0)) inside++;
    if (all(lessThan(abs(at), vec2(1.0)))) under++;
  }
  return ivec2(inside, under);
}
`;

export const shadeFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
flat in vec2 v_from;
flat in mat2 v_own;
flat in vec2 v_sweep;
flat in float v_stands;
flat in float v_most;
out vec4 o_shade;
${sweptGlsl}void main() {
  ivec2 parts = swept();
  if (parts.x == 0) discard;
  // How much of it is shaded, and how much is right under who casts it.
  o_shade = vec4(min(float(parts.x) / 12.0, v_most), 0.0, 0.0, float(parts.y) * v_stands / 12.0);
}
`;
