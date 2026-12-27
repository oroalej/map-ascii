/**
 * Whoever glides (drawings/glide.ts), between the characters of the ground. Each one's characters
 * have been drawn side by side onto `u_movers` (shaders/drawings/agents.ts), and each is a quad here,
 * drawn twice: into the picks, where it clears the ground's characters it touches, whole ones only
 * (`u_clears`), and once the map is printed over the canvas, where its own are printed to the pixel.
 * Vehicles are printed after the map's names, over them: what a character of theirs is on is blank there
 * too. Those that are parked are among the ground's own characters, and are printed once more for that.
 * A character that is only in its margin dims as that comes over it: put out at once, those along
 * its edge would blink as it goes by.
 */
import { LABEL_BOX } from '../../labels';
import { overGlsl } from '../ascii';
import { float } from '../float';
import { beamGlsl } from './headlights';
import { feetGlsl } from './shade';

/** In the alpha of a pick: from here on it is a character of the drawings, and this one is blank. */
const DRAWN = 128;

/**
 * How far two characters may overlap before one gives way to the other, as a share of their box: no
 * letter fills its own. The ground's may less than those of others who move, but from afar, where a
 * street is a line of single characters that would be gone wherever somebody drives on it.
 */
export const SLACK = { ground: 1 / 6, far: 0.45, movers: 1 / 3 } as const;
/** How much of a character of the ground is cleared when it starts to dim, and when it is out. */
export const DIMS = { from: 0.25, to: 0.75 } as const;

export const glideVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec2 a_place;  // its top left, in characters
layout(location = 1) in vec4 a_stamp;  // how large it is, in the last two
layout(location = 3) in vec3 a_apart;  // where it is on u_movers
uniform bool u_clears;
uniform vec2 u_slots;
uniform vec2 u_canvas;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform highp sampler2D u_movers;
flat out ivec2 v_place;                // the same in px, from the first of the ground's characters
flat out ivec4 v_on;                   // where it is on u_movers, and how large
// How many characters lie blank along the column (0) or the row (1) at this corner: one, its margin,
// or none. Around somebody small that is most of their quad, and nothing of it is printed.
float bareAt(ivec2 corner, int axis) {
  ivec2 cell = corner * (v_on.zw - 1);
  if (v_on[2 + axis] < 3) return 0.0;
  for (int i = 0; i < v_on[3 - axis]; i++) {
    cell[1 - axis] = i;
    if (int(texelFetch(u_movers, v_on.xy + cell, 0).a * 255.0 + 0.5) > ${DRAWN}) return 0.0;
  }
  return 1.0;
}
void main() {
  vec2 size = a_stamp.zw * u_box, place = floor(a_place * u_box + 0.5);
  v_place = ivec2(place);
  v_on = ivec4(a_apart.xy, a_stamp.zw);
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  if (!u_clears) {
    ivec2 at = ivec2(corner);
    vec2 inset = vec2(bareAt(at, 0), bareAt(at, 1)) * (1.0 - 2.0 * corner);
    corner += inset / a_stamp.zw;
  }
  gl_Position = vec4(u_clears
    ? mix(floor(place / u_box), ceil((place + size) / u_box), corner) / u_slots * 2.0 - 1.0
    : ((place + corner * size - u_offset) / u_canvas * 2.0 - 1.0) * vec2(1.0, -1.0), 0.0, 1.0);
}
`;

export const glideFragment = () => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform bool u_clears;
uniform bool u_far;            // everybody is a single character, and clears no margin round it
uniform sampler2D u_movers;
uniform sampler2D u_picks;
uniform sampler2D u_letters;
uniform float u_height;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform int u_columns;
uniform vec3 u_paper;
uniform bool u_over;           // it goes over the names, not under them
uniform bool u_stands;         // it is part of the ground's picks: what is parked
flat in ivec2 v_place;
flat in ivec4 v_on;
out vec4 o_color;
${overGlsl}
${feetGlsl}
${beamGlsl}
ivec2 boxOf(ivec2 at) { return ivec2(floor(vec2(at) / u_box)); }
int codeOf(vec4 pick) { return int(pick.a * 255.0 + 0.5); }
// What it has in one of its characters: nothing (0), cleared ground, or more.
int codeAt(ivec2 cell) {
  if (any(lessThan(cell, ivec2(0))) || any(greaterThanEqual(cell, v_on.zw))) return 0;
  return codeOf(texelFetch(u_movers, v_on.xy + cell, 0));
}
bool drawnAt(ivec2 cell) { return codeAt(cell) > ${DRAWN}; }
// Whether the name under it is blank in this px of one of its characters: not at its edges, where
// the ground's next character may reach in.
bool blankAt(ivec2 cell, ivec2 px, ivec2 box, ivec2 slack) {
  ivec2 side = ivec2(greaterThanEqual(px, box - slack)) - ivec2(lessThan(px, slack));
  return (side.x == 0 || drawnAt(cell + ivec2(side.x, 0))) && (side.y == 0 || drawnAt(cell + ivec2(0, side.y)));
}
void main() {
  ivec2 box = ivec2(u_box), slack = ivec2(u_box * (u_far ? ${float(SLACK.far)} : ${float(SLACK.ground)}));
  if (u_clears) {
    // The up to four of its characters that lie over this one of the ground's.
    ivec2 at = ivec2(gl_FragCoord.xy) * box - v_place;
    ivec2 cell = boxOf(at), into = at - cell * box;
    bool theirs = false;
    int covered = 0;
    for (int i = 0; i < 4; i++) {
      ivec2 next = ivec2(i & 1, i >> 1), share = next * into + (1 - next) * (box - into);
      int code = codeAt(cell + next);
      // One of them clears all it touches, the margin round them as much as it covers.
      if (code > ${DRAWN} && all(greaterThan(share, slack))) theirs = true;
      if (code >= (u_far ? ${DRAWN + 1} : ${DRAWN})) covered += share.x * share.y;
    }
    if (!theirs && inShade(ivec2(gl_FragCoord.xy))) discard;
    float left = theirs ? 0.0 : (${float(DIMS.to)} - float(covered) / float(box.x * box.y)) / ${float(DIMS.to - DIMS.from)};
    if (left >= 1.0) discard;
    // Multiplied with what is there: the color dims, and the character stays unless it is out.
    o_color = left > 0.0 ? vec4(vec3(left), 1.0) : vec4(0.0);
    return;
  }
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  ivec2 at = ivec2(floor(screen + u_offset)), cell = boxOf(at - v_place);
  int code = codeAt(cell);
  if (code <= ${DRAWN}) discard;
  ivec2 corner = v_place + cell * box, slot = boxOf(corner), into = corner - slot * box, under = boxOf(corner + box / 2);
  vec4 shown = texelFetch(u_movers, v_on.xy + cell, 0);
  float lit = litAt(under);
  if (u_stands) {
    // It is there itself, unless leaves or one that drives by are in front of it.
    if (any(lessThan(slot, ivec2(0))) || any(greaterThanEqual(slot, textureSize(u_picks, 0)))) discard;
    shown = texelFetch(u_picks, slot, 0);
    if (codeOf(shown) != code) discard;
    code = heavier(code, shown.rgb, lit);
  }
  code -= ${DRAWN};
  float ink = inkOf(code, at - corner);
  bool blank = u_over && blankAt(cell, at - corner, box, slack);
  // Most of it is not a stroke: what follows is only worked out for those.
  if (ink == 0.0 && !blank) discard;
  // Leaves, and what is parked, are in front of it: what it clears is blank by now.
  if (!u_stands) for (int i = 0; i < 4; i++) {
    ivec2 next = ivec2(i & 1, i >> 1), share = next * into + (1 - next) * (box - into);
    ivec2 on = slot + next;
    if (any(lessThanEqual(share, slack)) || any(lessThan(on, ivec2(0))) || any(greaterThanEqual(on, textureSize(u_picks, 0)))) continue;
    if ((codeOf(texelFetch(u_picks, on, 0)) & ${DRAWN - 1}) != 0) discard;
  }
  // As lit as the ground under its middle.
  // What stands is among the ground's characters, and those are lit by now.
  vec3 color = u_stands ? shown.rgb : inBeam(shown.rgb, under);
  color = flashed(relit(color, lit));
  if (u_over) {
    o_color = blank ? vec4(mix(u_paper, color, ink), 1.0) : vec4(color, ink);
    return;
  }
  vec2 on = screen + u_labelShift, label = labelInk(on);
  if (label.y > 0.0) {
    color *= mix(1.0, ${float(LABEL_BOX.dim)}, label.y);
    ink *= 1.0 - rimAt(on, label.x);
  }
  if (ink == 0.0) discard;
  o_color = vec4(color, ink);
}
`;
