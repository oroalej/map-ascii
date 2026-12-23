/**
 * The shadows of clouds over the map's characters (drawings/clouds.ts). A shadow is no layer over the
 * picture: each character of the ground that lies in one has a darker and colder color, and some have
 * a thinner character. Its rim is ragged: whether a character there is in it, half or not yet goes by
 * a die of its own, so that a shadow passes over the city character by character.
 */
import { MAX_CLASSES } from '../../classes';
import { OCTAVES, skyNoiseGlsl } from '../../life/sky';
import { asVec3, drawingGlsl, letter } from '../drawings';
import { cellHashGlsl } from '../hash';

/** What is left of a color in a shadow: less of the warm light than of the sky's. */
export const SHADED = {
  color: [0.62, 0.67, 0.8],
  /** Whoever moves is in it too, but stays easy to see. */
  life: [0.7, 0.74, 0.84],
} as const;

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

/** The clouds over the ground, for whoever knows a place on it in meters. Needs `skyNoiseGlsl`. */
export const cloudyGlsl = /* glsl */ `
uniform float u_cloudCover;
uniform uint u_cloudSeed;
uniform vec2 u_cloudOffset;
uniform float u_cloudDepth;    // 0-1: how much the sun has to lose there
float cloudedAt(vec2 meters) {
  return u_cloudDepth > 0.0 ? cloudShadow(meters - u_cloudOffset, u_cloudCover, u_cloudSeed, ${OCTAVES.length}) : 0.0;
}
`;

export const cloudFragment = () => /* glsl */ `${drawingGlsl}
uniform sampler2D u_ground;    // the picks of all that stands still
uniform vec2 u_shake;          // how many characters it is off its place
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform int u_grows[${MAX_CLASSES}];   // whether a class has the characters below
${cellHashGlsl}
${skyNoiseGlsl}
${cloudyGlsl}
int thinned(int glyph, float dice) {
${THINNER.map(([from, to, share]) => `  if (glyph == ${letter(from)}) return dice < ${share.toFixed(2)} ? ${letter(to)} : glyph;`).join('\n')}
  return glyph;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy), from = at - ivec2(u_shake);
  // What has no ground to come from keeps its own (ascii.ts).
  if (from != clamp(from, ivec2(0), textureSize(u_ground, 0) - 1)) from = at;
  vec4 pick = texelFetch(u_ground, from, 0);
  o_pick = pick;
  vec2 meters = u_meterOrigin + (middle() + u_shift) / u_cell * u_meterStep;
  float shade = cloudedAt(meters);
  if (shade <= 0.0) return;
  uint hash = cellHash(site() + ivec2(131, 57));
  float dice = float(hash & 255u) / 255.0, other = float(hash >> 8u & 255u) / 255.0;
  // Half in it, and all.
  shade += 0.5 * dice - 0.25;
  float level = shade > 0.74 ? 1.0 : shade > 0.25 ? 0.5 : 0.0;
  int code = int(pick.a * 255.0 + 0.5), drawn = code & 128;
  bool thin = other < level * u_cloudDepth && u_grows[classAt(middle())] != 0;
  int glyph = thin ? thinned(code - drawn, dice) : code - drawn;
  o_pick = vec4(pick.rgb * mix(vec3(1.0), ${asVec3(SHADED.color)}, level * u_cloudDepth), float(glyph + drawn) / 255.0);
}
`;
