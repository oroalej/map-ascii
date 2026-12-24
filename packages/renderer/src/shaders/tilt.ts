/**
 * What leans away from the middle of the screen (tilt.ts), character by character. Things move by
 * whole characters, so a roof keeps those it has: a pan changes only the few where a building comes to
 * lean by one more.
 */
import { TILT } from '../tilt';

/** What a character shows once buildings lean (`tiltFragment`), in the alpha's low bits. */
export const Shown = { ground: 0, roof: 1, wall: 2 } as const;
/** In the same alpha: a wall's way out, in so many steps; and whether leaves are over it all. */
export const SHOWN = { turns: 32, leaves: 128 } as const;
/** Steps of height to a meter, in the blue. */
export const HIGH = 6;

/** Needs `u_box`. */
export const tiltGlsl = /* glsl */ `
uniform vec3 u_tilt;           // the middle of the screen, canvas px, and tilt.ts \`each\`; 0: nothing leans
// By how many characters what is so high over the ground is out of its place, where it is seen at.
float leanOf(float high) { return min(u_tilt.z * min(high, ${TILT.tallest}.0), ${TILT.most}); }
ivec2 riseAt(vec2 at, float high) { return ivec2(floor((at - u_tilt.xy) * leanOf(high) / u_box + 0.5)); }
// The same, for what stands on this place on the ground.
ivec2 liftAt(vec2 foot, float high) {
  float lean = leanOf(high);
  return ivec2(floor((foot - u_tilt.xy) * lean / (1.0 - lean) / u_box + 0.5));
}
`;

/** What each character shows, from drawings/tilt.ts, where `u_tilt` says that anything leans. */
export const leaningGlsl = /* glsl */ `
uniform sampler2D u_shown;     // how far off what is seen stands, and how high; and what it is
struct Seen { ivec2 by; float high; int what; int turn; bool leaves; }; // the first two of a building
Seen seenIn(ivec2 slot) {
  ivec4 at = ivec4(texelFetch(u_shown, clamp(slot, ivec2(0), textureSize(u_shown, 0) - 1), 0) * 255.0 + 0.5);
  bool built = (at.w & 3) != ${Shown.ground};
  return Seen(built ? at.xy - 128 : ivec2(0), built ? float(at.z) / ${HIGH}.0 : 0.0, at.w & 3, at.w >> 2 & ${SHOWN.turns - 1}, at.w >= ${SHOWN.leaves});
}
// Whether a building leans over what is so high there.
bool behindHouse(ivec2 slot, float high) {
  if (u_tilt.z <= 0.0) return false;
  Seen seen = seenIn(slot);
  return seen.what != ${Shown.ground} && seen.high > high;
}
`;
