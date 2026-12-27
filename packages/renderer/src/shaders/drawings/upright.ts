/**
 * Whatever stands on the map and leans with it, but for buildings and trees (drawings/upright.ts): a
 * record is a line, a flat piece or a stamp, somewhere over the ground, and is seen from the middle of
 * the screen as a roof is (shaders/tilt.ts). `uprightFragment` runs once a character. What is nearer to
 * the eye, and so higher, is over what is lower: among these by the depth buffer, and next to a
 * building by `behindHouse`. With `u_tells` it writes the same characters into `u_shown`, for the
 * trees, whoever goes by and the pointer.
 */
import { lampTintGlsl } from '../../life/lights';
import { drawingGlsl, letter, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { HIGH, leaningGlsl, Shown, tiltGlsl } from '../tilt';
import { flagGlsl } from './flags';
import { Moves, strokeGlsl } from './streets';

/** What a record is, in the low bits of its first look. */
export const Upright = { sheet: 0, line: 1, stamp: 2 } as const;
/** How many kinds there are; the number over that is how often a picture repeats, or a lamp's tint. */
export const KINDS = 4;
/** In place of how often a picture repeats: it is as large as it is drawn, in the middle, and round it goes on what is in its first corner. */
export const FITTED = 255;
/** The same: only the half of the piece by its first corner is there, up to the line from its second to its third. */
export const HALVED = 254;
/** What a side has no picture by, in the second look: it is seen through from there. */
export const NOTHING = 255;

/** From so far below 0 on what is `lit` is so in parts (drawings/upright.ts `patterned`). */
export const PATTERNED = 2;
/** How many parts, and in how many steps over the darkest, which is so bright. */
export const PATTERN = { across: 4, down: 2, steps: 6 } as const;
const DARKEST = 0.45;

/** A bit for each character of the atlas that names on walls are of. */
const ofNames = [0, 0, 0, 0];
for (const of of 'ABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789')
  ofNames[letter(of) >> 5] = (ofNames[letter(of) >> 5]! | (1 << (letter(of) & 31))) >>> 0;

/** From how many rows on that the edge of a board leans out the words that hang from it are read, and not its own. */
const UNDER = 5;

/** What finds where a record is seen, in a vertex shader: `raise`. Also of what is on roofs (roof-things.ts). */
export const raiseGlsl = /* glsl */ `
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_sun;                    // the way to it over the ground, east and south
uniform sampler2D u_places;            // a picture's columns, rows and first row in the sheet, by its size
uniform float u_lamps;                 // how far the streetlights are on
uniform int u_large;                   // which size stamps are
flat out int v_kind;
flat out ivec4 v_picture;              // columns, rows, first row; how often it repeats; or a line's character
flat out ivec2 v_first;                // a stamp's first character; more than 0 for a flat piece whose picture isn't stretched, and for a wire
flat out vec3 v_ink;
flat out float v_light;                // how much of the day a side has
flat out float v_shine;
flat out int v_tint;
flat out vec4 v_ends;                  // of a line, canvas px; or where the middle of an unstretched picture is, characters, and how its rows go on
flat out vec4 v_feet;                  // and where its ends are over
flat out vec2 v_high;                  // and how high they count as
out vec4 v_on;                         // along and down its picture on a flat piece, how high that counts as, and half how far along the piece
out vec2 v_foot;                       // and what it is over
${tiltGlsl}
${flagGlsl}
// Where what is so high over a place is seen: by whole characters, so that it keeps still.
vec2 seenOf(vec2 foot, float high) { return foot + vec2(liftAt(foot, raisedOf(high))) * u_box; }
// As a wire hangs: as near as it can be told, without steps.
vec2 leansTo(vec2 foot, float raised) {
  float lean = leanOf(raised);
  return (foot - u_tilt.xy) * lean / (1.0 - lean);
}
ivec4 pictureOf(int which, int size) {
  ivec4 place = ivec4(texelFetch(u_places, ivec2(which, size), 0) * 255.0 + 0.5);
  return ivec4(place.xy, place.z | place.w << 8, 1);
}
void line(vec2 q, vec2 a, vec2 b) {
  v_kind = ${Upright.line};
  v_ends = vec4(a, b);
  vec2 to = mix(min(a, b) - 1.5 * u_box, max(a, b) + 1.5 * u_box, q);
  gl_Position = vec4((to + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
// A record (\`Uprights\`): one of its \`units\` is so many canvas px, counted from \`origin\` and \`floor_\` m up. \`corner_\` of the four that it is drawn with.
void raise(int corner_, mat2 units, vec2 origin, float floor_, vec3 at, vec3 along_, vec3 up_, vec4 look_) {
  vec2 q = vec2(corner_ & 1, corner_ >> 1);
  int look = int(look_.x + 0.5), more = look / ${KINDS}, pictures = int(look_.y + 0.5), color = int(look_.w);
  at.z += floor_;
  v_kind = look % ${KINDS};
  v_ink = vec3(color >> 16, color >> 8 & 255, color & 255) / 255.0;
  v_shine = look_.z;
  v_tint = 0;
  v_light = 1.0;
  v_picture = ivec4(0);
  v_first = ivec2(0);
  v_ends = v_feet = vec4(0.0);
  v_high = vec2(0.0);
  v_on = vec4(0.0);
  v_foot = vec2(0.0);
  gl_Position = vec4(-9.0, -9.0, 0.0, 1.0);

  if (v_kind == ${Upright.line}) {
    vec2 from = origin + units * at.xy, to = from + units * along_.xy;
    vec2 a = seenOf(from, at.z), b = seenOf(to, at.z + along_.z);
    vec2 ends[2];
    for (int i = 0; i < 2; i++) {
      float t = i == 0 ? up_.x : up_.y, high = at.z + along_.z * t, hangs = raisedOf(high - 4.0 * up_.z * t * (1.0 - t));
      vec2 foot = mix(from, to, t);
      ends[i] = mix(a, b, t) + (up_.z > 0.0 ? leansTo(foot, hangs) - leansTo(foot, raisedOf(high)) : vec2(0.0));
      v_high[i] = hangs;
      if (i == 0) v_feet.xy = foot;
      else v_feet.zw = foot;
    }
    v_first.x = int(up_.z > 0.0);
    // One of a single character, or with a row of them in its middle.
    if (pictures > 255) v_picture = pictureOf(pictures - 256, 0);
    else v_picture.x = pictures;
    line(q, ends[0], ends[1]);
    return;
  }

  vec2 foot = origin + units * at.xy;
  if (v_kind == ${Upright.stamp}) {
    v_picture = pictureOf(pictures & 255, u_large);
    if (v_picture.x == 0) return;
    // One that moves has the look of its moment (shaders/drawings/streets.ts \`Moves\`).
    int shows = pictures >> 8, moves = int(along_.x + 0.5);
    if (moves == ${Moves.flies}) shows = flagLook(airAt(foot), int(along_.y));
    else if (moves == ${Moves.spins}) shows = int(u_time * 3.0 + along_.y) % int(along_.z + 0.5);
    else if (moves != ${Moves.none}) {
      v_shine = 0.0;
      if (u_lamps > 0.0) shows = int(u_time * (moves == ${Moves.runs} ? 1.6 : 0.7) + 0.3 * along_.y) % int(along_.z + 0.5);
    }
    v_picture.z += shows * v_picture.y;
    v_tint = more;
    vec2 size = vec2(v_picture.xy);
    v_first = ivec2(floor((seenOf(foot, at.z) + u_offset) / u_box) - floor(size * 0.5));
    v_high = vec2(raisedOf(at.z));
    v_feet = foot.xyxy;
    gl_Position = vec4((vec2(v_first) + q * size) / u_slots * 2.0 - 1.0, 0.0, 1.0);
    return;
  }

  // The four corners as they are seen.
  vec2 seen[4], feet[4];
  float raised[4];
  for (int i = 0; i < 4; i++) {
    vec3 corner = at + along_ * float(i & 1) + up_ * float(i >> 1);
    feet[i] = origin + units * corner.xy;
    raised[i] = raisedOf(corner.z);
    seen[i] = seenOf(feet[i], corner.z);
  }
  vec2 along = (seen[1] - seen[0]) / u_box, up = (seen[2] - seen[0]) / u_box;
  float turn = along.x * up.y - along.y * up.x, wide = max(length(along), length(up));
  if (abs(turn) < 0.8 * wide || wide < 0.8) {
    // From right above, or along it, there is only its edge.
    if (wide < 0.8) return;
    int from = 2, to = 3;
    if (length(up) > length(along)) {
      from = 0;
      to = 2;
    }
    vec2 way = seen[to] - seen[from];
    for (int i = 0; i < 4; i++) {
      if (dot(seen[i] - seen[from], way) < 0.0) from = i;
      if (dot(seen[i] - seen[to], way) > 0.0) to = i;
    }
    v_high = vec2(raised[from], raised[to]);
    v_feet = vec4(feet[from], feet[to]);
    v_picture.x = 0;
    // Whether it is seen from its end to where it begins.
    v_first.y = (from & 1) > (to & 1) ? 1 : 0;
    if (v_shine > 0.0) v_shine += 1.0;
    line(q, seen[from], seen[to]);
    return;
  }
  // The side whose left is where it starts, or the other one.
  bool front = turn < 0.0;
  int picture = front ? pictures & 255 : pictures >> 8;
  if (picture == ${NOTHING}) return;
  bool fitted = more == ${FITTED}, halved = more == ${HALVED};
  int times = fitted || halved ? 1 : max(more, 1);
  vec2 room = vec2(max(abs(along.x), abs(along.y)) / float(times), max(abs(up.x), abs(up.y)));
  // A picture that isn't stretched has its rows on the screen's, or on its columns.
  bool lies = abs(along.x) >= abs(along.y);
  if (fitted) {
    room = abs(turn) / max(max(abs(along.yx), abs(up.yx)), 0.01);
    if (!lies) room = room.yx;
  }
  // As large a picture as there is room for.
  for (int size = 0; size < 3; size++) {
    v_picture = pictureOf(picture, size);
    if (all(greaterThan(room, (fitted ? 0.98 : 0.75) * vec2(v_picture.xy)))) break;
  }
  if (fitted) {
    // From its middle on: how far each row is moved on from the last, and which way they follow.
    v_first = ivec2(1);
    vec2 heart = ((seen[0] + seen[3]) * 0.5 + u_offset) / u_box, way = lies ? up : along;
    v_ends = vec4(heart, lies ? way.x / (abs(way.y) < 0.01 ? 0.01 : way.y) : way.x / way.y, lies ? 0.0 : up.x > 0.0 ? -1.0 : 1.0);
  }
  v_picture.w = times;
  if (up_.x == 0.0 && up_.y == 0.0) {
    vec2 run = units * along_.xy, out_ = normalize(vec2(-run.y, run.x)) * (front ? 1.0 : -1.0);
    v_light = 0.8 + 0.3 * dot(out_, u_sun);
  }
  // Its picture reads from left to right, and from the top, whichever way the piece lies.
  int corner = int(q.x) + 2 * int(q.y);
  bool back = abs(along.x) > abs(along.y) * 0.5 ? along.x < 0.0 : along.y < 0.0;
  v_on = vec4(back ? 1.0 - q.x : q.x, 1.0 - q.y, raised[corner], halved ? q.x + q.y : 0.5 * q.x);
  v_foot = feet[corner];
  gl_Position = vec4((seen[corner] + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const uprightVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec3 a_at;     // a corner, an end or a stamp's middle: tile units, and m up
layout(location = 1) in vec3 a_along;  // from there to the next corner, or to the other end; how a stamp moves, its seed and how many looks it has
layout(location = 2) in vec3 a_up;     // and to the one beside; of a line, from where to where of it this is, and its sag, m
layout(location = 3) in vec4 a_look;   // its kind, its pictures, how it shines, its color
uniform vec4 u_place;                  // tile units to canvas px: scale, offset
${raiseGlsl}
void main() {
  raise(gl_VertexID, mat2(u_place.x, 0.0, 0.0, u_place.y), u_place.zw, 0.0, a_at, a_along, a_up, a_look);
}
`;

export const uprightFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
${strokeGlsl}
${tiltGlsl}${leaningGlsl}${lampTintGlsl}
flat in int v_kind;
flat in ivec4 v_picture;
flat in ivec2 v_first;
flat in vec3 v_ink;
flat in float v_light;
flat in float v_shine;        // of a line: how brightly it is lit, below 0, or 1 and over for a thick one
flat in int v_tint;
flat in vec4 v_ends;
flat in vec4 v_feet;
flat in vec2 v_high;
in vec4 v_on;
in vec2 v_foot;
uniform sampler2D u_stamps;    // drawings/furniture.ts stampSheet
uniform float u_lamps;         // 0-1: how far the streetlights are on
uniform float u_day;           // how light it is up there, 0-1, whatever it stands on
uniform bool u_tells;          // for \`u_shown\`, not to be seen
uniform bool u_over;           // right on what stands there already
// How brightly what is lit in parts is, so far along it and down (drawings/upright.ts \`PATTERN\`).
float partOf(vec2 at) {
  int all_ = int(-v_shine - ${float(PATTERNED - 0.5)});
  float steps[${PATTERN.across * PATTERN.down}];
  for (int i = 0; i < ${PATTERN.across * PATTERN.down}; i++) {
    steps[i] = float(all_ % ${PATTERN.steps + 1});
    all_ /= ${PATTERN.steps + 1};
  }
  vec2 on = clamp(at * vec2(${PATTERN.across}.0, ${PATTERN.down}.0) - 0.5, vec2(0.0), vec2(${PATTERN.across - 1}.0, ${PATTERN.down - 1}.0));
  ivec2 a = ivec2(on), b = min(a + 1, ivec2(${PATTERN.across - 1}, ${PATTERN.down - 1}));
  vec2 t = on - vec2(a);
  float upper = mix(steps[a.y * ${PATTERN.across} + a.x], steps[a.y * ${PATTERN.across} + b.x], t.x), lower = mix(steps[b.y * ${PATTERN.across} + a.x], steps[b.y * ${PATTERN.across} + b.x], t.x);
  return mix(${float(DARKEST)}, 1.0, mix(upper, lower, t.y) / ${PATTERN.steps}.0);
}
uniform bool u_yields;         // whether wires keep off the names on walls
uniform sampler2D u_flat;      // what the walls look like without them
int behind(ivec2 slot) { return int(texelFetch(u_flat, clamp(slot, ivec2(0), textureSize(u_flat, 0) - 1), 0).a * 255.0 + 0.5) - 128; }
const uint OF_NAMES[${ofNames.length}] = uint[${ofNames.length}](${ofNames.map((bits) => `${bits}u`).join(', ')});
bool inName(int glyph) { return glyph > 0 && glyph < ${ofNames.length * 32} && (OF_NAMES[glyph >> 5] >> (glyph & 31) & 1u) == 1u; }
// A balcony's rail is of an H each and a meter an 8, which are of a name only beside another letter of it.
bool named(ivec2 slot) {
  int here = behind(slot);
  if (here != 'H' && here != '8') return inName(here);
  for (int i = 0; i < 4; i++) {
    int beside = behind(slot + ivec2[4](ivec2(1, 0), ivec2(-1, 0), ivec2(0, 1), ivec2(0, -1))[i]);
    if (beside != here && inName(beside)) return true;
  }
  return false;
}
void main() {
  ivec2 slot = ivec2(gl_FragCoord.xy);
  float higher = v_kind == ${Upright.line} ? 2.0 : fwidth(v_on.z);
  vec2 foot = v_foot;
  float raised = v_on.z;
  vec4 one = vec4(v_ink, 0.0);
  int glyph;
  bool blank = false;
  vec2 part = vec2(2.0 * v_on.w, v_on.y);
  if (v_kind == ${Upright.line}) {
    // One character to a row where it is steep, to a column where it is flat: the one whose middle is
    // on this part of it, so where one ends the next goes on.
    vec2 way = v_ends.zw - v_ends.xy, from = middle() - v_ends.xy;
    float span = length(way);
    if (span < 0.01) discard;
    vec2 n = vec2(-way.y, way.x) / span;
    bool steep = abs(n.x) * u_box.x >= abs(n.y) * u_box.y;
    float t = steep ? from.y / way.y : from.x / way.x, off = dot(from, n);
    if (!(t >= 0.0 && t < 1.0)) discard;
    glyph = stroke(off, n);
    // What is as thick as a post keeps a character clear on either side, or nobody would make it out.
    blank = glyph < 0 && v_shine > 0.0 && steep && abs(off) < 1.5 * abs(n.x) * u_box.x;
    if (glyph < 0 && !blank) discard;
    if (blank) glyph = ' ';
    else if (v_picture.y > 0) {
      // Its words read from the left, or from the top; what they begin with goes on to both ends.
      ivec2 from = ivec2(floor((min(v_ends.xy, v_ends.zw) + u_offset) / u_box + 0.5));
      ivec2 room = ivec2(floor(abs(way) / u_box + 0.5));
      int n = steep ? slot.y - from.y : slot.x - from.x, all = steep ? room.y : room.x;
      n -= (all - v_picture.x + 1) / 2;
      // Once what hangs from it is seen, its words are read there.
      bool leans = dot(v_feet.xy - v_ends.xy, vec2(-way.y, way.x)) > ${float(UNDER)} * u_box.y * span;
      if (leans || n < 0 || n >= v_picture.x || all < v_picture.x - 2) n = 0;
      one = texelFetch(u_stamps, ivec2(n, v_picture.z), 0);
      glyph = int(one.a * 255.0 + 0.5);
      one = vec4(one.rgb == vec3(1.0, 0.0, 1.0) ? v_ink : one.rgb, 0.0);
    } else if (v_picture.x > 0) glyph = v_picture.x;
    raised = mix(v_high.x, v_high.y, t) + (blank ? 0.0 : 0.2);
    foot = mix(v_feet.xy, v_feet.zw, t);
    part = vec2(v_first.y > 0 ? 1.0 - t : t, 0.0);
  } else {
    ivec2 at = slot - v_first;
    if (v_kind == ${Upright.stamp}) {
      raised = v_high.x + 0.4;
      foot = v_feet.xy;
    } else {
      if (v_on.w > 1.0) discard;
      if (v_first.x > 0) {
        at = slot - ivec2(floor(v_ends.xy));
        at.x -= int(floor(float(at.y) * v_ends.z + 0.5));
        if (v_ends.w != 0.0) at = ivec2(at.y, at.x * int(v_ends.w));
        at += v_picture.xy / 2;
        // Around it goes on what is in its corner.
        if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, v_picture.xy))) at = ivec2(0);
      } else at = ivec2(vec2(fract(v_on.x * float(v_picture.w)), v_on.y) * vec2(v_picture.xy));
      at = clamp(at, ivec2(0), v_picture.xy - 1);
    }
    one = texelFetch(u_stamps, ivec2(at.x, v_picture.z + at.y), 0);
    glyph = int(one.a * 255.0 + 0.5);
    if (glyph == 0) discard;
    if (v_kind == ${Upright.sheet}) raised += 0.15;
    if (one.r > 0.99 && one.g == 0.0 && one.b == 1.0) one.rgb = v_ink * (one.r == 1.0 ? 1.0 : 0.6);
  }
  // Corners are at whole characters, so what it lies on may count as a character higher there.
  if (u_over) raised += higher;
  if (u_tells) {
    // As a building's (shaders/drawings/tilt.ts): how far off it stands, and how high this is.
    ivec2 by = clamp(slot - ivec2(floor((foot + u_offset) / u_box)), -127, 127);
    o_pick = vec4(vec2(by + 128), floor(raised * ${HIGH}.0 + 0.5), ${Shown.thing}) / 255.0;
  } else {
    if (behindHouse(slot, raised)) discard;
    if (u_yields && v_kind == ${Upright.line} && v_first.x > 0 && seenIn(slot).what == ${Shown.wall} && named(slot)) discard;
    vec4 seen = sceneAt(foot, 1.5);
    if (sparked(seen)) discard;
    float light = lightOf(seen.rgb), day = clamp(0.35 + light * 1.8, mix(0.45, 0.95, u_day), 1.1) * v_light;
    // A flat piece that is lit, as a board by its lamps, is turned to the light by day.
    bool parts = v_shine <= -${float(PATTERNED)} && v_kind != ${Upright.stamp};
    float lit = parts ? 1.0 : v_kind == ${Upright.line} ? (v_shine < 0.0 ? -v_shine : v_shine - 1.0) : v_kind == ${Upright.sheet} ? v_shine : 0.0;
    if (lit > 0.0) day = max(day, lit * max(u_lamps * (parts ? partOf(part) : 1.0), u_day));
    if (glyph < 128) put(glyph, blank ? vec3(0.0) : one.rgb * day, seen);
    else {
      // As a lamp on a flat map is (shaders/drawings/streets.ts).
      float on = v_shine < 0.0 ? 0.0 : max(v_shine, u_lamps * smoothstep(0.12, 0.35, light));
      put(max(glyph - 128, ' '), glyph == 128 ? vec3(0.0) : mix(vec3(0.75) * day, lampTint(one.rgb, v_tint), on), seen);
    }
  }
  gl_FragDepth = 1.0 - clamp(raised / 128.0, 0.0, 1.0);
}
`);
