/** Which of those who move are seen where they are, and who is under a crown or a roof (drawings/agents.ts). */
import { classId, MAX_CLASSES } from '../../classes';
import { SUB } from '../../glyphs/select';
import { CellBit } from '../../life/config';
import { leaningGlsl, openGlsl, Shown, tiltGlsl } from '../tilt';
import { Low } from './low';

export const bits = CellBit.vehicle | CellBit.person | CellBit.boat | CellBit.bird | CellBit.train;

export const subAt = (at: string) =>
  `clamp(ivec2((${at} + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_subClass, 0) - 1)`;

/** Beside a class's `CellBit`s: it lies over whoever is there, as leaves and roofs do. */
export const COVER = 1 << 10;
/** Beside an agent's: it is up where the eaves are, and of what covers the ground only leaves are over it. */
export const HIGH = 1 << 19;
/** How high up those are, m. */
const EAVES = 7;

/** Whether whoever goes on these kinds of ground may be seen on what is there. */
export const shownGlsl = /* glsl */ `${tiltGlsl}${leaningGlsl}
uniform int u_bits[${MAX_CLASSES}];
uniform sampler2D u_subAttr;
uniform sampler2D u_crowns;            // the sub-cells with the trees' crowns, whoever draws them
${openGlsl}// On a map that leans, somebody under a roof on columns is seen between them, unless it is over them.
bool under(ivec2 at) { return u_tilt.z > 0.0 && openAt(at); }
ivec2 slotOf(vec2 at) { return ivec2(floor((at + u_offset) / u_box)); }
bool leaves(vec2 at) {
  if (u_tilt.z > 0.0) return seenIn(slotOf(at)).leaves;
  return int(texelFetch(u_crowns, ${subAt('at')}, 0).r * 255.0 + 0.5) == ${classId('tree_crown')};
}
// Under a tree: also where the sky shows between its leaves.
bool shaded(vec2 at) {
  vec2 e = vec2(0.9 * u_perMeter, 0.0);
  return leaves(at) || (leaves(at - e) && leaves(at + e)) || (leaves(at - e.yx) && leaves(at + e.yx));
}
// Behind a building that leans over it (tilt.ts), as high up as it is.
bool hidden(vec2 at, int flags) { return behindHouse(slotOf(at), (flags & ${HIGH}) != 0 ? raisedOf(${EAVES}.0) : 0.0); }
// Behind the side of a bridge, for who comes out from under it on the river (low.ts).
bool underDeck(vec2 at) {
  if (u_tilt.z <= 0.0) return false;
  Seen seen = seenIn(slotOf(at));
  return seen.what == ${Shown.ground} && seen.turn >= ${Low.side} && seen.turn < ${Low.post};
}
bool roofed(ivec2 at) {
  if (under(at)) return false;
  int bits = u_bits[int(texelFetch(u_subClass, at, 0).r * 255.0 + 0.5)];
  return (bits & ${COVER}) != 0 && ((bits & ${CellBit.grounds}) == 0 || texelFetch(u_subAttr, at, 0).r > 0.0);
}
bool shown(ivec2 at, int bits) {
  if ((bits & ${CellBit.bird}) != 0 || ((bits & ${CellBit.person | CellBit.vehicle}) != 0 && under(at))) return true;
  int cls = int(texelFetch(u_subClass, at, 0).r * 255.0 + 0.5);
  return (u_bits[cls] & bits) != 0 || ((bits & ${CellBit.person}) != 0 &&
    (u_bits[cls] & ${CellBit.grounds}) != 0 && texelFetch(u_subAttr, at, 0).r == 0.0);
}
// Whether somebody whose middle is there, or either side of it where that is between two characters, is
// under a crown, a roof or a bridge: birds are over everything.
bool indoors(vec2 at, int flags) {
  vec2 e = vec2(0.4 * u_box.x, 0.0);
  return (flags & ${CellBit.bird}) == 0 && (((flags & ${CellBit.boat}) != 0 && underDeck(at)) || shaded(at - e) || shaded(at + e) || ((flags & ${HIGH}) == 0 && !shown(${subAt('at')}, flags & ${bits})));
}
// Whether nobody sees them.
bool covered(vec2 at, int flags) {
  return (flags & ${CellBit.bird}) == 0 && (hidden(at, flags) || indoors(at, flags));
}
`;
