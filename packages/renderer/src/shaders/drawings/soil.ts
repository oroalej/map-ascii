/** Has bare earth in the color of its soil, where the pack says so (`quarters.soils`). */
import { float } from '../float';

/** How bright the earth is drawn whose color a soil takes, 0–1. */
const EARTH = 0.64;

export const soilGlsl = /* glsl */ `
uniform sampler2D u_uplands;   // how much of the soil is the uplands', 0-1
uniform vec4 u_soilPlace;      // its corner on the canvas, px, and one over its size
uniform vec3 u_soils[2];       // the plain's and the uplands' color, or black where nobody knows
vec3 soiled(vec3 ink, vec2 at) {
  if (u_soils[0].r <= 0.0) return ink;
  float share = textureLod(u_uplands, (at - u_soilPlace.xy) * u_soilPlace.zw, 0.0).r;
  return mix(u_soils[0], u_soils[1], share) * max(ink.r, max(ink.g, ink.b)) / ${float(EARTH)};
}
`;
