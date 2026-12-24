/**
 * How what a tree casts leans with it in the wind, and swings when the visitor shakes it, for the
 * characters of the ground (drawings/clouds.ts) and the scene under them (shadows.ts) alike, or one
 * would show beside the other. Nothing is cast again for it: whoever reads a shadow reads it so far to the side.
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

/** How many shaken trees' shadows swing at once (touch/swing.ts). */
export const SWINGS = 3;

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** Needs what `gustGlsl` does, and `u_perMeter`. */
export const leanGlsl = /* glsl */ `${gustGlsl}
uniform vec3 u_sunFall;        // the way shadows fall (east, south), and m of it to a m of height
uniform vec4 u_swings[${SWINGS}];      // where the shadow of a shaken tree lies, px, and how far it reaches along its fall and across
uniform vec2 u_swung[${SWINGS}];       // how far its boughs swing now, px, and those that are late
// The middle of a crown gives way less than its rim, and each part of it in its own time: all of it
// at once would be a sheet somebody pulls about.
vec2 swingAt(vec2 at) {
  vec2 swing = vec2(0.0);
  for (int i = 0; i < ${SWINGS}; i++) {
    if (u_swings[i].z <= 0.0) continue;
    vec2 off = at - u_swings[i].xy;
    vec2 d = vec2(dot(off, u_sunFall.xy), dot(off, vec2(-u_sunFall.y, u_sunFall.x))) / u_swings[i].zw;
    float r = dot(d, d);
    if (r > 2.0) continue;
    float bough = 0.5 + 0.5 * sin(dot(d, vec2(4.1, 5.3))), late = mix(u_swung[i].x, u_swung[i].y, bough);
    float early = mix(u_swung[i].y, u_swung[i].x, bough);
    swing += (0.3 + 0.7 * min(r, 1.0)) * (1.0 - smoothstep(1.2, 2.0, r)) * vec2(late, 0.35 * early * sin(dot(d, vec2(5.0, -3.0))));
  }
  return swing;
}
// How far the shadow at a place, px and m, is off its own, px; \`high\` is what the cast has there.
vec2 leanAt(vec2 at, vec2 meters, float high) {
  // The wind presses on the tree, not on the ground it shades.
  high = high > 0.0 ? min(${float(HIGH)} * high / (1.0 - min(high, 0.95)), ${float(LEANS.high[1])}) : ${float(LEANS.high[0])};
  vec2 back = u_sunFall.xy * u_sunFall.z * high;
  vec2 lean = ${float(LEANS.far)} * pressAt(at - back * u_perMeter, meters - back);
  return lean * min(1.0, ${float(LEANS.most)} / max(length(lean), 0.001)) * u_perMeter + swingAt(at);
}
`;
