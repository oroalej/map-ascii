/**
 * How what a tree casts leans with it in the wind, for the characters of the ground
 * (drawings/clouds.ts) and the scene under them (shadows.ts) alike, or one would show beside the
 * other. Nothing is cast again for it: whoever reads a shadow reads it so far to the side.
 */
import { gustGlsl } from '../life/gusts';

/** The scale of the heights in a cast's green, m: finest near the ground (shaders/shadows.ts `packHigh`). */
export const HIGH = 16;

/**
 * How far it leans, m under a press of 1 (life/gusts.ts `pressAt`), and at most: about as its crown
 * does (drawings/trees.ts `SWAY`), which no more than half leaves its place. And how high over the
 * ground a crown is, m, where the cast doesn't say, and at most: a wall may be higher.
 */
export const LEANS = { far: 1.4, most: 1.6, high: [6, 14] } as const;

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** Needs what `gustGlsl` does, and `u_perMeter`. */
export const leanGlsl = /* glsl */ `${gustGlsl}
uniform vec3 u_sunFall;        // the way shadows fall (east, south), and m of it to a m of height
// How far the shadow at a place, px and m, is off its own, px; \`high\` is what the cast has there.
vec2 leanAt(vec2 at, vec2 meters, float high) {
  // The wind presses on the tree, not on the ground it shades.
  high = high > 0.0 ? min(${float(HIGH)} * high / (1.0 - min(high, 0.95)), ${float(LEANS.high[1])}) : ${float(LEANS.high[0])};
  vec2 back = u_sunFall.xy * u_sunFall.z * high;
  vec2 lean = ${float(LEANS.far)} * pressAt(at - back * u_perMeter, meters - back);
  return lean * min(1.0, ${float(LEANS.most)} / max(length(lean), 0.001)) * u_perMeter;
}
`;
