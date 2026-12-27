/**
 * The shadows in headlights by night (drawings/headlight-shadows.ts). `headlightShade*` works out, a
 * quad a vehicle and a fragment a character, how much of its light comes to a place, red, and how much
 * whoever stands between keeps off, green, and how much of what comes is cool, blue. Blended by MAX: where
 * another vehicle shines there is no shadow left. `shadedFragment` then puts them on the picks, in the
 * characters of the shadows by day.
 */
import { SHADE } from '../../life/headlight-shadows';
import { RULE } from '../../life/lamp-shadows';
import { asVec3, drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { inkedGlsl } from '../inked';
import { SHADED } from './clouds';
import { headTintGlsl, walledGlsl } from './headlights';
import { shadeGlsl } from './light-field';

/** The casters come four to a matrix. */
const FOURS = Array.from({ length: SHADE.casters / 4 }, (_, i) => i);
const each = (line: (i: number) => string) => FOURS.map(line).join('\n');
/** What a shadow is drawn in. */
const INK = [0.17, 0.19, 0.33] as const;

export const headlightShadeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_lamp;   // the middle between its lamps, canvas px, and the way they shine
layout(location = 1) in vec4 a_light;  // how far they reach ahead, and aside, m, how bright they are, and how cool
// Who stands in it, four to each: the way to them, how far off their shadow starts and half their width, m.
${each((i) => `layout(location = ${2 + 4 * i}) in mat4 a_who${i};`)}
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform float u_perMeter;
flat out vec4 v_lamp;
flat out vec4 v_light;
${each((i) => `flat out mat4 v_who${i};`)}
void main() {
  v_lamp = a_lamp;
  v_light = a_light;
${each((i) => `  v_who${i} = a_who${i};`)}
  vec2 way = a_lamp.zw, corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 far = way * a_light.x * corner.x + vec2(-way.y, way.x) * a_light.y * (2.0 * corner.y - 1.0);
  gl_Position = vec4((a_lamp.xy + far * u_perMeter + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const headlightShadeFragment = /* glsl */ `${drawingGlsl}
flat in vec4 v_lamp;
flat in vec4 v_light;
${each((i) => `flat in mat4 v_who${i};`)}
uniform sampler2D u_beams;             // what is lit (headlights.ts)
${walledGlsl}
${cellHashGlsl}
// How far a place is in the shadow of someone, 0 or 1: it widens with the light, and is a character or two at least.
float shadowOf(vec4 one, vec2 off, float dice) {
  float along = dot(off, one.xy);
  if (one.w <= 0.0 || along < one.z) return 0.0;
  float thin = ${float(SHADE.thin)} * max(abs(one.y) * u_box.x, abs(one.x) * u_box.y) / u_perMeter;
  float broad = along * min(one.w / one.z, ${float(SHADE.widest)}), aside = abs(dot(off, vec2(-one.y, one.x)));
  // The edge of a broad one is ragged, and that of a thin one would come apart.
  return aside < max(thin, broad * (broad > 2.0 * thin ? 0.85 + 0.25 * dice : 1.0)) ? 1.0 : 0.0;
}
void main() {
  vec2 at = middle(), off = (at - v_lamp.xy) / u_perMeter;
  float far = max(length(off), 0.001), ahead = dot(off, v_lamp.zw) / far;
  // Far ahead, and nearer by all round the front of it.
  float reach = mix(v_light.y, v_light.x, smoothstep(${SHADE.turn.map(float).join()}, ahead));
  float light = v_light.z * smoothstep(${SHADE.round.map(float).join()}, ahead) * pow(max(1.0 - far / reach, 0.0), 0.5);
  if (light < 0.03 || leaves(at)) discard;
  // Of what is a wall only what the beam falls on, and nothing behind one.
  if (walled(at)) {
    if (texelFetch(u_beams, ivec2(gl_FragCoord.xy), 0).r <= 0.0) discard;
  } else for (int i = 1; i < 12; i++) if (walled(mix(v_lamp.xy, at, float(i) / 12.0))) discard;
  float shade = 0.0, dice = float(cellHash(site() + ivec2(17, 91)) & 255u) / 255.0;
  for (int i = 0; i < 4; i++) {
${each((i) => `    shade = max(shade, shadowOf(v_who${i}[i], off, dice));`)}
  }
  o_pick = vec4(light * (1.0 - shade), light * shade, light * (1.0 - shade) * v_light.w, 1.0);
}
`;

export const shadedFragment = /* glsl */ letters(`${drawingGlsl}
uniform sampler2D u_shade;
uniform sampler2D u_beams;
uniform sampler2D u_was;       // the picks before the headlights
uniform sampler2D u_ground;    // and before whoever moves
uniform float u_lamps;         // 1 where the light of the city's lamps is known
${shadeGlsl}${cellHashGlsl}
${inkedGlsl}${headTintGlsl}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 here = texelFetch(u_shade, at, 0).rgb;
  vec4 was = texelFetch(u_was, at, 0);
  float peak = max(was.r, max(was.g, was.b));
  // Black is no ground: it is kept clear round someone.
  if (max(here.r, here.g) <= 0.0 || peak <= 0.0) discard;
  uint hash = cellHash(site());
  float dice = float(hash & 255u) / 256.0;
  int glyph = int(was.a * 255.0 + 0.5) & 127;
  float dark = clamp(1.7 * (here.g - here.r), 0.0, 1.0), lamps = u_lamps * fieldAt(at).x;
  // Where a lamp shines too, what a headlight loses there is seen less, or not at all.
  dark *= smoothstep(${RULE.share.map(float).join()}, here.g / (here.g + lamps + 0.001));
  // The shadow of a lamp (lamp-shadows.ts) is on the ground, too.
  bool someone = was != texelFetch(u_ground, at, 0) && !(inked(was.rgb) && (glyph == '%' || glyph == ':'));
  bool line = glyph == '|' || glyph == '/' || glyph == '\\' || glyph == '_' || glyph == '-' || glyph == '=' || glyph == '#';
  if (dark > 0.12 + 0.3 * dice) {
    // Who stands in it and the lines of a street are darker, and stay what they are.
    if (someone || (line && peak > 0.4)) put(glyph, was.rgb * mix(vec3(1.0), ${asVec3(SHADED.sun)}, dark), vec4(1.0));
    else put(dark > ${float(SHADE.deep)} ? '%' : ':', ${asVec3(INK)} * (0.6 + 0.4 * dark), vec4(1.0));
    return;
  }
  // The light beside it: the ground there is a little brighter and warmer, by whole steps.
  float lit = floor(4.0 * here.r + dice) / 4.0;
  if (lit <= 0.0 || someone || texelFetch(u_beams, at, 0).r > 0.0) discard;
  if (glyph == ' ' || glyph == '.' || glyph == ''' || inked(was.rgb)) glyph = lit > 0.45 ? ':' : '.';
  vec3 tint = headTint(here.b / here.r);
  put(glyph, max(was.rgb, mix(was.rgb / peak, mix(tint * tint, tint, 0.4), 0.7) * (0.34 + 0.5 * lit)), vec4(1.0));
}
`);
