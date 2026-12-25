/**
 * The mountain's morning shadow over the map's characters, one fragment to each (horizon.ts): it only
 * changes their colors. In it all is cool and dim, with nothing but the sky's light; past its edge the
 * first sun is warm, and warmest right along it. The edge is as soft as the sun is wide, which is some
 * hundred meters of ground: there every character is in it or out of it by a die of its own.
 */
import { skyNoiseGlsl } from '../life/sky';
import { drawingGlsl, letters } from '../shaders/drawings';
import { cellHashGlsl } from '../shaders/hash';
import { SHADOW } from './horizon';

export const SHADE_INK = {
  /** What it leaves of a character's color from afar, and close up, where there is more to read. */
  far: [0.48, 0.57, 0.87],
  near: [0.6, 0.69, 0.94],
  /** What the first sun makes of the rest, and right at the edge. */
  sun: [1.22, 1.02, 0.72],
  edge: [1.7, 1.28, 0.74],
  /** How wide that edge is, in degrees of the sun's way. */
  wide: 0.9,
  /** Trees, houses and small ridges make it ragged, by so many degrees, in patches of so many cells to the sky's wrap. */
  ragged: [0.5, 60],
} as const;

const vec3 = (color: readonly number[]) =>
  `vec3(${color.map((part) => part.toFixed(3)).join(', ')})`;
const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** Needs `u_span`; how far the land is over the sun at a place, degrees. */
export const overGlsl = /* glsl */ `
uniform sampler2D u_over;      // how far the land stands over the sun, 128 at none
uniform float u_shade;         // 0-1: how plain the mountain's shadow is
float overAt(vec2 at) {
  return (textureLod(u_over, at / u_span, 0.0).r * 255.0 - 128.0) / 127.0 * ${float(SHADOW.span)};
}
`;

export const mountainShadeFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
${skyNoiseGlsl}
uniform vec2 u_corner;         // where the relief's north-west corner is, canvas px
uniform vec2 u_metersPerPx;
uniform vec2 u_span;           // how far it goes, m
uniform float u_warm;          // 0-1: how much of the first sun's color there is past the shadow
uniform float u_near;          // 0 close up, 1 from afar
${overGlsl}
void main() {
  if (sparked(sceneAt(middle(), 0.0))) discard;
  vec2 at = (middle() - u_corner) * u_metersPerPx;
  float die = float(cellHash(site() + ivec2(31, 77)) & 255u) / 255.0;
  float over = overAt(at) + ${float(SHADE_INK.ragged[0])} * (skyNoise(at, ${SHADE_INK.ragged[1]}, 9u) + 0.4 * skyNoise(at, ${4 * SHADE_INK.ragged[1]}, 10u) - 0.7);
  float shade = clamp((over + ${float(SHADOW.sun)} * (die - 0.5)) / 0.16 + 0.5, 0.0, 1.0);
  float edge = exp(-over * over / ${float(SHADE_INK.wide ** 2)});
  vec3 sun = mix(vec3(1.0), mix(${vec3(SHADE_INK.sun)}, ${vec3(SHADE_INK.edge)}, edge), u_warm);
  vec3 dim = mix(vec3(1.0), mix(${vec3(SHADE_INK.near)}, ${vec3(SHADE_INK.far)}, u_near), u_shade);
  // Blended as twice what is there times this, so that the sun can also make it brighter.
  o_pick = vec4(0.5 * mix(sun, dim, shade), 1.0);
}
`);
