/**
 * The dark that a storm's power cut leaves over a neighborhood (drawings/blackout.ts): every character
 * of what stands still there is far dimmer than by the city's own night, and colder, up to the middle
 * of the last street. What light there is keeps its characters: headlights, a flashlight, the crew's
 * lamp, and a building with a generator.
 */
import { cutGlsl } from '../../power/mark';
import { asVec3, drawingGlsl } from '../drawings';

/** What is left of a color; and from how little light of its own on a place has some more, up to all. */
export const BLACKOUT = { color: [0.4, 0.44, 0.58], lit: [0.04, 0.4] } as const;

export const blackoutFragment = /* glsl */ `${drawingGlsl}
uniform sampler2D u_light;     // the cells' lights, and which have no power (power/mark.ts)
uniform float u_night;
void main() {
  ivec2 cell = ivec2(floor((middle() + u_shift) / u_cell));
  vec4 light = texelFetch(u_light, clamp(cell, ivec2(0), textureSize(u_light, 0) - 1), 0);
  if (!${cutGlsl('light.b')}) discard;
  float dark = u_night * (1.0 - light.a * smoothstep(${BLACKOUT.lit.join(', ')}, light.r));
  o_pick = vec4(mix(vec3(1.0), ${asVec3(BLACKOUT.color)}, dark), 1.0);
}
`;
