/**
 * Whatever stands on the map and leans with it, but for buildings and trees (drawings/upright.ts): a
 * record is a line, a flat piece or a stamp, somewhere over the ground, and is seen from the middle of
 * the screen as a roof is (shaders/tilt.ts). `uprightFragment` runs once a character. What is nearer to
 * the eye, and so higher, is over what is lower: among these by the depth buffer, and next to a
 * building by `behindHouse`. With `u_tells` it writes the same characters into `u_shown`, for the
 * trees, whoever goes by and the pointer.
 */
import { lampTintGlsl } from '../../life/lights';
import { drawingGlsl, letters } from '../drawings';
import { cellHashGlsl } from '../hash';
import { HIGH, leaningGlsl, Shown, tiltGlsl } from '../tilt';
import { strokeGlsl } from './streets';

/** What a record is, in the low bits of its first look. */
export const Upright = { sheet: 0, line: 1, stamp: 2 } as const;
/** How many kinds there are; the number over that is how often a picture repeats, or a lamp's tint. */
export const KINDS = 4;
/** What a side has no picture by, in the second look: it is seen through from there. */
export const NOTHING = 255;

export const uprightVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec3 a_at;     // a corner, an end or a stamp's middle: tile units, and m up
layout(location = 1) in vec3 a_along;  // from there to the next corner, or to the other end
layout(location = 2) in vec3 a_up;     // and to the one beside; of a line, from where to where of it this is, and its sag, m
layout(location = 3) in vec4 a_look;   // its kind, its pictures, how it shines, its color
uniform vec4 u_place;                  // tile units to canvas px: scale, offset
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_sun;                    // the way to it over the ground, east and south
uniform sampler2D u_places;            // a picture's columns, rows and first row in the sheet, by its size
uniform int u_large;                   // which size stamps are
flat out int v_kind;
flat out ivec4 v_picture;              // columns, rows, first row; how often it repeats
flat out ivec2 v_first;                // a stamp's first character
flat out vec3 v_ink;
flat out float v_light;                // how much of the day a side has
flat out float v_shine;
flat out int v_tint;
flat out vec4 v_ends;                  // of a line, canvas px
flat out vec4 v_feet;                  // and where its ends are over
flat out vec2 v_high;                  // and how high they count as
out vec4 v_on;                         // along and up a flat piece, how high that counts as
out vec2 v_foot;                       // and what it is over
${tiltGlsl}
vec2 groundOf(vec2 at) { return at * u_place.xy + u_place.zw; }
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
void main() {
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  int look = int(a_look.x + 0.5), more = look / ${KINDS}, pictures = int(a_look.y + 0.5), color = int(a_look.w + 0.5);
  v_kind = look % ${KINDS};
  v_ink = vec3(color >> 16, color >> 8 & 255, color & 255) / 255.0;
  v_shine = a_look.z;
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
    vec2 from = groundOf(a_at.xy), to = groundOf(a_at.xy + a_along.xy);
    vec2 a = seenOf(from, a_at.z), b = seenOf(to, a_at.z + a_along.z);
    vec2 ends[2];
    for (int i = 0; i < 2; i++) {
      float t = i == 0 ? a_up.x : a_up.y, high = a_at.z + a_along.z * t, hangs = raisedOf(high - 4.0 * a_up.z * t * (1.0 - t));
      vec2 foot = mix(from, to, t);
      ends[i] = mix(a, b, t) + (a_up.z > 0.0 ? leansTo(foot, hangs) - leansTo(foot, raisedOf(high)) : vec2(0.0));
      v_high[i] = hangs;
      if (i == 0) v_feet.xy = foot;
      else v_feet.zw = foot;
    }
    v_picture.x = pictures;
    line(q, ends[0], ends[1]);
    return;
  }

  vec2 foot = groundOf(a_at.xy);
  if (v_kind == ${Upright.stamp}) {
    v_picture = pictureOf(pictures & 255, u_large);
    if (v_picture.x == 0) return;
    v_picture.z += (pictures >> 8) * v_picture.y;
    v_tint = more;
    vec2 size = vec2(v_picture.xy);
    v_first = ivec2(floor((seenOf(foot, a_at.z) + u_offset) / u_box) - floor(size * 0.5));
    v_high = vec2(raisedOf(a_at.z));
    v_feet = foot.xyxy;
    gl_Position = vec4((vec2(v_first) + q * size) / u_slots * 2.0 - 1.0, 0.0, 1.0);
    return;
  }

  // The four corners as they are seen.
  vec2 seen[4], feet[4];
  float raised[4];
  for (int i = 0; i < 4; i++) {
    vec3 at = a_at + a_along * float(i & 1) + a_up * float(i >> 1);
    feet[i] = groundOf(at.xy);
    raised[i] = raisedOf(at.z);
    seen[i] = seenOf(feet[i], at.z);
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
    line(q, seen[from], seen[to]);
    return;
  }
  // The side whose left is where it starts, or the other one.
  bool front = turn < 0.0;
  int picture = front ? pictures & 255 : pictures >> 8;
  if (picture == ${NOTHING}) return;
  int times = max(more, 1);
  vec2 room = vec2(max(abs(along.x), abs(along.y)) / float(times), max(abs(up.x), abs(up.y)));
  // As large a picture as there is room for.
  for (int size = 0; size < 3; size++) {
    v_picture = pictureOf(picture, size);
    if (all(greaterThan(room, 0.75 * vec2(v_picture.xy)))) break;
  }
  v_picture.w = times;
  if (a_up.x == 0.0 && a_up.y == 0.0) {
    vec2 out_ = normalize(vec2(-a_along.y, a_along.x)) * (front ? 1.0 : -1.0);
    v_light = 0.8 + 0.3 * dot(out_, u_sun);
  }
  // Its picture reads from left to right, and from the top, whichever way the piece lies.
  int at = int(q.x) + 2 * int(q.y);
  bool back = abs(along.x) > abs(along.y) * 0.5 ? along.x < 0.0 : along.y < 0.0;
  v_on = vec4(back ? 1.0 - q.x : q.x, 1.0 - q.y, raised[at], 0.0);
  v_foot = feet[at];
  gl_Position = vec4((seen[at] + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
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
flat in float v_shine;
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
void main() {
  ivec2 slot = ivec2(gl_FragCoord.xy);
  vec2 foot = v_foot;
  float raised = v_on.z;
  vec4 one = vec4(v_ink, 0.0);
  int glyph;
  bool blank = false;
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
    else if (v_picture.x > 0) glyph = v_picture.x;
    raised = mix(v_high.x, v_high.y, t) + (blank ? 0.0 : 0.2);
    foot = mix(v_feet.xy, v_feet.zw, t);
  } else {
    ivec2 at = slot - v_first;
    if (v_kind == ${Upright.stamp}) {
      raised = v_high.x + 0.4;
      foot = v_feet.xy;
    } else at = clamp(ivec2(vec2(fract(v_on.x * float(v_picture.w)), v_on.y) * vec2(v_picture.xy)), ivec2(0), v_picture.xy - 1);
    one = texelFetch(u_stamps, ivec2(at.x, v_picture.z + at.y), 0);
    glyph = int(one.a * 255.0 + 0.5);
    if (glyph == 0) discard;
    if (one.r > 0.99 && one.g == 0.0 && one.b == 1.0) one.rgb = v_ink * (one.r == 1.0 ? 1.0 : 0.6);
  }
  if (u_tells) {
    // As a building's (shaders/drawings/tilt.ts): how far off it stands, and how high this is.
    ivec2 by = clamp(slot - ivec2(floor((foot + u_offset) / u_box)), -127, 127);
    o_pick = vec4(vec2(by + 128), floor(raised * ${HIGH}.0 + 0.5), ${Shown.thing}) / 255.0;
  } else {
    if (behindHouse(slot, raised)) discard;
    vec4 seen = sceneAt(foot, 1.5);
    if (sparked(seen)) discard;
    float light = lightOf(seen.rgb), day = clamp(0.35 + light * 1.8, mix(0.45, 0.95, u_day), 1.1) * v_light;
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
