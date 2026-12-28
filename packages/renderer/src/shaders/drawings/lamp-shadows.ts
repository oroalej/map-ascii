/**
 * What stands or moves in the lights of the night shades (drawings/lamp-shadows.ts), a quad for each light
 * that somebody stands in and a fragment a character. Each looks back from the ground to the lamp: whoever
 * is in between, anywhere from their lowest part to their highest, keeps its light off that place. So a
 * shadow is as long, as wide and as far from who throws it as the heights of both have it, and what hangs
 * higher than the lamp throws none. Twelve looks, each to another part of the lamp, make its edge the
 * softer the higher up it comes from. It is as dark as the share of the light there is that is gone
 * (light-field.ts).
 *
 * The first target has how much, in one of three colors: the shadows of one light join up, those of two
 * lie over each other and take the light of both. Alpha is who stands there, as by day (shade.ts). The second
 * has how much of the colored light is kept off (screens/shaders.ts), and in alpha of the cool light; the
 * third how much of that of headlights is (headlights.ts), in the same three parts.
 * `lampShadedFragment` then puts it on the ground.
 */
import { CellBit } from '../../life/config';
import { Form, VISIBLE } from '../../life/lamp-shadows';
import { AROUND, HOLDS_BEAM, seenGlsl } from '../../life/light-sources';
import { asVec3, drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { SHADED } from './clouds';
import { walledGlsl } from './headlights';
import { comesGlsl, housedGlsl, lampsGlsl, shadeGlsl } from './light-field';
import { shownGlsl } from './shown';

/** What a shadow is drawn in where no light is left, and the light that is left, warm and cool. */
const INK = [0.17, 0.21, 0.36] as const;
const LEFT = { warm: [0.62, 0.45, 0.24], cool: [0.4, 0.52, 0.66] } as const;
/** From how dark on its characters are its own, and from where they are thick ones; fainter it only dims what is there. */
export const DRAWN = { from: 0.22, thick: 0.55 } as const;
/** How bright a colored light is that is all there in the target of that, lux (screens/shaders.ts). */
export const WASH_HOLDS = 42;
/** A shadow narrower than this many characters still makes one line of them, but at most so many times as dark. */
const THIN = { characters: 0.8, most: 5 } as const;
/**
 * By how bright the ground looked without it, 0-1: fainter than the first, a shadow only dims what is
 * there, and from the second on its own characters are as bright as they get. Or it would shine in the dark
 * round a pool of light. And as how bright ground counts that the full moon shines on.
 */
export const LOOKED = { faint: 0.14, full: 0.6, moon: 0.4 } as const;

/** Whether all of a wide light shines on a place, and not only the nearest part of it, as a home's window does. */
const rowGlsl = /* glsl */ `
bool rowOf(Lamp l) { return l.form == ${Form.panel} || l.form == ${Form.flood} || l.form == ${Form.line} || l.form == ${Form.beam} || (l.form == ${Form.house} && l.widens > 0.0); }
`;

export const lampShadeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec2 a_at;     // the middle of whoever casts it, in characters
layout(location = 1) in vec4 a_reach;  // how far they go along and across, from there
layout(location = 2) in vec3 a_high;   // from how high to how high they are, m; and their Flag if all of them is hidden at once
layout(location = 3) in vec2 a_light;  // which light it is of, and which of the three colors has it
uniform vec2 u_slots;
uniform sampler2D u_subClass;
uniform float u_perMeter;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
flat out vec2 v_at;                    // m from the canvas's corner
flat out mat2 v_own;                   // m to its own two ways, each -1 to 1
flat out vec2 v_high;
flat out ivec2 v_light;
flat out float v_thin;                 // how wide it is at its narrowest, m
${shownGlsl}${comesGlsl}${lampsGlsl}${rowGlsl}
void main() {
  gl_Position = vec4(2.0, 2.0, 0.0, 1.0);
  int flags = int(a_high.z);
  vec2 feet = a_at * u_box - u_offset;
  // Whoever is behind a house that leans over them still throws one out from there.
  if (flags > 0 && indoors(feet, flags)) return;
  vec2 one = u_box / u_perMeter, along = a_reach.xy * one, across = a_reach.zw * one, from;
  v_at = (a_at * u_box - u_offset) / u_perMeter;
  v_own = inverse(mat2(along, across));
  v_high = a_high.xy;
  v_light = ivec2(a_light);
  v_thin = 2.0 * min(length(along), length(across));
  Lamp l = lampOf(v_light.x);
  bool moon = l.form == ${Form.moon}, row = rowOf(l);
  comes(l, v_at, from);
  // Every corner of it, low and high, as the light throws it on the ground.
  vec2 low = vec2(1e6), high = vec2(-1e6);
  float wide = l.reach + l.across + l.along;
  for (int i = 0; i < 8; i++) {
    vec2 corner = v_at + along * float((i & 1) * 2 - 1) + across * float((i & 2) - 1), ray = corner - from;
    float up = i < 4 ? a_high.x : a_high.y, soft = 0.0;
    if (moon) corner += l.way * up;
    else {
      float most = wide / max(length(ray), 0.05), times = up < 0.999 * l.high ? min(l.high / (l.high - up), most) : most;
      corner = from + ray * times;
      // As much of what is wide shines on a place as that is far from it.
      soft = max(0.5 * l.size, row ? 2.0 * min(l.across, length(ray) * times) : 0.0) * (min(times, 30.0) - 1.0);
    }
    low = min(low, corner - soft);
    high = max(high, corner + soft);
  }
  if (!moon) {
    low = max(low, min(l.at - wide, v_at - 1.0));
    high = min(high, max(l.at + wide, v_at + 1.0));
  }
  low = floor((low * u_perMeter + u_offset) / u_box);
  high = ceil((high * u_perMeter + u_offset) / u_box);
  gl_Position = vec4(mix(low, high, vec2(gl_VertexID & 1, gl_VertexID >> 1)) / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** Twelve places about the middle of a lamp, 1 across, and where in a row of them each is, -1 to 1. */
const LOOKS = Array.from({ length: 12 }, (_, i) => {
  const [far, turn] = [Math.sqrt((i + 0.5) / 12), i * 2.39996];
  return [
    far * Math.cos(turn),
    far * Math.sin(turn),
    ((((i * 5) % 12) + 0.5) / 12) * 2 - 1,
  ] as const;
});

export const lampShadeFragment = /* glsl */ `${drawingGlsl.replace(
  'out vec4 o_pick;',
  'layout(location = 0) out vec4 o_pick;\nlayout(location = 1) out vec4 o_kept;\nlayout(location = 2) out vec4 o_lost;',
)}
flat in vec2 v_at;
flat in mat2 v_own;
flat in vec2 v_high;
flat in ivec2 v_light;
flat in float v_thin;
uniform float u_lampLight;             // 0-1: how much of the lamps' shadows there is, from so far
const vec3 LOOKS[12] = vec3[12](${LOOKS.map((look) => `vec3(${look.map((n) => n.toFixed(4)).join(', ')})`).join(', ')});
${shadeGlsl}${comesGlsl}${lampsGlsl}${walledGlsl}${cellHashGlsl}${housedGlsl}${rowGlsl}
void main() {
  Lamp l = lampOf(v_light.x);
  bool moon = l.form == ${Form.moon};
  vec2 mid = middle(), at = mid / u_perMeter, one = u_box / u_perMeter, from;
  float own = moon ? l.candela : comes(l, at, from), sum = fieldAt(ivec2(gl_FragCoord.xy)).x + (moon ? own : 0.0);
  float dark = darkOf(own, sum), top = moon ? v_high.y : min(v_high.y, l.high);
  if (dark <= 0.02 && v_high.x > 0.0) discard;
  vec2 off = at - l.at, aside = vec2(l.way.y, -l.way.x);
  // Of what is wide the parts farther along than it is off hardly shine there.
  float side = dot(off, aside), spread = min(l.across, distance(from, at));
  float facing = clamp(side, spread - l.across, l.across - spread);
  bool row = rowOf(l);
  vec2 front = l.at + l.way * clamp(dot(off, l.way), -l.along, l.along);
  // Of floodlights each has a part of the looks, that counts for as much as it gives there.
  int under = 0, heads = l.form == ${Form.flood} ? int(l.heads) & 7 : 0;
  float inside = 0.0, gives[4] = float[4](1.0, 1.0, 1.0, 1.0), all_ = 0.0;
  for (int i = 0; i < heads; i++) all_ += gives[i] = floodOf(l, dot(off, l.way), side, headAt(l, i));
  for (int i = 0; i < heads; i++) gives[i] *= float(heads) / max(all_, 0.0001);
  for (int i = 0; i < 12; i++) {
    vec2 here = at + ((vec2(i % 3, i / 3) + 0.5) / vec2(3.0, 4.0) - 0.5) * one - v_at;
    vec2 foot = v_own * here;
    if (v_high.x <= 0.0 && all(lessThan(abs(foot), vec2(1.0)))) under++;
    if (dark <= 0.02 || top <= v_high.x) continue;
    // A pair of headlights throws two; what is wide is looked at all along.
    float along = heads > 0 ? headAt(l, i % heads) : l.lamps ? l.across * float((i & 1) * 2 - 1) : facing + spread * LOOKS[i].z;
    vec2 lamp = (row ? front + aside * along : from) + 0.5 * l.size * LOOKS[i].xy;
    // How far the ray goes, in its own two ways, for each m it is higher.
    vec2 rise = v_own * (moon ? -l.way : (lamp - v_at - here) / l.high);
    rise = mix(rise, vec2(1e-5), lessThan(abs(rise), vec2(1e-5)));
    vec2 enters = (-1.0 - foot) / rise, leaves_ = (1.0 - foot) / rise, first = min(enters, leaves_), last = max(enters, leaves_);
    if (max(max(first.x, first.y), v_high.x) <= min(min(last.x, last.y), top)) inside += heads > 0 ? gives[i % heads] : 1.0;
  }
  // Behind a lamp's own post it is as many times as wide as it lies farther off than that.
  float times = moon ? 1.0 : max(length(at - from) / max(length(v_at - from), 0.1), 1.0);
  float gain = clamp(${float(THIN.characters)} * min(one.x, one.y) / (v_thin * times), 1.0, ${float(THIN.most)});
  float part = min(inside / 12.0 * gain, 1.0);
  dark *= part;
  if (dark > 0.0) {
    float dice = float(cellHash(site() + ivec2(53, 19)) & 255u) / 256.0;
    if (walled(mid) || (!moon && housed(from * u_perMeter, l.high, l.inside * u_perMeter, mid, dice))) dark = 0.0;
  }
  if (dark <= 0.0 && under == 0) discard;
  vec3 group = vec3(equal(ivec3(v_light.y), ivec3(0, 1, 2)));
  o_lost = vec4(l.lamps && dark > 0.0 ? group * min(own / ${float(HOLDS_BEAM)}, 1.0) * part : vec3(0.0), 1.0);
  if (!moon) dark *= u_lampLight;
  o_pick = vec4(group * dark, float(under) / 12.0);
  vec3 color = mix(l.left, l.right, l.across > 0.0 ? clamp(0.5 + 0.35 * side / l.across, 0.0, 1.0) : 0.5);
  o_kept = vec4(l.wash && dark > 0.0 ? color * min(own, ${float(WASH_HOLDS)}) / ${float(WASH_HOLDS)} * part : vec3(0.0), l.cool * dark);
}
`;

/**
 * The shadows that never move, as they were drawn, in the light of a frame in which something else shines
 * too: each is the share that is gone of all the light there is, so it is the fainter the more there is now.
 */
export const lampKeptFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp sampler2D;
uniform sampler2D u_shade;
uniform sampler2D u_kept;
uniform sampler2D u_lost;
uniform sampler2D u_stillField;        // the light of what stands alone
layout(location = 0) out vec4 o_shade;
layout(location = 1) out vec4 o_kept;
layout(location = 2) out vec4 o_lost;
${shadeGlsl}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  float was = luxOf(texelFetch(u_stillField, at, 0)), now = fieldAt(at).x;
  float less = (was + ${float(AROUND)}) / (max(was, now) + ${float(AROUND)});
  o_shade = texelFetch(u_shade, at, 0) * vec4(vec3(less), 1.0);
  o_kept = texelFetch(u_kept, at, 0) * vec4(vec3(1.0), less);
  o_lost = texelFetch(u_lost, at, 0);
}
`;

export const lampShadedFragment = /* glsl */ letters(`${drawingGlsl}
uniform sampler2D u_shade;
uniform sampler2D u_kept;
uniform sampler2D u_ground;    // the picks of all that stands still
uniform float u_moonlit;       // 0-1: how much of the moon's shadows there is
${shadeGlsl}${seenGlsl}
${walledGlsl}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec3 lost = texelFetch(u_shade, at, 0).rgb;
  float dark = min(lost.r + lost.g + lost.b, 1.0);
  if (dark < ${float(VISIBLE)} || walled(middle())) discard;
  vec4 was = texelFetch(u_ground, at, 0);
  int glyph = int(was.a * 255.0 + 0.5) & 127;
  // What is painted on a street, and its kerbs, stay what they are; the joints of a paving are lost in it.
  bool line = (u_bits[classAt(middle())] & ${CellBit.vehicle}) != 0 && (glyph == '|' || glyph == '/' || glyph == '\\' || glyph == '_' || glyph == '-' || glyph == '=' || glyph == '#');
  vec3 field = fieldAt(at);
  float seen = max(seenOf(field.x), ${float(LOOKED.moon)} * u_moonlit);
  if (dark < ${float(DRAWN.from)} || seen < ${float(LOOKED.faint)} || (line && max(was.r, max(was.g, was.b)) > 0.4)) {
    put(glyph, was.rgb * mix(vec3(1.0), ${asVec3(SHADED.sun)}, dark), vec4(1.0));
    return;
  }
  // The ground there has the color of the light that is left.
  float left = 1.0 - dark, cool = clamp((field.z - texelFetch(u_kept, at, 0).a) / max(left, 0.02), 0.0, 1.0);
  vec3 ink = mix(${asVec3(INK)} * (0.6 + 0.4 * dark), mix(${asVec3(LEFT.warm)}, ${asVec3(LEFT.cool)}, cool), 0.7 * left);
  put(dark > ${float(DRAWN.thick)} ? '%' : ':', ink * mix(0.4, 1.0, smoothstep(${float(LOOKED.faint)}, ${float(LOOKED.full)}, seen)), vec4(1.0));
}
`);
