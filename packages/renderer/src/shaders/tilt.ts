/**
 * What leans away from the middle of the screen (tilt.ts), character by character. Things move by
 * whole characters, so a roof keeps those it has: a pan changes only the few where a building comes to
 * lean by one more.
 */
import { Flags } from '../classes';
import { SKY } from '../life/sky';
import { TILT } from '../tilt';
import { float } from './float';

/**
 * What a character shows once buildings lean (`tiltFragment`), in the alpha's low bits; a `thing` is
 * whatever else stands there (shaders/drawings/upright.ts).
 */
export const Shown = { ground: 0, roof: 1, wall: 2, thing: 3 } as const;
/**
 * In the same alpha: a wall's way out, in so many steps; on the ground, in the same bits, what of a river
 * under the streets is seen (shaders/drawings/low.ts `Low`); of a `thing`, whether it `covers` the ground,
 * as crops do, and is in the shade that falls there; and whether leaves are over it all.
 */
export const SHOWN = { turns: 32, covers: 4, leaves: 128 } as const;
/** Steps of height to a meter, in the blue: what the height counts as (tilt.ts `raisedOf`). */
export const HIGH = 4;

/** Needs `u_box`. */
export const tiltGlsl = /* glsl */ `
uniform vec3 u_tilt;           // the middle of the screen, canvas px, and tilt.ts \`each\`; 0: nothing leans
// What a building's height counts as, m (tilt.ts), and a tree's.
float raisedOf(float high) {
  high = min(high, ${float(TILT.tallest)});
  return high * (${float(TILT.relief)} + ${float(TILT.walls[0])} / (high + ${float(TILT.walls[1])}));
}
float raisedTree(float high) { return ${float(TILT.relief)} * min(high, ${float(TILT.tallest)}); }
// By how many characters what counts as so high is out of its place, where it is seen at.
float leanOf(float raised) { return min(u_tilt.z * raised, ${float(TILT.most)}); }
ivec2 riseAt(vec2 at, float raised) { return ivec2(floor((at - u_tilt.xy) * leanOf(raised) / u_box + 0.5)); }
// The same, for what stands on this place on the ground.
ivec2 liftAt(vec2 foot, float raised) {
  float lean = leanOf(raised);
  return ivec2(floor((foot - u_tilt.xy) * lean / (1.0 - lean) / u_box + 0.5));
}
`;

/** The way back. */
export const heightGlsl = /* glsl */ `// How high on a building it is, m, that counts as so high: turned round from \`raisedOf\`.
float heightOf(float raised) {
  float b = ${float(TILT.relief * TILT.walls[1] + TILT.walls[0])} - raised;
  return (sqrt(b * b + ${float(4 * TILT.relief * TILT.walls[1])} * raised) - b) / ${float(2 * TILT.relief)};
}
`;

/** What each character shows, from drawings/tilt.ts, where `u_tilt` says that anything leans. */
export const leaningGlsl = /* glsl */ `
uniform sampler2D u_shown;     // how far off what is seen stands, and how high; and what it is
struct Seen { ivec2 by; float raised; int what; int turn; bool leaves; }; // the first two of what stands
Seen seenIn(ivec2 slot) {
  ivec4 at = ivec4(texelFetch(u_shown, clamp(slot, ivec2(0), textureSize(u_shown, 0) - 1), 0) * 255.0 + 0.5);
  bool built = (at.w & 3) != ${Shown.ground};
  return Seen(built ? at.xy - 128 : ivec2(0), built ? float(at.z) / ${HIGH}.0 : 0.0, at.w & 3, at.w >> 2 & ${SHOWN.turns - 1}, at.w >= ${SHOWN.leaves});
}
// Whether a building, or anything else that stands, leans over what counts as so high there.
bool behindHouse(ivec2 slot, float raised) {
  if (u_tilt.z <= 0.0) return false;
  Seen seen = seenIn(slot);
  return seen.what != ${Shown.ground} && seen.raised > raised;
}
`;

/** Whether a building's roof is on columns, with no walls under it (raster/raised-records.ts). Needs `u_subAttr`. */
export const openGlsl = /* glsl */ `
bool openAt(ivec2 sub) {
  vec4 attr = texelFetch(u_subAttr, sub, 0);
  return attr.r > 0.0 && (int(attr.g * 255.0 + 0.5) & ${Flags.open}) != 0;
}
`;

/**
 * Such a roof hides what goes on under it wherever the map is looked at from, so from close by only its
 * edge and its beams are there: how far apart those are, m, and up to how much ground a character
 * covers, m.
 */
export const BEAMS = { apart: 5, cells: 9, close: 0.95 } as const;
/** Needs `openGlsl`, `builtGlsl`, and where the meters are counted from. */
export const beamsGlsl = /* glsl */ `
// How far a place on such a roof is past its nearest beams, canvas px: along it, and across.
vec2 beamsAt(vec2 at, vec2 ridge) {
  float pitch = max(${BEAMS.apart}.0, ${BEAMS.cells}.0 * u_box.x / u_perMeter);
  vec2 on = mod(u_meterOrigin + (at + u_shift) / u_cell * u_meterStep, ${SKY.wrap}.0) * mat2(ridge, vec2(-ridge.y, ridge.x)) / pitch;
  return (on - floor(on + 0.5)) * pitch * u_perMeter;
}
// Whether a line has a character in this box, as \`stroke\` draws it (shaders/drawings/roofs.ts).
bool strikes(float off, vec2 n) {
  vec2 s = n * u_box;
  bool steep = abs(s.x) >= abs(s.y);
  if (!steep) s = s.yx;
  float at = -off / s.x;
  return !steep && abs(s.y) <= 0.68 * abs(s.x) ? at > -0.31 && at <= 0.69 : at > -0.5 && at <= 0.5;
}
vec2 ridgeAt(ivec2 sub) {
  float turn = texelFetch(u_subAttr, sub, 0).b * 3.14159265;
  return vec2(cos(turn), sin(turn));
}
// Whether all round a character there is as much of it: its edge is closed.
bool withinRoof(vec2 at, float high) {
  return stands(at + vec2(u_box.x, 0.0), high) && stands(at - vec2(u_box.x, 0.0), high) && stands(at + vec2(0.0, u_box.y), high) && stands(at - vec2(0.0, u_box.y), high);
}
bool beamed(ivec2 sub) { return u_box.x / u_perMeter < ${BEAMS.close} && openAt(sub); }
// Whether one looks through it there.
bool throughRoof(vec2 at, float high) {
  ivec2 sub = subOf(at);
  if (!beamed(sub) || !withinRoof(at, high)) return false;
  vec2 ridge = ridgeAt(sub), off = beamsAt(at, ridge);
  return !strikes(off.x, ridge) && !strikes(off.y, vec2(-ridge.y, ridge.x));
}
`;
