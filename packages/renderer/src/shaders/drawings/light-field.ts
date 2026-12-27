/**
 * How much light comes to each character of the ground by night (drawings/light-field.ts): a quad a light,
 * added up. Red is what comes there, green what would if no house stood in its way. `shadeGlsl` is the rule
 * that all shadows by night go by, `darkOf` in life/lamp-shadows.ts for shaders.
 */
import { SUB } from '../../glyphs/select';
import { RULE } from '../../life/lamp-shadows';
import { drawingGlsl } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { walledGlsl } from './headlights';

/** Which houses stop a light: none, all but its own, or all. */
export const Walls = { none: 0, others: 1, all: 2 } as const;
/** How much of the light on a stage counts as a lamp's. */
const STAGE = 0.8;
/** The most light that a texel holds, where a street of shops and a lamp at full is 1 each. */
const HOLDS = 3;
/** So many looks for a house in its way, and how much higher than the ray it has to be, m. */
const LOOKS = { count: 12, slack: 0.4 } as const;

const fallsGlsl = /* glsl */ `
// What is left of a light so far off, of how far it reaches.
float fallsOff(float far, bool round) { return pow(max(1.0 - far, 0.0), round ? ${float(RULE.falls.round)} : ${float(RULE.falls.beam)}); }
`;
/** Needs `u_field`. */
export const shadeGlsl = /* glsl */ `${fallsGlsl}uniform sampler2D u_field;             // the light there (light-field.ts)
// All of it that comes to a character, and all that would without a house in its way.
vec2 fieldAt(ivec2 at) { return texelFetch(u_field, at, 0).rg * ${float(HOLDS)}; }
// How dark a shadow is that keeps so much of all the light off, 0-1.
float darkOf(float own, float all) {
  return smoothstep(${RULE.share.map(float).join()}, own / (max(all, own) + ${float(RULE.around)})) * smoothstep(${RULE.from.map(float).join()}, own);
}
// And the moon's, of which a lamp leaves nothing.
float moonDark(float dark, float all) { return dark * (1.0 - smoothstep(${RULE.moon.map(float).join()}, all)); }
`;

export const lightFieldVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_at;     // where it is, in characters, and the way it shines; 0: all round
layout(location = 1) in vec4 a_size;   // how far it reaches, half its width and how high it is, m; how bright
layout(location = 2) in vec4 a_form;   // how a beam widens, m a m; whether it lights both sides; whether it is all the light on the season's stage (festive.ts); which \`Walls\` stop it
uniform vec2 u_slots;
uniform vec2 u_box;
uniform float u_perMeter;
flat out vec4 v_at;
flat out vec4 v_size;
flat out vec4 v_form;
void main() {
  v_at = a_at;
  v_size = a_size;
  v_form = a_form;
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  gl_Position = vec4((a_at.xy + corner * (a_size.x + a_size.y) * u_perMeter / u_box) / u_slots * 2.0 - 1.0, 0.0, 1.0);
  if (a_form.z > 0.0) gl_Position = vec4(corner, 0.0, 1.0);
}
`;

export const lightFieldFragment = /* glsl */ `${drawingGlsl}${fallsGlsl}
flat in vec4 v_at;
flat in vec4 v_size;
flat in vec4 v_form;
uniform sampler2D u_festal;            // the light on the season's stage, as it was last drawn
uniform ivec2 u_moved;                 // how many characters the map has moved since
${walledGlsl}
${cellHashGlsl}
float builtAt(vec2 at) {
  if (!walled(at)) return 0.0;
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return texelFetch(u_subAttr, clamp(ivec2(sub), ivec2(0), textureSize(u_subAttr, 0) - 1), 0).r * 255.0;
}
void main() {
  if (v_form.z > 0.0) {
    ivec2 on = ivec2(gl_FragCoord.xy) + u_moved;
    if (on != clamp(on, ivec2(0), textureSize(u_festal, 0) - 1)) discard;
    vec3 hung = texelFetch(u_festal, on, 0).rgb;
    o_pick = vec4(vec2(max(hung.r, max(hung.g, hung.b))) * ${float(STAGE / HOLDS)}, 0.0, 1.0);
    return;
  }
  // As \`rayTo\` (life/lamp-shadows.ts).
  vec2 at = middle(), lamp = v_at.xy * u_box - u_offset, off = (at - lamp) / u_perMeter, way = v_at.zw, along = vec2(way.y, -way.x);
  bool round = way == vec2(0.0);
  float front = dot(off, way), side = dot(off, along);
  if (v_form.y > 0.0) front = abs(front);
  if (!round && front <= 0.0) discard;
  vec2 from = round ? vec2(0.0) : along * clamp(side, -v_size.y, v_size.y), ray = off - from;
  float far = length(ray), light = v_size.w * fallsOff(far / v_size.x, round);
  if (v_form.x > 0.0) {
    float across = side / (max(v_size.y, 0.3) + v_form.x * front), inside = max(1.0 - across * across, 0.0);
    light *= inside * inside;
  } else if (!round) light *= smoothstep(0.0, 0.6, front / max(far, 0.001));
  if (light < 0.01) discard;
  float comes = light;
  if (v_form.w > 0.0 && !walled(at)) {
    bool outside = v_form.w > 1.5;
    vec2 start = lamp + from * u_perMeter;
    // Each character takes its looks elsewhere, or the edge would come in steps.
    float dice = float(cellHash(site() + ivec2(53, 19)) & 255u) / 256.0;
    for (int i = 0; i < ${LOOKS.count}; i++) {
      float so = (float(i) + dice) / ${float(LOOKS.count)}, built = builtAt(mix(start, at, so));
      if (built <= 0.0) outside = true;
      else if (outside && built > v_size.z * (1.0 - so) + ${float(LOOKS.slack)}) {
        comes = 0.0;
        break;
      }
    }
  }
  o_pick = vec4(vec2(comes, light) / ${float(HOLDS)}, 0.0, 1.0);
}
`;
