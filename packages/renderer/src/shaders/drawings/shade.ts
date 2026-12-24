/**
 * What whoever moves shades of the ground (drawings/shade.ts), one fragment a character: how much of
 * it lies in what is drawn of someone, swept away from the sun by their height. Blended by MAX, so
 * shadows that meet join up.
 */
/** From how much of a shadow on it a character of the ground is one of the shadow's. */
export const FROM = 0.4;

/** Whether a character of the ground is in a shadow, which goes right up to who casts it. */
export const feetGlsl = /* glsl */ `
uniform sampler2D u_shade;
uniform float u_shaded;        // how dark they are, 0-1
bool inShade(ivec2 at) { return texelFetch(u_shade, at, 0).r * u_shaded > ${FROM}; }
`;

export const shadeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 a_at;     // its middle, in characters
layout(location = 1) in vec4 a_reach;  // how far it goes along and across, from there
layout(location = 2) in vec2 a_high;   // from how high to how high it is, m
uniform vec2 u_slots;
uniform vec2 u_fall;                   // how far a shadow falls to a m of height, in characters
flat out vec2 v_from;                  // where the shadow starts
flat out mat2 v_own;                   // characters to its own two ways, each -1 to 1
flat out vec2 v_sweep;                 // how far it falls, in those
void main() {
  vec2 reach = abs(a_reach.xy) + abs(a_reach.zw), fall = u_fall * (a_high.y - a_high.x);
  v_from = a_at + u_fall * a_high.x;
  v_own = inverse(mat2(a_reach.xy, a_reach.zw));
  v_sweep = v_own * fall;
  vec2 low = floor(v_from + min(fall, vec2(0.0)) - reach), high = ceil(v_from + max(fall, vec2(0.0)) + reach);
  gl_Position = vec4(mix(low, high, vec2(gl_VertexID & 1, gl_VertexID >> 1)) / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const shadeFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
flat in vec2 v_from;
flat in mat2 v_own;
flat in vec2 v_sweep;
out vec4 o_shade;
void main() {
  // Nothing divides by zero: a shadow that falls right along one of its ways never leaves it.
  vec2 sweep = mix(v_sweep, vec2(1e-4), lessThan(abs(v_sweep), vec2(1e-4)));
  int inside = 0;
  for (int i = 0; i < 12; i++) {
    vec2 at = v_own * (floor(gl_FragCoord.xy) + (vec2(i % 3, i / 3) + 0.5) / vec2(3.0, 4.0) - v_from);
    // Between which parts of the fall it is over this place, both ways.
    vec2 one = (at - 1.0) / sweep, other = (at + 1.0) / sweep;
    vec2 first = min(one, other), last = max(one, other);
    if (max(max(first.x, first.y), 0.0) <= min(min(last.x, last.y), 1.0)) inside++;
  }
  if (inside == 0) discard;
  o_shade = vec4(float(inside) / 12.0);
}
`;
