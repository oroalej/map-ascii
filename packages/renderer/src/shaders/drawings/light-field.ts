/**
 * How much light comes to each character of the ground by night (drawings/light-field.ts), lux: a quad a
 * light, added up. Red is all of it, finely, for where there is little; green the same, coarsely; blue
 * what there would be if no house stood in its way; and alpha how much of it is cool, as white tubes are.
 * `comesGlsl` is `rayTo` of life/lamp-shadows.ts for shaders, and `shadeGlsl` the rule that all shadows by
 * night go by, its `darkOf`.
 */
import { SUB } from '../../glyphs/select';
import { FLOODS, Form, LAMP_SHADE, SPILL } from '../../life/lamp-shadows';
import { AROUND, ENDS, LEAST, stageGlsl, WALL_LIGHT } from '../../life/light-sources';
import { drawingGlsl } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { walledGlsl } from './headlights';

/** How much light a texel holds, lux: finely, coarsely, and without the houses. */
export const HOLDS = { fine: 6, coarse: 96, bare: 48 } as const;
/** So many looks for a house in its way, and how much higher than the ray it has to be, m. */
const LOOKS = { count: 12, slack: 0.4 } as const;
/** Texels a light: `packSources` in drawings/light-field.ts writes them. */
export const TEXELS = 6;

/** A light, and how much of it comes to a place. */
export const comesGlsl = /* glsl */ `${stageGlsl}
struct Lamp {
  vec2 at, way;                        // m from the canvas's corner, and the way it shines, 1 long, or 0
  float across, along, reach, high;    // half how large it is, how far it is followed and how high it is, m
  float candela, size, widens, near;
  int form;                            // life/lamp-shadows.ts \`Form\`
  float cool;                          // 0-1
  float inside;                        // it comes out of a house, whose walls may go on so far, m, or 0
  bool wash, lamps;                    // whether it is a colored one, and a vehicle's headlights
  vec3 left, right;                    // its color at its two ends
  float heads, before;                 // of floodlights: where along their board they are, and how far before it, m
};
// Where along its board a floodlight is, m from the middle, and how much of it comes to a place (\`floodOf\` there).
float headAt(Lamp l, int i) { return l.across * (float(int(l.heads) >> (3 + 5 * i) & 31) / 31.0 * 2.0 - 1.0); }
float floodOf(Lamp l, float front, float side, float place) {
  if (front < -l.before) {
    float from = max(l.before, l.heads < ${float(FLOODS.closed)} ? -front * ${float(FLOODS.over)} / l.high : 0.0), under = -front * l.widens / l.high;
    float beside = -front * (l.across - sign(side - place) * place) / max(abs(side - place), 0.001);
    if (from < min(l.before + ${float(FLOODS.thick)}, min(under, beside))) return 0.0;
  }
  float square = (side - place) * (side - place) + front * front + l.high * l.high, far = sqrt(square), aimed = max(l.high - l.near * front, 0.0) / far;
  return l.candela * l.high * ${Array(FLOODS.beam).fill('aimed').join(' * ')} / (square * far);
}
// How far its light goes to where it shines, behind it and to either side, m: no quad need be larger.
vec3 spanOf(Lamp l) {
  float wide = l.reach + l.across + l.along;
  if (l.form == ${Form.beam}) return vec3(l.reach, 0.0, max(l.across, 0.3) + max(l.widens, 0.45) * l.reach);
  // The farther aside of a panel, the more it is seen from the edge.
  if (l.form == ${Form.panel}) return vec3(l.reach, 0.0, 0.69 * l.reach + l.across);
  if (l.form != ${Form.flood}) return vec3(wide);
  // Behind their board only what goes past its ends, under it, or far off over it. Ahead they are aimed away.
  int heads = int(l.heads) & 7;
  bool over = l.heads < ${float(FLOODS.closed)} && l.reach * ${float(FLOODS.over)} > (l.before + ${float(FLOODS.thick)}) * l.high;
  float behind = over ? l.reach : min(l.before * l.high / max(l.widens, 0.001), l.reach), low = 0.0, ahead = l.reach;
  for (int i = 0; i < heads; i++) {
    vec2 past = vec2(l.before, l.across - abs(headAt(l, i)));
    behind = max(behind, l.reach * l.before / max(length(past), 0.001));
  }
  for (int i = 0; i < 6; i++) {
    float half_ = 0.5 * (low + ahead);
    if (float(heads) * floodOf(l, half_, 0.0, 0.0) > ${float(ENDS)}) low = half_;
    else ahead = half_;
  }
  return vec3(ahead, behind, wide);
}
// A corner of its quad, m from it, each way -1 to 1.
vec2 cornerOf(Lamp l, vec2 corner) {
  vec3 span = spanOf(l);
  if (l.way == vec2(0.0)) return corner * span.z;
  return l.way * (corner.x > 0.0 ? span.x : -span.y) + vec2(l.way.y, -l.way.x) * corner.y * span.z;
}
// How much of it comes to a place, lux, and from which part of it.
float comes(Lamp l, vec2 at, out vec2 from) {
  vec2 off = at - l.at, aside = vec2(l.way.y, -l.way.x);
  float front = dot(off, l.way), side = dot(off, aside);
  from = l.at;
  if ((l.form == ${Form.panel} || l.form == ${Form.beam}) && front <= 0.0) return 0.0;
  if (l.form == ${Form.flood}) {
    float sum = 0.0, most = 0.0, place = 0.0;
    for (int i = 0; i < (int(l.heads) & 7); i++) {
      float one = headAt(l, i), lux = floodOf(l, front, side, one);
      sum += lux;
      if (lux > most) { most = lux; place = one; }
    }
    from += aside * place;
    return sum * (1.0 - smoothstep(${float(LAMP_SHADE.fades)}, 1.0, distance(at, from) / l.reach));
  }
  from += aside * clamp(side, -l.across, l.across) + l.way * clamp(front, -l.along, l.along);
  vec2 ray = at - from;
  float square = dot(ray, ray), so = sqrt(square) / l.reach;
  if (so >= 1.0) return 0.0;
  if (l.form == ${Form.soft}) return ${float(WALL_LIGHT)} * l.candela * (1.0 - so);
  if (l.form == ${Form.stage}) return stageLux(min(l.candela * (1.0 - so) * (1.0 - so), 1.0));
  float far = square + l.high * l.high, lux = l.candela * l.high / far;
  if (l.form == ${Form.panel}) lux *= front / (far + l.across * l.across);
  else if (l.form == ${Form.line}) lux *= 2.0 * l.across / sqrt(far + l.across * l.across);
  else lux /= sqrt(far);
  if (l.form == ${Form.beam}) {
    float wide = max(l.across, 0.3), part = side / (wide + l.widens * front), aside_ = side / (wide + ${float(SPILL.widens)} * front);
    lux *= max(1.0 - part * part, 0.0) * square / (square + l.near * l.near) + ${float(SPILL.share)} * max(1.0 - aside_ * aside_, 0.0);
  }
  return lux * (1.0 - smoothstep(${float(LAMP_SHADE.fades)}, 1.0, so));
}
`;

/** The light of that number in the frame's list. Needs `comesGlsl`. */
export const lampsGlsl = /* glsl */ `
uniform sampler2D u_lights;            // all of them, ${TEXELS} texels each (drawings/light-field.ts)
Lamp lampOf(int which) {
  vec4 a = texelFetch(u_lights, ivec2(0, which), 0), b = texelFetch(u_lights, ivec2(1, which), 0), c = texelFetch(u_lights, ivec2(2, which), 0);
  vec4 d = texelFetch(u_lights, ivec2(3, which), 0), left = texelFetch(u_lights, ivec2(4, which), 0), right = texelFetch(u_lights, ivec2(5, which), 0);
  return Lamp(a.xy, a.zw, b.x, b.y, b.z, b.w, c.x, c.y, c.z, c.w, int(d.x), d.y, d.z, mod(d.w, 2.0) > 0.5, d.w > 1.5,
    left.rgb, right.rgb, left.a, right.a);
}
`;

/** Whether a house keeps a light off a place. Needs \`walledGlsl\`, \`cellHashGlsl\` and \`comesGlsl\`. */
export const housedGlsl = /* glsl */ `
float builtAt(vec2 at) {
  if (!walled(at)) return 0.0;
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return texelFetch(u_subAttr, clamp(ivec2(sub), ivec2(0), textureSize(u_subAttr, 0) - 1), 0).r * 255.0;
}
// Whether one is higher than the ray from there, so high up, to a place on the ground, canvas px. The one
// that the light comes out of may go on for \`inside\` px, and ends where the ray is in the open.
bool housed(vec2 from, float high, float inside, vec2 at, float dice) {
  bool outside = inside <= 0.0;
  float far = distance(from, at);
  for (int i = 0; i < ${LOOKS.count}; i++) {
    float so = (float(i) + dice) / ${float(LOOKS.count)}, built = builtAt(mix(from, at, so));
    outside = outside || built <= 0.0 || so * far > inside;
    if (outside && built > 0.0 && built > high * (1.0 - so) + ${float(LOOKS.slack)}) return true;
  }
  return false;
}
`;

/** How dark a shadow is that keeps so much of all the light off, lux, 0-1. */
export const darkGlsl = /* glsl */ `
float darkOf(float own, float all) {
  return own / (max(all, own) + ${float(AROUND)}) * smoothstep(${LEAST.map(float).join()}, own);
}
`;
/** Needs `u_field`. */
export const shadeGlsl = /* glsl */ `uniform sampler2D u_field;             // the light there (light-field.ts)
${darkGlsl}float luxOf(vec4 field) { return field.r < 0.99 ? field.r * ${float(HOLDS.fine)} : field.g * ${float(HOLDS.coarse)}; }
// All of it that comes to a character, all that would without a house in its way, and the share that is cool.
vec3 fieldAt(ivec2 at) {
  vec4 field = texelFetch(u_field, at, 0);
  float all = luxOf(field);
  return vec3(all, max(all, field.b * ${float(HOLDS.bare)}), min(field.a / max(field.g, 0.004), 1.0));
}
`;

/** One quad of the stage's light, or a light each, from \`u_first\` on. */
export const lightFieldVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform int u_first;                   // which of the lights the first one is; below 0 it is the light on the season's stage (festive.ts)
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
flat out int v_which;
${comesGlsl}${lampsGlsl}
void main() {
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  v_which = u_first < 0 ? -1 : u_first + gl_InstanceID;
  gl_Position = vec4(corner, 0.0, 1.0);
  if (v_which < 0) return;
  Lamp l = lampOf(v_which);
  gl_Position.xy = ((l.at + cornerOf(l, corner)) * u_perMeter + u_offset) / u_box / u_slots * 2.0 - 1.0;
}
`;

export const lightFieldFragment = /* glsl */ `${drawingGlsl}
flat in int v_which;
uniform sampler2D u_festal;            // the light on the season's stage, as it was last drawn
uniform ivec2 u_moved;                 // how many characters the map has moved since
${comesGlsl}${lampsGlsl}
${walledGlsl}
${cellHashGlsl}${housedGlsl}
void main() {
  if (v_which < 0) {
    ivec2 on = ivec2(gl_FragCoord.xy) + u_moved;
    if (on != clamp(on, ivec2(0), textureSize(u_festal, 0) - 1)) discard;
    vec3 hung = texelFetch(u_festal, on, 0).rgb;
    float lux = stageLux(max(hung.r, max(hung.g, hung.b)));
    o_pick = lux / vec4(${float(HOLDS.fine)}, ${float(HOLDS.coarse)}, ${float(HOLDS.bare)}, ${float(3 * HOLDS.coarse)});
    return;
  }
  Lamp l = lampOf(v_which);
  vec2 at = middle(), from;
  float light = comes(l, at / u_perMeter, from), here = light;
  if (light < 0.02) discard;
  // Each character takes its looks elsewhere, or the edge would come in steps.
  float dice = float(cellHash(site() + ivec2(53, 19)) & 255u) / 256.0;
  if (l.form != ${Form.soft} && !walled(at) && housed(from * u_perMeter, l.high, l.inside * u_perMeter, at, dice)) here = 0.0;
  o_pick = vec4(here / ${float(HOLDS.fine)}, here / ${float(HOLDS.coarse)}, light / ${float(HOLDS.bare)}, here * l.cool / ${float(HOLDS.coarse)});
}
`;
