/**
 * The light of the boards over the shops, on a map that leans, where they are seen
 * (shaders/drawings/facades.ts): each throws its own color on the sidewalk before it, on whoever goes
 * by there and up the wall across the street. It adds up with that of the screens and lamps (draw.ts).
 */
import { FACADE_GROUNDS } from '@atlas/shared';
import { SEEN } from '../life/light-sources';
import { cutGlsl } from '../power/mark';
import { EXTENT } from '../raster/tile-space';
import { drawingGlsl } from '../shaders/drawings';
import { walledGlsl } from '../shaders/drawings/headlights';
import { knownGlsl } from '../shaders/drawings/known';
import { idGlsl } from '../shaders/drawings/roofs';
import { subAt } from '../shaders/drawings/shown';
import { boardsGlsl } from '../shaders/drawings/walls';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { SUB } from '../glyphs/select';
import { packedGlsl } from '../shaders/packed';
import { Shown, tiltGlsl } from '../shaders/tilt';
import { Made } from './shaders';

export const SIGN_LIGHT = {
  /** How far it reaches, m, how bright it is right at the board, and how high that hangs, m. */
  reach: 9,
  bright: 1.05,
  high: 3,
  /** It goes as a character comes to cover so much ground, m: farther off no board is seen. */
  far: [0.8, 1.2],
  /** How many looks for what is in the way, and to how many boards each side of the nearest. */
  looks: 5,
  beside: 2,
  /** For how long it stays as it is while the view rests, s. */
  stays: 1,
} as const;

export const signVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_who;   // raster/wall-records.ts, as shares (shaders/packed.ts)
layout(location = 1) in vec2 a_more;
uniform vec4 u_place;                 // tile units to canvas px: scale, offset
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_perMeter;
flat out vec4 v_wall;                 // both ends, canvas px, the one that its boards begin at first
flat out vec2 v_out;                  // the way it faces
flat out ivec3 v_boards;              // how long it is and each board, in characters; its building's dice
flat out ivec3 v_named;               // of a building somebody described: its row, its shops, and whether they begin at the other end
uniform sampler2D u_subId;
uniform vec2 u_shift;
uniform vec2 u_cell;
${packedGlsl}${tiltGlsl}${cellHashGlsl}${boardsGlsl}${idGlsl}${knownGlsl}
// Its building's row, by what is behind the middle of the wall or, off the screen, behind another part.
int rowOf(vec2 a, vec2 b, vec2 out_) {
  ivec2 all_ = textureSize(u_subId, 0);
  for (int i = 0; i < 5; i++) {
    float along = 0.5 + 0.2 * float((i + 1) / 2) * (i % 2 == 0 ? 1.0 : -1.0);
    ivec2 sub = ivec2(floor((mix(a, b, along) - out_ * 0.8 * u_perMeter + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0)));
    if (all(greaterThanEqual(sub, ivec2(0))) && all(lessThan(sub, all_))) return knownAt(int(idAt(sub)));
  }
  return -1;
}
void main() {
  vec4 who = shorts(a_who);
  vec2 a = who.xy * u_place.xy + u_place.zw, b = who.zw * u_place.xy + u_place.zw;
  vec2 along = normalize(b - a), heart = 0.5 * (who.xy + who.zw);
  int more = int(shorts(a_more.xyxy).y);
  v_out = vec2(along.y, -along.x);
  int axis = liesFlat((0.5 * (a + b) - u_tilt.xy) / u_box, abs(v_out) * u_box) ? 0 : 1;
  int length_ = max(int(abs(b[axis] - a[axis]) / u_box[axis] + 0.5), 1);
  v_wall = along[axis] < 0.0 ? vec4(b, a) : vec4(a, b);
  v_boards = ivec3(length_, boardOf(length_), more >> 1 & 4095);
  int row = rowOf(a, b, v_out), built = knownOf(row, 0).w, ground = built >> 14 & 7;
  bool lit = (more & 1) == 1;
  v_named = ivec3(row, 0, vec2(v_out.y, -v_out.x)[axis] < 0.0);
  if (row >= 0) {
    bool front_ = facing(knownOf(row, 2).z, v_out);
    if (ground > 0 || !front_) lit = front_ && ground == ${FACADE_GROUNDS.indexOf('shops') + 1};
    v_named.y = front_ ? built >> 17 & 15 : 0;
    if (v_named.y > 0) v_boards.y = max(length_ / v_named.y, 1);
  }
  bool right = (gl_VertexID & 1) == 1, front = gl_VertexID > 1;
  float reach = ${float(SIGN_LIGHT.reach)} * u_perMeter, lean = leanOf(raisedOf(${float(2 * SIGN_LIGHT.high)}));
  vec2 at = (right ? b + along * reach : a - along * reach) + (front ? v_out * reach : vec2(0.0));
  // What stands there leans away from the middle, and so do the walls that are lit.
  vec2 leans = (at - u_tilt.xy) * lean / (1.0 - lean);
  at += along * (right ? max(dot(leans, along), 0.0) : min(dot(leans, along), 0.0));
  at += v_out * (front ? max(dot(leans, v_out), 0.0) : min(dot(leans, v_out), 0.0) - u_box.y);
  // Only a shop has any, and those of one in the margin of a tile are its neighbor's.
  if (!lit || any(lessThan(heart, vec2(0.0))) || any(greaterThan(heart, vec2(${EXTENT}.0)))) at = vec2(-99.0) * u_slots;
  gl_Position = vec4((at + u_offset) / u_box / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const signFragment = () => /* glsl */ `${drawingGlsl}
flat in vec4 v_wall;
flat in vec2 v_out;
flat in ivec3 v_boards;
flat in ivec3 v_named;
${walledGlsl}
${cellHashGlsl}${boardsGlsl}${knownGlsl}
uniform vec3 u_awnings[8];
uniform sampler2D u_light;     // the cells' lights, and which have no power (power/mark.ts)
uniform bool u_cut;
uniform float u_signs;         // 0-1: how many of the signs are lit
uniform float u_shows;
void main() {
  Seen seen = seenIn(ivec2(gl_FragCoord.xy));
  // Up a wall as far as it shines; the roofs are over it.
  float high = raisedOf(${float(SIGN_LIGHT.high)}), over = seen.raised - high;
  bool wall = seen.what == ${Shown.wall};
  if (seen.what == ${Shown.roof} || over > high) discard;
  vec2 at = middle() - vec2(seen.by) * u_box, along = v_wall.zw - v_wall.xy;
  float size = length(along);
  along /= size;
  vec2 off = (at - v_wall.xy) / u_perMeter;
  float front = dot(off, v_out), side = dot(off, along), one = dot(abs(v_out), u_box) / u_perMeter;
  // Its own wall is lit too, round the boards.
  if (front < (wall ? -1.1 * one : 0.0) || front > ${float(SIGN_LIGHT.reach)}) discard;
  bool own = wall && front < 0.6 * one;
  front = own ? 0.4 : max(front, 0.4);
  // How high a character counts is no meter of light: what stands across the street is lit a little less high up.
  float up = own ? over / high * ${float(SIGN_LIGHT.high)} : (wall ? 0.6 : 1.0) * over / high * ${float(SIGN_LIGHT.high)};
  float each = size / u_perMeter / float(v_boards.x);
  int near = clamp(int(floor(side / each)), 0, v_boards.x - 1) / v_boards.y;
  vec3 all = vec3(0.0);
  for (int which = near - ${SIGN_LIGHT.beside}; which <= near + ${SIGN_LIGHT.beside}; which++) {
    if (which < 0 || which * v_boards.y >= v_boards.x || v_named.y > 0 && which >= v_named.y) continue;
    uint dice = boardDice(which, v_boards.x, v_boards.z);
    if (float(dice >> 16u & 255u) / 256.0 >= u_signs) continue;
    float from = float(which * v_boards.y) * each, to = min(from + float(v_boards.y) * each, size / u_perMeter);
    float past = side - clamp(side, from + 0.5, max(to - 0.5, from + 0.5));
    float light = pow(max(1.0 - length(vec3(past, front, up)) / ${float(SIGN_LIGHT.reach)}, 0.0), 1.3);
    // It is gone where a board farther along is no longer counted.
    light *= 1.0 - smoothstep(1.0, 2.0, abs(past) / (float(v_boards.y) * each));
    if (light < 0.02) continue;
    vec2 board = v_wall.xy + along * 0.5 * (from + to) * u_perMeter;
    if (u_cut) {
      float power = texelFetch(u_light, clamp(ivec2((board - v_out * u_perMeter + u_shift) / u_cell), ivec2(0), textureSize(u_light, 0) - 1), 0).b;
      if (${cutGlsl('power')}) continue;
    }
    // A board that somebody described shines in its own color, or a dark one in that of its letters.
    ivec4 paints = v_named.y > 0 ? knownOf(v_named.x, 4 + 2 * (v_named.z == 1 ? v_named.y - 1 - which : which)) : ivec4(0);
    vec3 hue = paints.x > 0 ? colorOf(paints.x) : boardColor(dice, u_awnings);
    if (max(hue.r, max(hue.g, hue.b)) < 0.4) hue = paints.y > 0 ? colorOf(paints.y) : vec3(1.0);
    hue = max(mix(vec3(dot(hue, vec3(0.33))), hue, 2.2), 0.0);
    all += hue / max(hue.r, max(hue.g, hue.b)) * light;
  }
  all *= ${float(SIGN_LIGHT.bright)} * u_shows;
  float peak = max(all.r, max(all.g, all.b));
  if (peak < 0.03) discard;
  // As much light as looks so bright, for it to add up with that of others.
  all *= pow(${float(SEEN.full / SEEN.from)}, min(peak, 1.0) - 1.0) / peak;
  // From the nearest of the wall, if nothing is in the way.
  vec2 start = v_wall.xy + along * clamp(side * u_perMeter, 0.0, size) + v_out * 0.8 * u_perMeter;
  if (!own) for (int i = 0; i < ${SIGN_LIGHT.looks}; i++) {
    vec2 on = mix(start, at, (float(i) + 0.5) / ${float(SIGN_LIGHT.looks + 1)});
    if (walled(on) && texelFetch(u_subAttr, ${subAt('on')}, 0).r * 255.0 > ${float(SIGN_LIGHT.high)}) discard;
  }
  o_pick = vec4(all, seen.leaves ? ${float(Made.leaf)} : wall ? ${float(Made.roof)} : ${float(Made.ground)});
}
`;
