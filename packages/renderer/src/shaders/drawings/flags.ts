/** The air over what stands on the ground, for a vertex shader; and what it makes of a flag. */
import { gustGlsl } from '../../life/gusts';
import { skyNoiseGlsl } from '../../life/sky';
import { cellHashGlsl } from '../hash';

/** Needs `u_shift` and `u_cell` before it; `windUniforms` sets the rest. */
export const flagGlsl = /* glsl */ `
uniform float u_time;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
${cellHashGlsl}
${skyNoiseGlsl}
${gustGlsl}
vec2 airAt(vec2 at) { return pressAt(at, u_meterOrigin + (at + u_shift) / u_cell * u_meterStep); }
// Which look a flag has (drawings/furniture.ts FLOWN) in the air that presses on it; no two flags
// next to each other keep the same time.
int flagLook(vec2 press, int which) {
  // How far it is lifted: a little by any wind, and out by a gust.
  float lift = 0.4 * u_wind + length(press);
  if (lift == 0.0) return 0;
  if (lift < 0.2) return 1;
  int look = press.x + 0.01 * u_windDir.x < 0.0 ? 7 : 2;
  return lift < 0.36 ? look : look + 1 + ((int(u_time * 3.0) + which) & 3);
}
`;
