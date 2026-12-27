/**
 * The dark that a power cut leaves over a block or a neighborhood (drawings/blackout.ts): every character
 * of what stands still there is far dimmer than by the city's own night, and colder, up to the middle
 * of the last street. What light there is keeps its characters: headlights, a flashlight, the crew's
 * lamp, and a building with a generator. What stands still among whoever moves is as dark (agents.ts).
 */
import { cutGlsl } from '../../power/mark';
import { asVec3, drawingGlsl } from '../drawings';
import { leaningGlsl, tiltGlsl } from '../tilt';

/** What is left of a color; and from how little light of its own on a place has some more, up to all. */
export const BLACKOUT = { color: [0.4, 0.44, 0.58], lit: [0.04, 0.4] } as const;

/** Needs `drawingGlsl` before it; `blackoutUniforms` sets what it asks for. */
export const leftGlsl = /* glsl */ `
uniform sampler2D u_light;     // the cells' lights, and which have no power (power/mark.ts)
uniform float u_night;         // 0-1, and 0 without a cut
// What is left of the color of what stands at a place, canvas px: all of it where there is power.
vec3 leftAt(vec2 at) {
  ivec2 cell = ivec2(floor((at + u_shift) / u_cell));
  vec4 light = texelFetch(u_light, clamp(cell, ivec2(0), textureSize(u_light, 0) - 1), 0);
  float dark = ${cutGlsl('light.b')} ? u_night * (1.0 - light.a * smoothstep(${BLACKOUT.lit.join(', ')}, light.r)) : 0.0;
  return mix(vec3(1.0), ${asVec3(BLACKOUT.color)}, dark);
}
`;

export const blackoutFragment = /* glsl */ `${drawingGlsl}${leftGlsl}${tiltGlsl}${leaningGlsl}
void main() {
  vec2 at = middle();
  // A building that leans is as dark as where it stands.
  if (u_tilt.z > 0.0) at -= vec2(seenIn(ivec2(gl_FragCoord.xy)).by) * u_box;
  o_pick = vec4(leftAt(at), 1.0);
}
`;
