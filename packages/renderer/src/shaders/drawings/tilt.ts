/**
 * What each character of the map shows once buildings lean away from its middle (drawings/tilt.ts):
 * the ground, a roof, or a wall between the two, and by how many characters what is seen there is out
 * of its place; and of the ground, what of a river under the streets (low.ts). A line of sight goes down from over the tallest roofs, by the cells' own record of
 * what stands where, until it meets something.
 */
import { classId } from '../../classes';
import { raisedOf, TILT } from '../../tilt';
import { drawingGlsl } from '../drawings';
import { beamsGlsl, HIGH, openGlsl, SHOWN, Shown, tiltGlsl } from '../tilt';
import { lowGlsl, seenDownGlsl } from './low';
import { builtGlsl } from './roofs';

/** Of a tree's height, how high the middle of its crown is. */
export const CROWN = TILT.crown;
/** How many steps a line of sight takes at most, on the largest of screens. */
const STEPS = 160;
/** What the tallest roofs count as. */
const TOP = raisedOf(TILT.tallest).toFixed(3);

export const tiltFragment = () => /* glsl */ `${drawingGlsl}
${builtGlsl}
${tiltGlsl}${openGlsl}
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
${beamsGlsl}
${lowGlsl}
${seenDownGlsl}
uniform sampler2D u_crowns;    // the sub-cells with the trees' crowns
uniform sampler2D u_crownAttr;
// How high the middle of the crown there counts as, or 0.
float crownAt(vec2 at) {
  ivec2 sub = subOf(at);
  return int(texelFetch(u_crowns, sub, 0).r * 255.0 + 0.5) == ${classId('tree_crown')} ? raisedTree(texelFetch(u_crownAttr, sub, 0).r * 255.0 * ${CROWN}) : 0.0;
}
vec2 from(vec2 mid, float raised) { return mid - vec2(riseAt(mid, raised)) * u_box; }
// Which way out a wall faces: along or across its roof, and to the middle of the screen.
float turnOf(vec2 at, float high) {
  float angle = texelFetch(u_subAttr, subOf(at), 0).b * 3.14159265;
  vec2 along = vec2(cos(angle), sin(angle)), side = vec2(-along.y, along.x), in_ = u_tilt.xy - at;
  along *= sign(dot(along, in_) + 1e-4);
  side *= sign(dot(side, in_) + 1e-4);
  // As far as a character that is in the building can be from its wall. Each is tried from a little
  // way in from the other: along a slanted wall, the next character may be out of it.
  vec2 end = along * 1.1 * dot(abs(along), u_box), flank = side * 1.1 * dot(abs(side), u_box);
  bool ends = highAt(subOf(at + end - 0.6 * flank)) < high - 0.6;
  bool sides = highAt(subOf(at + flank - 0.6 * end)) < high - 0.6;
  vec2 way = ends == sides ? (dot(along, in_) > dot(side, in_) ? along : side) : ends ? along : side;
  return fract(atan(way.y, way.x) / 6.2831853 + 1.0);
}
void main() {
  vec2 mid = middle(), out_ = abs(mid - u_tilt.xy) / u_box;
  int steps = min(int(ceil(2.0 * max(out_.x, out_.y) * leanOf(${TOP}))), ${STEPS});
  float each = steps > 0 ? ${TOP} / float(steps) : 0.0;
  int what = ${Shown.ground};
  float seen = 0.0, turn = 0.0, leaves = 0.0;
  ivec2 by = ivec2(0);
  for (int i = steps; i >= 0 && what == ${Shown.ground}; i--) {
    float eye = float(i) * each, below = i > 0 ? eye - each : -1.0;
    vec2 at = from(mid, eye);
    float crown = crownAt(at);
    if (crown > below && crown > 0.0 && (crown <= eye || i == steps) && crownAt(from(mid, crown)) > 0.0) leaves = max(leaves, crown);
    float high = highAt(subOf(at)), raised = raisedOf(high);
    if (raised <= max(below, 0.0)) continue;
    vec2 roof = from(mid, raised);
    if (stands(roof, high)) {
      if (throughRoof(roof, high)) continue;
      what = ${Shown.roof};
      seen = raised;
      by = riseAt(mid, raised);
    } else if (raised >= eye && !openAt(subOf(at))) {
      what = ${Shown.wall};
      seen = eye;
      by = riseAt(mid, eye);
      turn = turnOf(at, high);
    }
  }
  // Of leaves over the ground, where their tree stands, for the pointer (tilt-read.ts).
  if (what == ${Shown.ground} && leaves > 0.0) {
    seen = leaves;
    by = riseAt(mid, leaves);
  }
  int way = what == ${Shown.ground} ? seenDown(mid) : int(turn * ${SHOWN.turns}.0 + 0.5) % ${SHOWN.turns};
  int code = what | way << 2 | (leaves > 0.0 ? ${SHOWN.leaves} : 0);
  o_pick = vec4(vec2(by + 128), floor(seen * ${HIGH}.0 + 0.5), code) / 255.0;
}
`;

/** Only where a building is seen: the rest is the ground's own (drawings/tilt.ts `markLeans`). */
export const leansFragment = /* glsl */ `#version 300 es
precision highp float;
uniform highp sampler2D u_shown;
out vec4 o_color;
void main() {
  if ((int(texelFetch(u_shown, ivec2(gl_FragCoord.xy), 0).a * 255.0 + 0.5) & 3) == ${Shown.ground}) discard;
  o_color = vec4(0.0);
}
`;
