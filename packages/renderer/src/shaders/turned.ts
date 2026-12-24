/**
 * The prints of a turned view (play/turned.ts): the map's characters, whoever glides over them, and
 * the names. All that is drawn before is north-up, on a board the canvas fits in whichever way it is
 * turned; here each px of the canvas looks up what is under it there. So the characters turn along
 * with the map, as on a printed sheet, and none of them is picked anew. The names stay level.
 */
import { LABEL_BOX } from '../labels';
import { RAIN } from '../life/wind';
import { float, overGlsl, strokeGlsl } from './ascii';
import { Flag } from './drawings/agents';
import { DIMS, SLACK } from './drawings/glide';

/** The letters are drawn this many times as large as they are printed, or a turned one would blur. */
export const FINE = 2;
/** What a drop of rain leaves of the characters behind it: it falls level, so it can't be one of them. */
const BEHIND_RAIN = 0.35;
/** In the alpha of a pick: from here on it is a character of the drawings, and this one is blank. */
const DRAWN = 128;

const turnGlsl = /* glsl */ `
uniform vec2 u_canvas;         // device px
uniform vec2 u_center;         // the middle of the canvas, on the board
uniform vec2 u_turn;           // the way that is up, clockwise from north: its cosine and sine
uniform vec2 u_box;
uniform vec2 u_offset;
vec2 turned(vec2 at, vec2 by) { return vec2(at.x * by.x - at.y * by.y, at.x * by.y + at.y * by.x); }
vec2 back(vec2 at, vec2 by) { return turned(at, vec2(by.x, -by.y)); }
`;
const printGlsl = /* glsl */ `
uniform sampler2D u_picks;
uniform sampler2D u_letters;
uniform int u_columns;
${overGlsl}
${turnGlsl}
// A character's ink, so many px into its box.
float inkOf(int glyph, vec2 into) {
  vec2 box = u_box * ${float(FINE)};
  vec2 at = vec2(glyph % u_columns, glyph / u_columns) * box + clamp(into * ${float(FINE)}, vec2(0.5), box - 0.5);
  return textureLod(u_letters, at / vec2(textureSize(u_letters, 0)), 0.0).r;
}
int codeOf(vec4 pick) { return int(pick.a * 255.0 + 0.5); }
// Rain falls down the canvas, whichever way the map is turned: whether a drop is here, and its ink.
vec2 rainAt(vec2 screen) {
  ivec2 drop = ivec2(screen / u_box);
  return dropAt(drop) ? vec2(1.0, inkOf(u_rainGlyph, screen - vec2(drop) * u_box)) : vec2(0.0);
}
`;

export const turnedFragment = () => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform vec3 u_paper;
out vec4 o_color;
${printGlsl}
${strokeGlsl}
void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_canvas.y - gl_FragCoord.y);
  vec2 on = u_center + turned(screen - 0.5 * u_canvas, u_turn) + u_offset;
  ivec2 slot = clamp(ivec2(floor(on / u_box)), ivec2(0), textureSize(u_picks, 0) - 1);
  vec2 corner = vec2(slot) * u_box;
  vec4 pick = texelFetch(u_picks, slot, 0);
  int glyph = codeOf(pick);
  if (glyph >= ${DRAWN}) glyph -= ${DRAWN};
  else pick.rgb = stroked(pick.rgb, on - u_offset, corner + 0.5 * u_box - u_offset);
  vec3 color = mix(u_paper, flashed(pick.rgb), inkOf(glyph, on - corner));
  vec2 rain = rainAt(screen);
  if (rain.x > 0.0) color = mix(color * ${float(BEHIND_RAIN)}, flashed(u_rainColor * ${float(RAIN.ink)}), rain.y);
  o_color = vec4(color, 1.0);
}
`;

/** Whoever glides, as shaders/drawings/glide.ts has them: once over the picks, and once printed. */
export const turnedGlideVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 a_place;  // its top left, in characters
layout(location = 1) in vec4 a_stamp;  // how large it is, in the last two
layout(location = 2) in vec4 a_look;   // Flag, in the last
layout(location = 3) in vec3 a_apart;  // where it is on u_movers
uniform bool u_clears;
uniform vec2 u_slots;
uniform vec4 u_own;                    // the way the visitor heads, and the middle they turn round
flat out vec2 v_place;                 // its top left in px, from the first of the ground's characters
flat out ivec4 v_on;                   // where it is on u_movers, and how large
flat out vec4 v_own;                   // the same for the visitor, and nothing for the rest
${turnGlsl}
void main() {
  bool own = (int(a_look.w) & ${Flag.yours}) != 0;
  vec2 size = a_stamp.zw * u_box;
  v_own = own ? vec4(u_own.xy, u_own.zw + u_offset) : vec4(1.0, 0.0, 0.0, 0.0);
  v_place = own ? a_place * u_box : floor(a_place * u_box + 0.5);
  v_on = ivec4(a_apart.xy, a_stamp.zw);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  if (u_clears) {
    // Whatever of the ground's characters it reaches once it is turned.
    vec2 middle = v_own.zw + turned(v_place + 0.5 * size - v_own.zw, v_own.xy);
    vec2 reach = 0.5 * (abs(v_own.x) * size + abs(v_own.y) * size.yx);
    gl_Position = vec4(mix(floor((middle - reach) / u_box), ceil((middle + reach) / u_box), corner) / u_slots * 2.0 - 1.0, 0.0, 1.0);
    return;
  }
  vec2 at = v_own.zw + turned(v_place + corner * size - v_own.zw, v_own.xy) - u_offset;
  gl_Position = vec4(back(at - u_center, u_turn) / u_canvas * vec2(2.0, -2.0), 0.0, 1.0);
}
`;

export const turnedGlideFragment = () => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform bool u_clears;
uniform sampler2D u_movers;
flat in vec2 v_place;
flat in ivec4 v_on;
flat in vec4 v_own;
out vec4 o_color;
${printGlsl}
// Px from the first of the ground's characters to px of the drawing, and back.
vec2 inside(vec2 at) { return v_own.zw + back(at - v_own.zw, v_own.xy) - v_place; }
vec2 outside(vec2 at) { return v_own.zw + turned(at + v_place - v_own.zw, v_own.xy); }
vec4 moverAt(ivec2 cell) {
  if (any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, v_on.zw))) return vec4(0.0);
  return texelFetch(u_movers, v_on.xy + cell, 0);
}
void main() {
  if (u_clears) {
    // Which of its characters lie over this one of the ground's, a little inside its edges.
    bool theirs = false;
    float covered = 0.0;
    for (int i = 0; i < 25; i++) {
      vec2 at = (floor(gl_FragCoord.xy) + 0.5 + (vec2(i % 5, i / 5) - 2.0) * ${float((1 - 2 * SLACK.ground) / 4)}) * u_box;
      int code = codeOf(moverAt(ivec2(floor(inside(at) / u_box))));
      if (code > ${DRAWN}) theirs = true;
      if (code >= ${DRAWN}) covered += 0.04;
    }
    float left = theirs ? 0.0 : (${float(DIMS.to)} - covered) / ${float(DIMS.to - DIMS.from)};
    if (left >= 1.0) discard;
    o_color = left > 0.0 ? vec4(vec3(left), 1.0) : vec4(0.0);
    return;
  }
  vec2 screen = vec2(gl_FragCoord.x, u_canvas.y - gl_FragCoord.y);
  vec2 at = inside(u_center + turned(screen - 0.5 * u_canvas, u_turn) + u_offset);
  ivec2 cell = ivec2(floor(at / u_box));
  vec4 mover = moverAt(cell);
  int code = codeOf(mover);
  if (code <= ${DRAWN}) discard;
  // Leaves, and what is parked, are in front of it: what it clears is blank by now. Of the visitor's
  // characters, which lie askew over the ground's, only the middle counts.
  vec2 corner = vec2(cell) * u_box;
  float reach = v_own.z != 0.0 ? 0.2 : ${float(0.5 - SLACK.ground)};
  for (int i = 0; i < 5; i++) {
    vec2 way = i < 4 ? vec2(i & 1, i >> 1) * 2.0 - 1.0 : vec2(0.0);
    ivec2 on = ivec2(floor(outside(corner + (0.5 + reach * way) * u_box) / u_box));
    if (any(lessThan(on, ivec2(0))) || any(greaterThanEqual(on, textureSize(u_picks, 0)))) continue;
    if ((codeOf(texelFetch(u_picks, on, 0)) & ${DRAWN - 1}) != 0) discard;
  }
  mover.rgb = flashed(mover.rgb);
  float ink = inkOf(code - ${DRAWN}, at - corner);
  vec2 rain = rainAt(screen);
  if (rain.x > 0.0) {
    mover.rgb *= ${float(BEHIND_RAIN)};
    ink *= 1.0 - rain.y;
  }
  if (ink == 0.0) discard;
  o_color = vec4(mover.rgb, ink);
}
`;

/** The names (play/turned-names.ts), a quad a character, over all of it. */
export const turnedNamesVertex = /* glsl */ `#version 300 es
layout(location = 0) in vec4 a_at;     // canvas px, and where in its character
layout(location = 1) in vec2 a_letter; // which one, 0 for none, and how much of the map shows there
uniform vec2 u_canvas;
out vec2 v_into;
flat out int v_code;
flat out float v_dim;
void main() {
  gl_Position = vec4((a_at.xy / u_canvas * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
  v_into = a_at.zw;
  v_code = int(a_letter.x + 0.5);
  v_dim = a_letter.y;
}
`;
export const turnedNamesFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 v_into;
flat in int v_code;
flat in float v_dim;
uniform sampler2D u_labels;
uniform vec2 u_labelCell;
uniform int u_labelColumns;
uniform vec3 u_labelColor;
uniform vec3 u_paper;
uniform float u_dpr;
out vec4 o_color;                      // and how much of what is there stays
float inkAt(vec2 into) {
  if (v_code == 0 || any(lessThan(into, vec2(0.0))) || any(greaterThan(into, vec2(1.0)))) return 0.0;
  vec2 at = vec2(v_code % u_labelColumns, v_code / u_labelColumns) * u_labelCell + clamp(into * u_labelCell, vec2(0.5), u_labelCell - 0.5);
  return textureLod(u_labels, at / vec2(textureSize(u_labels, 0)), 0.0).r;
}
void main() {
  float ink = inkAt(v_into), rim = v_dim > 0.0 ? ink : 1.0;
  if (rim < 1.0)
    for (int i = 0; i < 8; i++) {
      float angle = float(i) * 0.7853982;
      rim = max(rim, inkAt(v_into + ${float(LABEL_BOX.rim)} * u_dpr * vec2(cos(angle), sin(angle)) / u_labelCell));
    }
  o_color = vec4(mix(u_paper * rim, u_labelColor, ink), v_dim * (1.0 - rim) * (1.0 - ink));
}
`;
