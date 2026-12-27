/**
 * A wall that is seen because its building leans (tilt.ts), as every drawing on it needs it: a
 * rectangle over each wall's record (raster/wall-records.ts), and for each character on it how far
 * along the wall and how high up it is. What walls are made of is `facades.ts`; rain and floods on
 * them, `wall-weather.ts`.
 */
import { EXTENT } from '../../raster/tile-space';
import { packedGlsl } from '../packed';
import { Shown, tiltGlsl } from '../tilt';

/** What the vertex shader tells of its wall. */
export const onWallGlsl = /* glsl */ `flat in vec4 v_wall;
flat in float v_high;
flat in int v_die;
flat in ivec3 v_own;`;

/** The rectangle of each wall; `has` declares what a drawing of its own needs, and `does` sets it. */
export const leaningWallVertex = (has = '', does = '') => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_who;   // as shares (../packed.ts): a wall's ends, tile units, the building on its right
layout(location = 1) in vec2 a_more;  // its height, m, and what its building's dice are, over one bit and under another
uniform vec4 u_place;                 // tile units to canvas px: scale, offset
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
flat out vec4 v_wall;                 // both ends, canvas px
flat out float v_high;
flat out int v_die;
flat out ivec3 v_own;                 // the dice of its building, and which of its ends a tile cut
${packedGlsl}${tiltGlsl}${has}
int cut(vec2 end) { return int(any(equal(end, vec2(0.0))) || any(equal(end, vec2(${EXTENT}.0)))); }
void main() {
  vec4 who = shorts(a_who);
  vec2 more = shorts(a_more.xyxy).xy;
  vec2 a = who.xy * u_place.xy + u_place.zw, b = who.zw * u_place.xy + u_place.zw;
  v_wall = vec4(a, b);
  v_high = more.x;
  v_die = int(mod(who.x + who.y * 7.0 + who.z * 3.0, 4096.0));
  v_own = ivec3(int(more.y + 0.5) >> 1 & 4095, cut(who.xy), cut(who.zw));${does}
  vec2 along = normalize(b - a), out_ = vec2(along.y, -along.x), heart = 0.5 * (who.xy + who.zw);
  // From its foot to its top, and a character more all round. One that faces away isn't seen.
  bool right = (gl_VertexID & 1) == 1, top = gl_VertexID > 1;
  vec2 at = right ? b : a;
  float lean = leanOf(raisedOf(v_high));
  at += top ? (at - u_tilt.xy) * lean / (1.0 - lean) - out_ * u_box.y : out_ * u_box.y;
  at += along * u_box.y * (right ? 1.0 : -1.0);
  // Nor one in the margin of a tile, which its neighbor draws.
  if (dot(u_tilt.xy - a, out_) <= 0.0 || any(lessThan(heart, vec2(0.0))) || any(greaterThan(heart, vec2(${EXTENT}.0)))) at = vec2(-99.0) * u_slots;
  gl_Position = vec4((at + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** How a wall is laid out in characters, and the boards along a shop's. Needs `cellHashGlsl`. */
export const boardsGlsl = /* glsl */ `
// Whether a wall lies along the lines of the screen, or runs up it: by where its middle is from that of
// the screen, and how many characters it is long each way over how high they are.
bool liesFlat(vec2 mean, vec2 reach) { return abs(mean.y) > abs(mean.x) ? reach.y > 0.35 * reach.x : reach.x < 0.35 * reach.y; }
// How many boards there are on a wall of so many characters, how many each has, and the dice of one of
// them. As the map zooms in there are twice as many, and each has its dice from before beside a new one.
int boardsOf(int length_) { return length_ < 24 ? 1 : length_ < 52 ? 2 : length_ < 108 ? 4 : length_ < 220 ? 8 : 16; }
int boardOf(int length_) { return length_ / boardsOf(length_); }
uint boardDice(int which, int length_, int building) { return cellHash(ivec2(which * 16 / boardsOf(length_), int(cellHash(ivec2(building, 7)) & 4095u))); }
vec3 boardColor(uint dice, vec3 paints[8]) { return paints[(int(dice >> 4u) & 3) * 2]; }
`;

/** What a wall's character is measured by. Needs `builtGlsl` and `leaningGlsl`. */
export const meetsWallGlsl = /* glsl */ `// Which column of a wall is so far from its corner, on a line that leans aside with all below it.
int columnOn(int row, float far, float aside) { return int(floor(far - floor(aside * (float(row) + 0.5) + 0.5))); }
// Whether this wall is what is seen in the character round a place, and where its foot is and a place
// in its building.
bool meets(vec2 mid, Seen there, out vec2 foot, out ivec2 of) {
  vec2 along = normalize(v_wall.zw - v_wall.xy), n = vec2(along.y, -along.x), eye = mid - u_tilt.xy;
  float toward = dot(eye, n);
  foot = mid;
  of = subOf(mid - vec2(there.by) * u_box);
  if (there.what != ${Shown.wall} || abs(toward) < 0.01 || abs(highAt(of) - v_high) > 0.6) return false;
  float share = dot(mid - v_wall.xy, n) / toward, gap = toward * (leanOf(there.raised) - share) / dot(abs(n), u_box);
  foot -= eye * share;
  // The height is rounded, by which a place can be far off along the wall, but not across it. A street
  // drawn over the edge of a building has the foot far behind its wall, which is what is seen all the same.
  float far = dot(foot - v_wall.xy, along);
  return share > -0.01 && gap > -1.05 && (gap < 1.05 || share < leanOf(raisedOf(v_high)) && far > 0.0 && far < distance(v_wall.xy, v_wall.zw));
}
// Whether the edge of a roof is drawn over this character: of the wall's own, or of one before it.
bool edged(vec2 mid, ivec2 at, int b) {
  vec2 along = normalize(v_wall.zw - v_wall.xy), inward = vec2(-along.y, along.x);
  float high = raisedOf(v_high);
  if (stroke(dot(mid - vec2(riseAt(mid, high)) * u_box - v_wall.xy, inward), inward) >= 0) return true;
  // What is before it is on its side toward the middle of the screen.
  at[b] -= mid[b] > u_tilt[b] ? 1 : -1;
  Seen there = seenIn(at);
  return there.what == ${Shown.roof} && abs(there.raised - high) > 0.6;
}
`;

/**
 * Needs `boardsGlsl` too. The lines of a main() that measure the wall round `mid`, whose foot is at `foot`: discards what is
 * past its corners. The character is `here[a]` along the screen and `here[b]` up it, both in
 * characters, of a wall of `rows` and `count`.
 */
export const layWallGlsl = /* glsl */ `  vec2 along = v_wall.zw - v_wall.xy, eye = mid - u_tilt.xy;
  float size = length(along), high = v_high;
  along /= size;
  vec2 n = vec2(along.y, -along.x);
  // Its height is in lines and its length in columns, or where it runs up the screen the other way
  // round: a is which of x and y is along it, and b which is up it.
  vec2 up = eye / u_box, mean = (0.5 * (v_wall.xy + v_wall.zw) - u_tilt.xy) / u_box, reach = abs(n) * u_box;
  bool lies = liesFlat(mean, reach);
  int a = lies ? 0 : 1, b = 1 - a;
  // In characters of the screen: this one, the wall's foot below it, and its corners, which stay where
  // they are through a pan; and the way along it to the next character, px, and how far that is, m.
  vec2 here = (mid + u_offset) / u_box, base = (foot + u_offset) / u_box, heart = (u_tilt.xy + u_offset) / u_box;
  bool back = along[a] < 0.0;
  vec2 from = ((back ? v_wall.zw : v_wall.xy) + u_offset) / u_box, to = ((back ? v_wall.xy : v_wall.zw) + u_offset) / u_box;
  float first = from[a], long_ = to[a] - first, before = base[a] - first, after = to[a] - base[a];
  if (min(before, after) < -0.7) discard;
  vec2 next = along * u_box[a] / along[a];
  float across = u_box[a] / u_perMeter, way = mean[b] > 0.0 ? 1.0 : -1.0, slope = next[b] / u_box[b];
  // From its middle: of how many characters its height is, and by how many it leans aside with each.
  vec2 center = 0.5 * (from + to);
  float lean = leanOf(raisedOf(high)), out_ = lean / (1.0 - lean), aside = (center - heart)[a] / max(abs((center - heart)[b]), 0.5);
  int rows = max(int(abs((center - heart)[b]) * out_ + 0.5), 1), count = rows;`;
