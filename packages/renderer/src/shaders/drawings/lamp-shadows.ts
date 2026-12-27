/**
 * What whoever moves shades by night (drawings/lamp-shadows.ts). `lampShade*` is the shade by day
 * (shade.ts) but each has a light of its own to fall away from, and fades with it: red is how dark a
 * character of the ground is, green who stands there, and blue how much of the colored light is kept
 * off it (screens/shaders.ts). Blended by MAX. `lampShadedFragment` then puts it on the ground.
 */
import { classId } from '../../classes';
import { CellBit } from '../../life/config';
import { asVec3, drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { SHADED } from './clouds';
import { walledGlsl } from './headlights';
import { FROM, sweptGlsl } from './shade';
import { shownGlsl, subAt } from './shown';

/** What a shadow is drawn in: like those of leaves, a blue darker than any ground a lamp shines on. */
const INK = [0.19, 0.23, 0.38] as const;
/** From how dark on its characters are thick ones. */
const THICK = 0.42;
/** So many looks for a wall between the light and somebody, and along their shadow. */
const LOOKS = { light: 10, shadow: 6 } as const;
/** From how near to a light's reach, of it, its shadows fade, to where they are gone: a little past it. */
const FADES = [0.85, 1.05] as const;

export const lampShadeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec2 a_at;     // the middle of whoever casts it, in characters
layout(location = 1) in vec4 a_reach;  // how far they go along and across, from there
layout(location = 2) in vec3 a_high;   // from how high to how high they are, m; and their Flag if all of them is hidden at once
layout(location = 3) in vec4 a_fall;   // how far it falls to a m of height, in characters; how dark it is; and of that light's color
layout(location = 4) in vec4 a_light;  // where the light is, in characters, how far it reaches, m, and 1, or 0 if it shines out of a house
uniform vec2 u_slots;
uniform sampler2D u_subClass;
uniform float u_perMeter;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
flat out vec2 v_from;
flat out mat2 v_own;
flat out vec2 v_sweep;
flat out float v_stands;
flat out vec2 v_dark;
flat out vec3 v_light;
${shownGlsl}
bool walled(vec2 slot) {
  ivec2 at = ${subAt('(slot * u_box - u_offset)')};
  return int(texelFetch(u_subClass, at, 0).r * 255.0 + 0.5) != ${classId('tree_crown')} && roofed(at);
}
void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  int flags = int(a_high.z);
  if (flags > 0 && covered(a_at * u_box - u_offset, flags)) return;
  // What shines out of a house has its own walls behind it, but not those of the next one.
  bool outside = a_light.w > 0.0;
  if (a_light.z > 0.0)
    for (int i = 1; i < ${LOOKS.light}; i++) {
      bool wall = walled(mix(a_light.xy, a_at, float(i) / ${float(LOOKS.light)}));
      if (wall && outside) return;
      outside = outside || !wall;
    }
  vec2 reach = abs(a_reach.xy) + abs(a_reach.zw), start = a_fall.xy * a_high.x, fall = a_fall.xy * (a_high.y - a_high.x);
  // It ends at a wall.
  for (int i = 1; i <= ${LOOKS.shadow}; i++) {
    float part = float(i) / ${float(LOOKS.shadow)};
    if (!walled(a_at + start + fall * part)) continue;
    fall *= part - ${float(0.5 / LOOKS.shadow)};
    break;
  }
  v_from = a_at + start;
  v_own = inverse(mat2(a_reach.xy, a_reach.zw));
  v_sweep = v_own * fall;
  v_stands = a_high.x > 0.0 ? 0.0 : 1.0;
  v_dark = a_fall.zw;
  v_light = a_light.xyz;
  vec2 low = floor(v_from + min(fall, vec2(0.0)) - reach), high = ceil(v_from + max(fall, vec2(0.0)) + reach);
  gl_Position = vec4(mix(low, high, vec2(gl_VertexID & 1, gl_VertexID >> 1)) / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const lampShadeFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
flat in vec2 v_from;
flat in mat2 v_own;
flat in vec2 v_sweep;
flat in float v_stands;
flat in vec2 v_dark;
flat in vec3 v_light;
uniform vec2 u_box;
uniform float u_perMeter;
uniform ivec2 u_base;
out vec4 o_shade;
${sweptGlsl}${cellHashGlsl}
void main() {
  ivec2 parts = swept();
  if (parts.x == 0) discard;
  // Where the light ends there is nothing left to keep off.
  float far = v_light.z > 0.0 ? length((floor(gl_FragCoord.xy) + 0.5 - v_light.xy) * u_box) / u_perMeter / v_light.z : 0.0;
  float some = float(parts.x) / 12.0 * (1.0 - smoothstep(${FADES.map(float).join()}, far));
  // As it fades, its characters go one by one.
  float dice = float(cellHash(((u_base + ivec2(gl_FragCoord.xy)) & 4095) + ivec2(29, 73)) & 255u) / 255.0;
  vec2 dark = some * v_dark;
  dark = clamp(dark + (dice - 0.5) * 1.2 * dark * (1.0 - dark), 0.0, 1.0);
  o_shade = vec4(dark.x, float(parts.y) * v_stands / 12.0, dark.y, 1.0);
}
`;

export const lampShadedFragment = /* glsl */ letters(`${drawingGlsl}
uniform sampler2D u_shade;
uniform sampler2D u_ground;    // the picks of all that stands still
${walledGlsl}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  float dark = texelFetch(u_shade, at, 0).r;
  if (dark <= ${float(FROM)} || walled(middle())) discard;
  vec4 was = texelFetch(u_ground, at, 0);
  int glyph = int(was.a * 255.0 + 0.5) & 127;
  // What is painted on a street, and its kerbs, stay what they are; the joints of a paving are lost in it.
  bool line = (u_bits[classAt(middle())] & ${CellBit.vehicle}) != 0 && (glyph == '|' || glyph == '/' || glyph == '\\' || glyph == '_' || glyph == '-' || glyph == '=' || glyph == '#');
  if (line && max(was.r, max(was.g, was.b)) > 0.4) put(glyph, was.rgb * mix(vec3(1.0), ${asVec3(SHADED.sun)}, dark), vec4(1.0));
  else put(dark > ${float(THICK)} ? '%' : ':', ${asVec3(INK)} * (0.6 + 0.4 * dark), vec4(1.0));
}
`);
