/**
 * How muddy the rivers are, drawn along their middle lines into a texture with a texel to a character:
 * in red how brown it is, 0 where it is clear, and in green whether foam lies there. What draws the
 * water reads it (life/river-look.ts `muddyGlsl`), so that a bridge, a tree or a boat stays over it.
 *
 * Muddy water comes in streaks at first, and down the middle of the river, where it runs fastest. Where
 * a muddy creek meets clear water it stays on its own side, along a seam that curls ever wider: over
 * some seven widths of the river it comes to reach across, and after fifteen both are one.
 */
import { cellHashGlsl } from '../shaders/hash';
import { MUD } from './flow';

/** A record a stretch between two points: its ends, widths, waters and what ran into it. */
export const SILT_STRIDE = 16;
/** So many falls of rain at once; more run into each other (flow.ts `fallsAt`). */
export const FALLS = 3;
/** High water stands so far over the banks, m, and is as muddy as the river there. */
const BANKS = 60;
/** How the seam runs, in widths of the river. */
const SEAM = {
  /** Where the muddy side reaches the far bank, and from where to where the two mix. */
  across: 7.4,
  mixes: [2, 15],
  /** How far the curls stick out, at first and by the third width; how long they are, and get. */
  curls: [0.03, 0.13],
  long: [0.6, 0.25],
  /** They lean forward, and so many pass by in a second. */
  leans: 0.8,
  pace: 0.03,
  /** Foam stays on it for so long. */
  foam: 3,
} as const;
/** The streaks: how long and how wide, m, and how fast they go by, m/s. */
const STREAKS = { long: 26, wide: 3.2, pace: 1.6 } as const;
/** Over so many m the last of a river fades, where the map knows no more of it. */
const FADE = 500;

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

const uniforms = /* glsl */ `
uniform vec2 u_box;            // a character's box, canvas px
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_perMeter;      // canvas px in a meter
`;

export const siltVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_ends;   // from where to where, in the lines' own steps
layout(location = 1) in vec4 a_wide;   // half the width there, m, and how far down its reach that is
layout(location = 2) in vec4 a_own;    // its own water (from, part), and how far on it ends, m
layout(location = 3) in vec4 a_joins;  // what ran into it: from, part, the share (its sign the bank), since
${uniforms}
uniform vec2 u_here;           // the screen's middle in those steps, and where that is on the canvas
uniform vec2 u_middle;
uniform vec2 u_perStep;
flat out vec4 v_ends;
flat out vec4 v_wide;
flat out vec4 v_own;
flat out vec4 v_joins;
void main() {
  vec2 a = u_middle + (a_ends.xy - u_here) * u_perStep, b = u_middle + (a_ends.zw - u_here) * u_perStep;
  float span = length(b - a), past = (max(a_wide.x, a_wide.y) + ${float(BANKS)}) * u_perMeter + 2.0 * length(u_box);
  vec2 dir = span > 0.0 ? (b - a) / span : vec2(1.0, 0.0);
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 p = a + dir * mix(-past, span + past, q.x) + vec2(-dir.y, dir.x) * mix(-past, past, q.y);
  v_ends = vec4(a, b);
  v_wide = a_wide;
  v_own = a_own;
  v_joins = a_joins;
  gl_Position = vec4((p + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const siltFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
${uniforms}
uniform ivec2 u_base;          // which character on the ground the first one is
uniform float u_time;
uniform float u_way;           // how far the city is from the mountain, m
uniform vec2 u_falls[${FALLS}]; // s since it began to rain up there, and since that was over
flat in vec4 v_ends;
flat in vec4 v_wide;
flat in vec4 v_own;
flat in vec4 v_joins;
out vec2 o_mud;
${cellHashGlsl}
float noise(vec2 at, int seed) {
  ivec2 i = ivec2(floor(at)) + seed;
  vec2 f = fract(at);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = cornerHash(ivec4(i.x, i.x + 1, i.x, i.x + 1) & 4095, ivec4(i.y, i.y, i.y + 1, i.y + 1) & 4095);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
// How muddy water is that has come so far: flow.ts mudAt.
float mudAt(float from) {
  float lag = min(${float(MUD.most)}, ${float(MUD.way)} * pow(max(from, 0.0) / u_way, ${float(MUD.slows)})), most = 0.0;
  for (int i = 0; i < ${FALLS}; i++)
    most = max(most, smoothstep(0.0, ${float(MUD.turns)}, u_falls[i].x - ${float(MUD.onset)} - lag) * (1.0 - smoothstep(0.0, ${float(MUD.settles)}, u_falls[i].y - lag)));
  return most;
}
void main() {
  vec2 a = v_ends.xy, b = v_ends.zw;
  vec2 p = floor(gl_FragCoord.xy) * u_box - u_offset + 0.5 * u_box - a;
  float span = max(length(b - a), 0.001);
  vec2 dir = (b - a) / span;
  // Along it, and across it to the right, m.
  float x = dot(p, dir), y = dot(p, vec2(-dir.y, dir.x)) / u_perMeter, t = clamp(x / span, 0.0, 1.0);
  float off = length(vec2((x - t * span) / u_perMeter, y)), reach = mix(v_wide.x, v_wide.y, t);
  // The river that a place is in goes before those whose high water would reach it.
  float over = off - reach, near = over <= 0.0 ? 0.5 * off / reach : 0.5 + 0.5 * over / (${float(BANKS)} + 2.0 * length(u_box) / u_perMeter);
  // Past its end it only fills the joint with the next stretch, or its own mouth.
  float past = max(-x, x - span) / u_perMeter;
  if (near >= 1.0 || past > reach + 4.0) discard;
  gl_FragDepth = near;
  float s = mix(v_wide.z, v_wide.w, t), wide = 2.0 * reach, side = clamp(y / reach, -1.0, 1.0);
  float own = v_own.y > 0.0 ? v_own.y * mudAt(v_own.x + s) : 0.0;
  // A character's size on the ground, in steps: what goes by must not jump while the map zooms.
  float size = exp2(ceil(log2(max(u_box.x / u_perMeter, 1.0))));
  float mud = own, banks = side * side, foam = 0.0;
  if (v_joins.y > 0.0) {
    float joined = v_joins.y * mudAt(v_joins.x + s), share = abs(v_joins.z), on = (v_joins.w + s) / wide;
    float all = max(own, joined * sqrt(share));   // @atlas/shared mixedPart
    // From the bank it came in at, 0-1.
    float c = 0.5 - 0.5 * sign(v_joins.z) * side, seam = mix(share, 1.1, min(1.0, on / ${float(SEAM.across)}));
    // None of it goes up the clear river, but for the corner of the mouth.
    if (v_joins.w + s <= 0.0) seam *= max(0.0, 1.0 - past / reach);
    float curl = log(1.0 + on * ${float(SEAM.long[1] / SEAM.long[0])}) / ${float(SEAM.long[1])} + ${float(SEAM.leans)} * (c - seam) - ${float(SEAM.pace)} * u_time;
    seam += mix(${SEAM.curls.map(float).join(', ')}, min(1.0, on / 3.0)) * (0.65 * sin(6.2831853 * curl) + 1.2 * (noise(vec2(2.3 * curl, 3.0), 7) - 0.5));
    float mixes = smoothstep(${SEAM.mixes.map(float).join(', ')}, on);
    mud = mix(c < seam ? joined : own, all, mixes);
    banks = mix(c < seam ? 0.0 : banks, banks, mixes);
    // A line of it, one character thick and broken.
    float half_ = 0.5 * (abs(dir.y) * u_box.x + abs(dir.x) * u_box.y) / u_perMeter;
    if (on < ${float(SEAM.foam)} && joined - own > 0.3 && abs(c - seam) * wide < max(0.6, half_))
      foam = step(0.25 + 0.6 * on / ${float(SEAM.foam)}, noise(vec2(4.0 * curl, 0.5), 91));
  }
  mud *= smoothstep(0.0, ${float(FADE)}, v_own.z - s);
  if (foam > 0.0) { o_mud = vec2(0.15, 1.0); return; }
  if (mud < 0.02) { o_mud = vec2(0.0); return; }
  vec2 streak = vec2((s - ${float(STREAKS.pace)} * u_time) / ${float(STREAKS.long)}, y / ${float(STREAKS.wide)}) / size;
  ivec2 site = (u_base + ivec2(gl_FragCoord.xy)) & 4095;
  float grain = 0.75 * noise(streak, 23) + 0.25 * float(cellHash(site) & 255u) / 255.0;
  if (grain > 0.1 + 1.1 * mud - 0.4 * banks * (1.0 - mud)) { o_mud = vec2(0.0); return; }
  o_mud = vec2(0.15 + 0.85 * mud, 0.0);
}
`;
