/**
 * The shadows of clouds over the map's characters (drawings/clouds.ts). A shadow is no layer over the
 * picture: each character of the ground that lies in one has a darker and colder color, and some have
 * a thinner character. Its rim is ragged: whether a character there is in it, half or not yet goes by
 * a die of its own, so that a shadow passes over the city character by character. What trees and
 * whoever moves shade has characters of its own instead: only darker ones would not show on so dark a
 * ground.
 */
import { MAX_CLASSES } from '../../classes';
import { cloudShadowGlsl, OCTAVES, skyNoiseGlsl } from '../../life/sky';
import { MOON } from '../../life/light-sources';
import { SCENE } from '../../scene';
import { asVec3, drawingGlsl, letter } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { leanGlsl } from '../lean';
import { heightGlsl, leaningGlsl, Shown, SHOWN, tiltGlsl } from '../tilt';
import { shadeGlsl } from './light-field';
import { FROM } from './shade';

/** What is left of a color in a shadow: less of the warm light than of the sky's. */
export const SHADED = {
  color: [0.62, 0.67, 0.8],
  /** Whoever moves is in it too, but stays easy to see. */
  life: [0.7, 0.74, 0.84],
  /** What someone's own shadow leaves of the ground's color, and what is left of it under a cloud. */
  sun: [0.36, 0.42, 0.6],
  cloud: 0.5,
  /**
   * The ground's characters in one become the shadow's own, unless they are lighter than this: what
   * it is made of, what where it is darker than so much, and in which color.
   */
  light: 0.5,
  fill: ':',
  deep: '%',
  from: 0.75,
  ink: [0.22, 0.25, 0.36],
  /** What the moon's leave of the ground's color, and the ink of their own characters: fainter ones. */
  moon: [0.42, 0.46, 0.6],
  night: [0.13, 0.16, 0.27],
} as const;

/** A gray day: how much of its color the ground loses, and the light that is left there. */
export const GRAYED = { share: 0.45, light: [1, 1.06, 1.14] } as const;

/**
 * What grows, and bare earth, has thinner characters there: what each becomes, and how many of them
 * do. Streets, roofs, walls and water keep theirs, or they would be something else in a shadow.
 */
export const THINNER: readonly (readonly [string, string, number])[] = [
  ['.', ' ', 0.3],
  [',', '.', 0.5],
  [';', ',', 1],
  ['"', "'", 1],
  ['w', 'v', 1],
  ['W', 'w', 1],
];
/** And while the sun shines on the ground, what it has made fuller there (sunshine.ts). */
export const DIMMER: typeof THINNER = [
  ['+', ':', 0.4],
  ['v', ',', 0.4],
];

/** The clouds over the ground, for whoever knows a place on it in meters. Needs `skyNoiseGlsl`. */
export const cloudyGlsl = /* glsl */ `${cloudShadowGlsl}
uniform float u_cloudCover;
uniform uint u_cloudSeed;
uniform vec2 u_cloudOffset;
uniform float u_cloudDepth;    // 0-1: how much the sun has to lose there
float cloudedAt(vec2 meters) {
  return u_cloudDepth > 0.0 ? cloudShadow(meters - u_cloudOffset, u_cloudCover, u_cloudSeed, ${OCTAVES.length}) : 0.0;
}
`;

const thins = (all: typeof THINNER) =>
  all.map(([from, to, share]) => `  if (glyph == ${letter(from)}) return dice < ${share.toFixed(2)} ? ${letter(to)} : glyph;`).join('\n'); // prettier-ignore

export const cloudFragment = () => /* glsl */ `${drawingGlsl}
uniform sampler2D u_ground;    // the picks of all that stands still
uniform vec2 u_shake;          // how many characters it is off its place
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform int u_grows[${MAX_CLASSES}];   // whether a class has the characters below (1), or stands (2)
uniform sampler2D u_shade;     // how much of a character whoever moves shades (drawings/shade.ts)
uniform sampler2D u_casts;     // what trees do, in blue, for each px of the scene (shadows.ts)
uniform vec2 u_dark;           // how dark the one's shadow is, and the other's, 0-1
uniform float u_long;          // how far the one's falls, m to a m of height, where it is not cut short
uniform float u_moonDark;      // and what stands shades under the moon
uniform bool u_known;          // whether it is known how much light of lamps comes to each character
uniform float u_gray;          // 0-1: how gray the day is
uniform float u_sunny;         // 0-1: how much of the sun is on the ground (sunshine.ts)
${cellHashGlsl}
${skyNoiseGlsl}
${cloudyGlsl}
${leanGlsl}
${tiltGlsl}
${leaningGlsl}
${heightGlsl}${shadeGlsl}int thinned(int glyph, float dice) {
${thins(THINNER)}
  if (u_sunny <= 0.0) return glyph;
${thins(DIMMER)}
  return glyph;
}
vec4 castAt(vec2 at) {
  return textureLod(u_casts, vec2(at.x, u_size.y * ${SCENE}.0 - at.y) / (u_size * ${SCENE}.0), 0.0);
}
float shadeAt(vec2 at, ivec2 slot, vec2 meters, float dice) {
  float moving = texelFetch(u_shade, clamp(slot, ivec2(0), textureSize(u_shade, 0) - 1), 0).r;
  if (u_dark.y <= 0.0) return moving * u_dark.x;
  float own = 0.0, wide = 0.0;
  at -= leanAt(at, meters, castAt(at).g);
  for (int i = 0; i < 6; i++) {
    vec2 off = (vec2(i % 2, i / 2) - vec2(0.5, 1.0)) * u_box / vec2(2.0, 3.0);
    own += castAt(at + off).b / 6.0;
    wide += castAt(at + 1.5 * off).b / 6.0;
  }
  // Leaves have no edge: as they stir, the characters there come and go one by one, not by the row.
  // Only past the edge: a trunk's is thinner than a character, and would come apart.
  float still = max(own, wide + (dice - 0.5) * wide * (1.0 - wide));
  return max(moving * u_dark.x, still * u_dark.y);
}
// What falls on a wall that is seen from the side: whoever's shadow would reach the ground behind it,
// had the wall not been in its way, is up on it instead.
float wallShadeAt(ivec2 at, vec2 mid) {
  Seen seen = seenIn(at);
  if (seen.what != ${Shown.wall}) return 0.0;
  float turn = float(seen.turn) * ${(6.2831853 / SHOWN.turns).toFixed(7)};
  vec2 out_ = vec2(cos(turn), sin(turn)), foot = mid - vec2(seen.by) * u_box;
  // Not on its own shaded side, nor where another building has all of the sun.
  float faces = -dot(out_, u_sunFall.xy);
  if (faces < 0.08 || u_dark.y > 0.0 && castAt(foot + 1.2 * out_ * u_perMeter).r > 0.5) return 0.0;
  vec2 fall = u_sunFall.xy * heightOf(seen.raised) * u_perMeter;
  ivec2 on = ivec2(floor((foot + fall * u_long + u_offset) / u_box));
  float moving = on == clamp(on, ivec2(0), textureSize(u_shade, 0) - 1) ? texelFetch(u_shade, on, 0).r : 0.0;
  float still = u_dark.y > 0.0 ? castAt(foot + fall * u_sunFall.z).b : 0.0;
  return max(moving * u_dark.x, still * u_dark.y) * smoothstep(0.08, 0.3, faces);
}
// How much of a character what stands shades: the buildings, in red, and the trees.
float moonShadeAt(vec2 at, ivec2 slot, vec2 meters, float light) {
  // Lamps outshine the moon: a shadow of it is as dark as its share of all the light. From farther up,
  // where nobody asks how much there is, by how bright it looks there: without a lamp both are the same.
  float own = ${float(MOON)} * u_moonDark;
  float dim = u_known ? darkOf(own, own + fieldAt(slot).x) : darkOf(own, own) * (1.0 - smoothstep(0.25, 0.5, max(light, lightOf(sceneAt(at, 2.0).rgb))));
  if (dim <= 0.0) return 0.0;
  float sum = 0.0;
  at -= leanAt(at, meters, castAt(at).g);
  for (int i = 0; i < 4; i++) {
    vec4 cast_ = castAt(at + (vec2(i & 1, i >> 1) - 0.5) * 0.5 * u_box);
    sum += 0.25 * max(cast_.r, cast_.b);
  }
  return sum * dim;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), from = at - ivec2(u_shake);
  // What has no ground to come from keeps its own (ascii.ts).
  if (from != clamp(from, ivec2(0), textureSize(u_ground, 0) - 1)) from = at;
  vec4 pick = texelFetch(u_ground, from, 0);
  o_pick = pick;
  // A building may lean over it (tilt.ts).
  int own = u_grows[classAt(middle())];
  // How far off the ground is whose shadow it is in, characters: a crop's is what it stands on.
  ivec2 off = ivec2(0);
  if (behindHouse(at, 0.0)) {
    Seen seen = seenIn(at);
    if (seen.what == ${Shown.thing} && seen.turn == 1) off = seen.by;
    else own = 2;
  }
  vec2 under = middle() - vec2(at - from + off) * u_box;
  int code = int(pick.a * 255.0 + 0.5), drawn = code & 128, glyph = code - drawn;
  vec2 meters = u_meterOrigin + (middle() + u_shift) / u_cell * u_meterStep;
  float shade = cloudedAt(meters), level = 0.0;
  uint hash = cellHash(site() + ivec2(131, 57));
  float dice = float(hash & 255u) / 255.0, other = float(hash >> 8u & 255u) / 255.0;
  if (shade > 0.0) {
    // Half in it, and all.
    shade += 0.5 * dice - 0.25;
    level = (shade > 0.74 ? 1.0 : shade > 0.25 ? 0.5 : 0.0) * u_cloudDepth;
    if (other < level && own == 1) glyph = thinned(glyph, dice);
    pick.rgb *= mix(vec3(1.0), ${asVec3(SHADED.color)}, level);
  }
  float moon = u_moonDark > 0.0 && own != 2 ? moonShadeAt(under, clamp(at - off, ivec2(0), textureSize(u_ground, 0) - 1), meters, lightOf(pick.rgb)) : 0.0;
  if (moon > ${FROM}) {
    glyph = ${letter(SHADED.fill)};
    pick.rgb = mix(pick.rgb, ${asVec3(SHADED.night)}, moon);
  } else pick.rgb *= mix(vec3(1.0), ${asVec3(SHADED.moon)}, moon);
  if (u_gray > 0.0) pick.rgb = mix(pick.rgb, vec3(lightOf(pick.rgb)) * ${asVec3(GRAYED.light)}, ${GRAYED.share} * u_gray);
  float dark = own == 2 ? 0.0 : shadeAt(under, at - off, meters, other) * (1.0 - ${(1 - SHADED.cloud).toFixed(2)} * level);
  if (dark > 0.0) {
    // What the sun has made bright is still the ground, and has its shadows too.
    bool sunlit = u_sunny > 0.0 && (${[':', '+', ';', '"', 'v', 'w', 'W'].map((one) => `glyph == ${letter(one)}`).join(' || ')});
    if (dark > ${FROM} && (sunlit || lightOf(pick.rgb) < ${SHADED.light.toFixed(2)})) {
      glyph = dark > ${SHADED.from} ? ${letter(SHADED.deep)} : ${letter(SHADED.fill)};
      pick.rgb = mix(pick.rgb * 0.35, ${asVec3(SHADED.ink)}, 0.55 + 0.45 * dark);
    } else pick.rgb *= mix(vec3(1.0), ${asVec3(SHADED.sun)}, dark);
  }
  if (own == 2 && u_tilt.z > 0.0 && max(u_dark.x, u_dark.y) > 0.0) {
    // A wall is brighter than the ground: its own characters show the shadow, and what they are of.
    float up = wallShadeAt(at, middle()) * (1.0 - ${(1 - SHADED.cloud).toFixed(2)} * level);
    pick.rgb *= mix(vec3(1.0), ${asVec3(SHADED.sun)}, up);
  }
  o_pick = vec4(pick.rgb, float(glyph + drawn) / 255.0);
}
`;
