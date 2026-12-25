/**
 * Moss (life/moss.ts): what turns the shaded edges of streets, walks and yards green in the rainy
 * months, in soft patches along the kerb and at the foot of walls that the sun never reaches.
 */
import { MOSS } from '../../life/moss';
import { float } from '../float';

/** Needs `placeGlsl`, `skyNoiseGlsl`, `cellHashGlsl` and `shelterGlsl` before it. */
export const mossGlsl = /* glsl */ `
uniform float u_moss;          // 0-1: how much of it there is at this time of the year
// How green a place has grown, 0-1.
float mossAt(vec2 at, vec2 meters) {
  float deep = u_moss <= 0.0 ? 0.0 : smoothstep(${MOSS.shade.map(float).join(', ')}, shadeAt(at));
  if (deep <= 0.0) return 0.0;
  // It spreads from where it always is: the more of the year it has had, the larger its patches.
  float own = 0.6 * skyNoise(meters, ${MOSS.cells[0]}, 71u) + 0.4 * skyNoise(meters, ${MOSS.cells[1]}, 72u), least = ${float(MOSS.luck[0])} - ${float(MOSS.luck[1])} * deep * u_moss;
  return u_moss * smoothstep(least, least + 0.14, own);
}
// The same on what is paved, d px inside a street or outside: along its edge, and in the darkest corners.
float mossOn(vec2 at, vec2 meters, float d) {
  float off = min(abs(d) / (${float(MOSS.creeps)} * u_perMeter), 1.0), edge = 1.0 - off * off;
  float far = d > 0.0 ? 0.0 : 0.6 * smoothstep(${float(MOSS.deep)}, 1.0, shadeAt(at));
  return edge + far <= 0.0 ? 0.0 : mossAt(at, meters) * max(edge, far);
}
vec3 mossInk(float dice) { return quiet(mix(vec3(0.14, 0.4, 0.13), vec3(0.42, 0.66, 0.2), dice), 5.0); }
int mossPart(float dice) { return dice < 0.3 ? '%' : dice < 0.55 ? ';' : dice < 0.8 ? ',' : '"'; }
`;
