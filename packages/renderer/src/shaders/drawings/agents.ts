/**
 * Whoever moves, in characters (drawings/agents.ts): each is a quad of one fragment a character,
 * which takes its drawing out of `u_stamps` (drawings/stamps.ts) and colors it by what each character
 * is. What stands goes right into the picks; whoever glides goes onto a sheet of their own, `u_apart`,
 * from which they are printed between the ground's characters (shaders/drawings/glide.ts).
 */
import { SERVED_COLORS } from '../../characters';
import { classId, MAX_CLASSES } from '../../classes';
import { Role } from '../../drawings/stamps';
import { SUB } from '../../glyphs/select';
import { showerGlsl } from '../../life/cloudburst';
import { CellBit } from '../../life/config';
import { BRAKE_COLOR } from '../../life/lamps';
import { skyNoiseGlsl } from '../../life/sky';
import { TURN_SIGNAL_COLOR } from '../../life/turn-signals';
import { asVec3, drawingGlsl, letter } from '../drawings';
import { ambientGlsl } from '../glyph';
import { cellHashGlsl } from '../hash';
import { shownGlsl as leaningGlsl, tiltGlsl } from '../tilt';
import { cloudyGlsl, SHADED } from './clouds';

/** What `a_look`'s last number says, over the kinds of ground it goes on (config.ts `CellBit`). */
export const Flag = {
  /** Nobody is half there: it shows while its middle does, less what a crown or a roof covers. */
  whole: 1 << 7,
  held: 1 << 8,
  off: 1 << 9,
  left: 1 << 11,
  right: 1 << 12,
  candle: 1 << 13,
  /** The ground is not cleared around it. */
  bare: 1 << 18,
  /** It is up where the eaves are: of what covers the ground, only leaves are over it. */
  high: 1 << 19,
  /**
   * The color of its beacon's two halves, two bits each: dark, red, blue or white. Of a person, which
   * of `SERVED_COLORS` what they hold has.
   */
  beacon: 14,
} as const;

const bits = CellBit.vehicle | CellBit.person | CellBit.boat | CellBit.bird | CellBit.train;

/** How high up `Flag.high` is, m. */
const EAVES = 7;

const subAt = (at: string) =>
  `clamp(ivec2((${at} + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_subClass, 0) - 1)`;

/** Beside a class's `CellBit`s: it lies over whoever is there, as leaves and roofs do. */
export const COVER = 1 << 10;

/** Whether whoever goes on these kinds of ground may be seen on what is there. */
const shownGlsl = /* glsl */ `
uniform int u_bits[${MAX_CLASSES}];
uniform sampler2D u_subAttr;
uniform sampler2D u_crowns;            // the sub-cells with the trees' crowns, whoever draws them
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
bool hidden(vec2 at, int flags) { return behindHouse(slotOf(at), (flags & ${Flag.high}) != 0 ? ${EAVES}.0 : 0.0); }
bool roofed(ivec2 at) {
  int bits = u_bits[int(texelFetch(u_subClass, at, 0).r * 255.0 + 0.5)];
  return (bits & ${COVER}) != 0 && ((bits & ${CellBit.grounds}) == 0 || texelFetch(u_subAttr, at, 0).r > 0.0);
}
bool shown(ivec2 at, int bits) {
  if ((bits & ${CellBit.bird}) != 0) return true;
  int cls = int(texelFetch(u_subClass, at, 0).r * 255.0 + 0.5);
  return (u_bits[cls] & bits) != 0 || ((bits & ${CellBit.person}) != 0 &&
    (u_bits[cls] & ${CellBit.grounds}) != 0 && texelFetch(u_subAttr, at, 0).r == 0.0);
}
`;

export const agentVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec2 a_place;  // its top left, in characters
layout(location = 1) in vec4 a_stamp;  // where its drawing is in u_stamps, and how large
layout(location = 2) in vec4 a_look;   // its paint, its second color, its third, and Flag
layout(location = 3) in vec3 a_apart;  // its place on the sheet, and where what hides it starts, or -1
uniform sampler2D u_subClass;
uniform bool u_apart;
uniform vec2 u_slots;                  // what is drawn into, in characters
uniform float u_perMeter;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_rain;          // how hard it rains, 0-1
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
flat out ivec2 v_from;
flat out vec2 v_place;
flat out ivec4 v_hidden;
flat out vec3 v_paint;
flat out vec3 v_accent;
flat out vec3 v_crown;
flat out int v_flags;
flat out float v_rain;         // the same where it stands
flat out float v_clouded;      // how far it is in a cloud's shadow, 0-1
${cellHashGlsl}
${skyNoiseGlsl}
${cloudyGlsl}
${tiltGlsl}
${leaningGlsl}
${shownGlsl}
${showerGlsl}
vec3 unpacked(float color) {
  int c = int(color);
  return vec3(c >> 16, (c >> 8) & 255, c & 255) / 255.0;
}
void main() {
  vec2 to = u_apart ? a_apart.xy : a_place;
  v_from = ivec2(a_stamp.xy) - ivec2(to);
  v_place = a_place - to;
  v_hidden = ivec4(ivec2(to), int(a_stamp.z), int(a_apart.z));
  v_paint = unpacked(a_look.x);
  v_accent = unpacked(a_look.y);
  v_crown = unpacked(a_look.z);
  v_flags = int(a_look.w);
  vec2 stands = (a_place + 0.5 * a_stamp.zw) * u_box - u_offset;
  v_rain = u_rain;
  if (u_rain > 0.0) v_rain = max(u_rain, showerAt(stands));
  v_clouded = u_cloudDepth * cloudedAt(u_meterOrigin + (stands + u_shift) / u_cell * u_meterStep);
  bool gone = false;
  if ((v_flags & ${Flag.whole}) != 0) {
    // Its middle, or either side of it where that is between two characters.
    vec2 e = vec2(0.4 * u_box.x, 0.0);
    gone = (v_flags & ${CellBit.bird}) == 0 && (hidden(stands, v_flags) || shaded(stands - e) || shaded(stands + e) || ((v_flags & ${Flag.high}) == 0 && !shown(${subAt('stands')}, v_flags & ${bits})));
  }
  vec2 at = to + vec2(gl_VertexID & 1, gl_VertexID >> 1) * a_stamp.zw;
  gl_Position = gone ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const agentFragment = () => /* glsl */ `${drawingGlsl}
uniform sampler2D u_stamps;
uniform float u_daylight;
uniform vec3 u_noonLift;
uniform float u_time;
// The moon's phase passes over them unnoticed, and a cloud's shadow is v_clouded.
const float cloudShade = 1.0;
const float u_moon = 0.5;
uniform sampler2D u_ground;    // the picks of what stands still
uniform sampler2D u_hidden;    // which characters are behind somebody else's
flat in ivec2 v_from;
flat in vec2 v_place;          // where it is on the map, from where it is drawn, in characters
flat in ivec4 v_hidden;
flat in vec3 v_paint;
flat in vec3 v_accent;
flat in vec3 v_crown;
flat in int v_flags;
flat in float v_rain;
flat in float v_clouded;
${tiltGlsl}
${leaningGlsl}
${shownGlsl}
${ambientGlsl}
${cellHashGlsl}
const vec3 served[${SERVED_COLORS.length}] = vec3[](${SERVED_COLORS.map((c) => asVec3([c >> 16, (c >> 8) & 255, c & 255].map((v) => v / 255))).join()});
vec3 beacon(int color) {
  return color == 0 ? v_accent * 0.4 : color == 1 ? vec3(1.0, 0.25, 0.2) : color == 2 ? vec3(0.35, 0.5, 1.0) : vec3(1.0);
}
// The middle of this character on the map, in canvas px, and the ground's own that is there.
vec2 here() { return (gl_FragCoord.xy + v_place) * u_box - u_offset; }
ivec2 spot() { return (u_base + ivec2(floor(gl_FragCoord.xy + v_place))) & 4095; }
bool behind() {
  if (v_hidden.w < 0) return false;
  ivec2 at = ivec2(gl_FragCoord.xy) - v_hidden.xy;
  int i = v_hidden.w + at.y * v_hidden.z + at.x, wide = textureSize(u_hidden, 0).x;
  return texelFetch(u_hidden, ivec2(i % wide, i / wide), 0).r > 0.0;
}
// Of a character on the ground, 0-1, another one rate times a second.
float restless(float rate) {
  return float(cellHash(spot() + ivec2(int(u_time * rate) * 31, 0)) & 255u) / 255.0;
}
void main() {
  vec2 drawn = texelFetch(u_stamps, ivec2(gl_FragCoord.xy) + v_from, 0).rg * 255.0 + 0.5;
  int role = int(drawn.g);
  if (role == ${Role.none} || (role == ${Role.clear} && (v_flags & ${Flag.bare}) != 0) || behind()) discard;
  vec2 at = here();
  vec4 seen = sceneAt(at, 3.0);
  if (sparked(seen)) discard;
  if ((v_flags & ${CellBit.bird}) == 0) {
    if (hidden(at, v_flags) || shaded(at) || ((v_flags & ${Flag.high}) == 0 && ((v_flags & ${Flag.whole}) != 0 ? roofed(${subAt('at')}) : !shown(${subAt('at')}, v_flags & ${bits})))) discard;
  }
  float night = darkness();
  // Lamps come on with the dusk, and in the rain.
  float lamps = max(smoothstep(0.3, 0.7, 1.0 - u_daylight), smoothstep(0.2, 0.5, v_rain));
  bool lit = (v_flags & ${Flag.off}) == 0;
  int glyph = int(drawn.r);
  vec3 color = v_paint, glow = vec3(0.0);
  if (role == ${Role.roof}) color *= 0.86;
  else if (role == ${Role.glass}) color = vec3(0.45, 0.76, 0.95);
  else if (role == ${Role.trim}) color = mix(color, vec3(0.5, 0.52, 0.56), 0.7);
  else if (role == ${Role.accent}) color = v_accent;
  else if (role == ${Role.wheel}) color = vec3(0.5, 0.52, 0.58);
  else if (role == ${Role.skin}) color = vec3(0.9, 0.62, 0.44);
  else if (role == ${Role.faint}) color *= 0.62;
  else if (role == ${Role.pale}) color = vec3(0.9, 0.93, 0.9);
  else if (role == ${Role.beak}) color = vec3(1.0, 0.74, 0.25);
  else if (role == ${Role.crown}) color = v_crown;
  else if (role == ${Role.lit}) color = min(color * 1.18 + 0.1, vec3(1.0));
  else if (role == ${Role.shade}) color *= 0.62;
  else if (role == ${Role.under}) color = v_accent * 0.7;
  else if (role == ${Role.foam}) {
    float at = restless(5.0);
    if (at < 0.2) discard;
    glyph = at < 0.45 ? ${letter("'")} : at < 0.6 ? ${letter('.')} : glyph;
    color = mix(vec3(0.62, 0.82, 0.92), vec3(0.95), at);
  } else if (role == ${Role.steam}) {
    float at = restless(3.0);
    if (at < 0.35) discard;
    glyph = at < 0.55 ? ${letter('.')} : at < 0.8 ? ${letter("'")} : glyph;
    color = vec3(0.45 + 0.4 * at);
  } else if (role == ${Role.flame}) {
    float at = restless(9.0);
    color = mix(vec3(1.0, 0.55, 0.15), vec3(1.0, 0.88, 0.45), at);
    glow = color * (0.75 + 0.25 * at);
  } else if (role == ${Role.spin}) {
    int turn = lit ? int(u_time * 6.0) & 3 : 0;
    glyph = turn == 0 ? ${letter('|')} : turn == 1 ? ${letter('/')} : turn == 2 ? ${letter('-')} : ${letter('\\')};
    color = vec3(0.62, 0.65, 0.7);
  } else if (role == ${Role.cloth}) color = v_crown * (0.85 + 0.15 * sin(float(spot().x + spot().y) * 1.3));
  else if (role == ${Role.signal}) glow = color = ${asVec3(TURN_SIGNAL_COLOR)};
  else if (role == ${Role.brake}) glow = color = ${asVec3(BRAKE_COLOR.lamp)};
  else if (role == ${Role.glow}) glow = color;
  else if (role == ${Role.eyes}) glow = color = v_accent;
  else if (role == ${Role.pool}) {
    if (lamps < 0.05) discard;
    // It is bright for most of the way, and falls off at its rim.
    float at = restless(0.0), near = sqrt(float(glyph) / 9.0);
    vec4 was = texelFetch(u_ground, ivec2(gl_FragCoord.xy + v_place), 0);
    int there = int(was.a * 255.0 + 0.5) & 127;
    color = mix(v_accent, v_paint, near) * lamps;
    // Kerbs, lines, grass and all that stands there are only warmed, the less the farther off. On bare
    // ground each character keeps its own as the light goes by, and some of them none.
    if (there != ${letter(' ')} && there != ${letter('.')} && there != ${letter(':')}) {
      glyph = there;
      color = mix(was.rgb, max(was.rgb, color), near);
    } else if (at > 0.5 + 0.6 * near) discard;
    else glyph = at < 0.45 * near ? ${letter('+')} : at < 0.95 * near ? ${letter(':')} : ${letter('.')};
    glow = color;
  }
  else if (role == ${Role.food}) color = served[(v_flags >> ${Flag.beacon}) & 15];
  else if (role == ${Role.clear}) {
    // The road behind a brake lamp, red in the dark.
    if (lamps < 0.4) glyph = ${letter(' ')};
    color = glow = glyph == ${letter(' ')} ? vec3(0.0) : ${asVec3(BRAKE_COLOR.lamp)} * 0.7;
  }
  else if (role >= ${Role.beacon}) glow = color = beacon((v_flags >> (${Flag.beacon} + 2 * (role - ${Role.beacon}))) & 3);
  else if (role >= ${Role.head}) {
    // Lamps: white ahead, a small dim red behind, and amber on the side it turns to.
    bool front = role < ${Role.tail};
    int side = (role - ${Role.head}) & 1;
    color = front ? vec3(1.0, 0.95, 0.74) : vec3(0.66, 0.1, 0.08);
    if (lit) glow = color * lamps;
    color = front ? mix(v_paint, color, 0.55) : color * 0.7;
    if ((v_flags & (side == 0 ? ${Flag.left} : ${Flag.right})) != 0) glow = ${asVec3(TURN_SIGNAL_COLOR)};
  }
  if ((v_flags & ${CellBit.vehicle | CellBit.train}) != 0) {
    // What it drives past shines in its glass and its bright edges, there on the ground: it slides
    // over them as they move, and holds still as they do.
    ivec2 at = spot();
    if ((role == ${Role.glass} || role == ${Role.lit}) && ((at.x + 2 * at.y) & 63) < 4) color = mix(color, vec3(1.0), 0.5);
    int flash = (v_flags >> ${Flag.beacon}) & 15;
    if (flash != 0) color = mix(color, beacon((flash & 3) != 0 ? flash & 3 : flash >> 2), 0.2 + 0.2 * night);
  }
  // At night whatever light falls on the ground there falls on it too, and it never goes black.
  float pool = night * smoothstep(0.06, 0.4, lightOf(seen.rgb));
  vec3 ink = max(mix(daylit(color), color, pool), color * vec3(0.72, 0.74, 0.82));
  ink *= mix(vec3(1.0), ${asVec3(SHADED.life)}, v_clouded);
  if ((v_flags & ${Flag.candle}) != 0) ink = max(ink, color * mix(vec3(0.7), vec3(1.0, 0.8, 0.5), night));
  seen.a = (v_flags & ${Flag.held}) != 0 ? 1.0 : 0.0;
  put(glyph, max(ink, glow), seen);
}
`;
