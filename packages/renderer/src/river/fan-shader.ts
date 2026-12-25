/**
 * The mud that a creek brings into a river (river/fans.ts), as the rivers' own is drawn (silt/shader.ts):
 * a texel to a character, in red how brown the water is and in green whether foam lies on it. Its edge
 * is a seam that curls and drifts along with the river.
 */
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { streakVertex } from './current';

/** It is drawn along the river's ways, as the streaks are. */
export const fanVertex = streakVertex;

export const FAN = {
  /** How wide it is at the mouth, m, and which part of the river it takes in the end. */
  mouth: 5,
  spreads: 0.58,
  /** From one curl of its edge to the next, m, how far they stick out, and how fast they go by, m/s. */
  curls: 13,
  out: 0.15,
  pace: 0.5,
  /** Its streaks: how long and how wide, m, and how fast, m/s. */
  streaks: [17, 2.2, 0.9],
  /** For how far foam lies along its edge, m. */
  foam: 30,
} as const;

export const fanFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
uniform ivec2 u_base;          // which character on the ground the first one is
uniform vec2 u_wide;           // how much ground a character covers, m
uniform float u_time;
in vec4 v_way;                 // how far from the mouth, and how far over from the creek's bank, m; how wide the river is
in vec4 v_flow;                // how far it has opened, m; how much mud it has; on which side; which creek
out vec2 o_mud;
${cellHashGlsl}
float noise(vec2 at, int seed) {
  ivec2 i = ivec2(floor(at)) + seed;
  vec2 f = fract(at);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = cornerHash(ivec4(i.x, i.x + 1, i.x, i.x + 1) & 4095, ivec4(i.y, i.y, i.y + 1, i.y + 1) & 4095);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
void main() {
  float s = v_way.x, over = v_way.y, wide = max(v_way.z, 1.0), front = v_flow.x, strong = v_flow.y;
  int seed = int(v_flow.w + 0.5);
  // Up the river it only rounds the corner of the mouth.
  float t = max(s, 0.0) / max(front, 1.0), size = max(u_wide.x, 0.7);
  float reach = mix(min(${float(FAN.mouth)}, 0.8 * wide), ${float(FAN.spreads)} * wide, sqrt(min(t, 1.0)) * min(1.0, front / 60.0));
  if (s < 0.0) reach *= sqrt(max(0.0, 1.0 - s * s / 49.0));
  float curl = (s - ${float(FAN.pace)} * u_time) / ${float(FAN.curls)};
  reach += ${float(FAN.out)} * min(wide, 30.0) * min(1.0, 0.25 + 2.0 * t) * (0.6 * sin(6.2831853 * (curl + 0.5 * over / wide)) + 1.4 * (noise(vec2(2.2 * curl, 0.5), seed) - 0.5));
  float in_ = reach - over;
  if (t > 1.0 || in_ < 0.0) { o_mud = vec2(0.0); return; }
  if (s < ${float(FAN.foam)} * strong && in_ < 0.9 * max(size, u_wide.y * 0.6) && noise(vec2(5.0 * curl, 9.5), seed) > 0.45 + 0.4 * max(s, 0.0) / ${float(FAN.foam)}) { o_mud = vec2(0.15, 1.0); return; }
  // Thickest at the mouth and along its edge, where it has not mixed yet, and gone at its end.
  float mud = strong * (1.0 - smoothstep(0.35, 1.0, t)) * mix(1.0, 0.8, smoothstep(0.0, 0.5, in_ / wide));
  if (mud < 0.03) { o_mud = vec2(0.0); return; }
  vec2 streak = vec2((s - ${float(FAN.streaks[2])} * u_time) / ${float(FAN.streaks[0])}, over / ${float(FAN.streaks[1])}) / max(1.0, exp2(ceil(log2(size))));
  float grain = 0.7 * noise(streak, 23 + seed) + 0.3 * float(cellHash((u_base + ivec2(gl_FragCoord.xy)) & 4095) & 255u) / 255.0;
  o_mud = grain > 0.12 + 1.15 * mud ? vec2(0.0) : vec2(0.15 + 0.85 * mud, 0.0);
}
`;
