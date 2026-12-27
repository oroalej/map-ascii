/**
 * Whoever moves, in characters (drawings/agents.ts): each is a quad of one fragment a character,
 * which takes its drawing out of `u_stamps` (drawings/stamps.ts) and colors it by what each character
 * is. What stands goes right into the picks; whoever glides goes onto a sheet of their own, `u_apart`,
 * from which they are printed between the ground's characters (shaders/drawings/glide.ts).
 */
import { SERVED_COLORS } from '../../characters';
import { Role } from '../../drawings/stamps';
import { showerGlsl } from '../../life/cloudburst';
import { CellBit } from '../../life/config';
import { HEADS } from '../../life/headlight-looks';
import { BEACON_COLORS, BRAKE_COLOR, FLASH_COLOR, HEAD_COLOR } from '../../life/lamps';
import { mireGlsl } from '../../life/mire';
import { skyNoiseGlsl } from '../../life/sky';
import { TURN_SIGNAL_COLOR } from '../../life/turn-signals';
import { overRainGlsl } from '../ascii';
import { asVec3, drawingGlsl, letter } from '../drawings';
import { float } from '../float';
import { ambientGlsl } from '../glyph';
import { cellHashGlsl } from '../hash';
import { leftGlsl } from './blackout';
import { cloudyGlsl, SHADED } from './clouds';
import { headTintGlsl } from './headlights';
import { miredGlsl } from './mire';
import { feetGlsl } from './shade';
import { bits, HIGH, shownGlsl, subAt } from './shown';
import { UNDER, wetGlsl } from './streets';
import { HIGH as STEPS_UP } from '../tilt';

/** What `a_look`'s last number says, over the kinds of ground it goes on (config.ts `CellBit`). */
export const Flag = {
  /** Nobody is half there: it shows while its middle does, less what a crown or a roof covers. */
  whole: 1 << 7,
  held: 1 << 8,
  off: 1 << 9,
  /** It stands up on a map that leans: beside its drawing is how high each character is (drawings/stand). */
  stands: 1 << 10,
  left: 1 << 11,
  right: 1 << 12,
  candle: 1 << 13,
  /** The ground is not cleared around it. */
  bare: 1 << 18,
  /** It is up where the eaves are: of what covers the ground, only leaves are over it. */
  high: HIGH,
  /** It is flat on the ground, and in the shade and under water as the ground is. */
  lies: 1 << 20,
  /** It stands still and has nobody in it, so it is as dark as the ground is in a storm's power cut. */
  still: 1 << 21,
  /** It is beside the street, where the ground is higher; if it only stands there, its pit fills up all the same. */
  beside: 1 << 22,
  /** The rain comes down behind it. */
  fore: 1 << 23,
  /**
   * The color of its beacon's two halves, two bits each: dark, red, blue or white. Of a person, which
   * of `SERVED_COLORS` what they hold has.
   */
  beacon: 14,
} as const;

/** How bright the water and the mud in a pit are, next to those round it. */
const PIT = 0.6;
/** A lamp to reverse by: colder than those ahead, and brighter than any paint. */
const REVERSE = asVec3([0.94, 0.98, 1]);

export const agentVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec2 a_place;  // its top left, in characters
layout(location = 1) in vec4 a_stamp;  // where its drawing is in u_stamps, less how dim it is (movers/crowd.ts), with its headlights (life/headlight-looks.ts), and how large
layout(location = 2) in vec4 a_look;   // its paint, its second color, its third, and Flag
layout(location = 3) in vec3 a_apart;  // its place on the sheet, and where what hides it starts, or -1
layout(location = 4) in vec2 a_whose;  // how far it is to the middle of whose hand or foot it is, in characters
uniform sampler2D u_subClass;
uniform sampler2D u_stamps;
uniform bool u_apart;
uniform vec2 u_slots;                  // what is drawn into, in characters
uniform float u_perMeter;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_rain;          // how dark it is with rain, 0-1
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
flat out ivec2 v_from;
flat out vec2 v_place;
flat out ivec4 v_hidden;
flat out vec3 v_paint;
flat out vec3 v_accent;
flat out vec3 v_crown;
flat out int v_flags;
flat out float v_light;        // how much of its light it has, 0-1
flat out float v_rain;         // the same where it stands
flat out int v_heads;          // what its headlights are like, 0-63
flat out float v_clouded;      // how far it is in a cloud's shadow, 0-1
${cellHashGlsl}
${skyNoiseGlsl}
${cloudyGlsl}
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
  v_light = 1.0 - fract(a_stamp.x);
  v_heads = int(fract(a_stamp.y) * ${float(HEADS.all)});
  vec2 middle = 0.5 * a_stamp.zw;
  bool up = (v_flags & ${Flag.stands}) != 0;
  if (up) {
    ivec2 beside = ivec2(a_stamp.xy) + ivec2(a_stamp.z, 0);
    middle = vec2(texelFetch(u_stamps, beside, 0).g, texelFetch(u_stamps, beside + ivec2(1, 0), 0).g) * 127.5;
  }
  vec2 stands = (a_place + middle + a_whose) * u_box - u_offset;
  if (up) stands -= vec2(riseAt(stands, texelFetch(u_stamps, ivec2(a_stamp.xy) + ivec2(a_stamp.z + 2.0, 0), 0).g * ${float(255 / STEPS_UP)})) * u_box;
  v_rain = u_rain;
  if (u_rain > 0.0) v_rain = max(u_rain, showerAt(stands));
  v_clouded = u_cloudDepth * cloudedAt(u_meterOrigin + (stands + u_shift) / u_cell * u_meterStep);
  bool gone = (v_flags & ${Flag.whole}) != 0 && (up ? (v_flags & ${CellBit.bird | HIGH}) == 0 && !shown(${subAt('stands')}, v_flags & ${bits}) : covered(stands, v_flags));
  vec2 at = to + vec2(gl_VertexID & 1, gl_VertexID >> 1) * a_stamp.zw;
  gl_Position = gone ? vec4(2.0, 2.0, 0.0, 1.0) : vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const agentFragment = () => /* glsl */ `${drawingGlsl}
uniform sampler2D u_stamps;
uniform bool u_apart;
uniform float u_daylight;
uniform float u_lampDay;       // the daylight that lamps go by (life/lamp-day.ts)
uniform float u_haze;          // 0-1: whether there is fog about
uniform vec3 u_noonLift;
uniform float u_time;
// The moon's phase passes over them unnoticed, and a cloud's shadow is v_clouded.
const float cloudShade = 1.0;
const float u_moon = 0.5;
uniform sampler2D u_ground;    // the picks of what stands still
uniform sampler2D u_hidden;    // which characters are behind somebody else's
uniform float u_kerb;          // how much higher the ground beside the streets is, m
flat in ivec2 v_from;
flat in vec2 v_place;          // where it is on the map, from where it is drawn, in characters
flat in ivec4 v_hidden;
flat in vec3 v_paint;
flat in vec3 v_accent;
flat in vec3 v_crown;
flat in int v_flags;
flat in float v_light;
flat in float v_rain;
flat in float v_clouded;
flat in int v_heads;
${shownGlsl}
${feetGlsl}
${ambientGlsl}
${wetGlsl}${mireGlsl}${miredGlsl}${leftGlsl}${overRainGlsl}${headTintGlsl}
const vec3 served[${SERVED_COLORS.length}] = vec3[](${SERVED_COLORS.map((c) => asVec3([c >> 16, (c >> 8) & 255, c & 255].map((v) => v / 255))).join()});
vec3 beacon(int color) {
  return color == 0 ? v_accent * 0.4 : color == 1 ? ${asVec3(BEACON_COLORS[0])} : color == 2 ? ${asVec3(BEACON_COLORS[1])} : ${asVec3(BEACON_COLORS[2])};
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
  if (role == ${Role.clear} && !u_apart && inShade(ivec2(gl_FragCoord.xy))) discard;
  // The ground there has the shadow's own characters by now. The fence round a site isn't on it.
  bool lies = (v_flags & ${Flag.lies}) != 0 && role != ${Role.accent};
  ivec2 ground = ivec2(floor(gl_FragCoord.xy + v_place));
  if (lies && inShade(ground)) discard;
  vec2 at = here();
  bool up = (v_flags & ${Flag.stands}) != 0;
  if (up) {
    float raised = texelFetch(u_stamps, ivec2(gl_FragCoord.xy) + v_from + ivec2(v_hidden.z, 0), 0).r * ${float(255 / STEPS_UP)};
    if ((v_flags & ${CellBit.bird}) == 0 && (leaves(at) || behindHouse(slotOf(at), raised))) discard;
    // The light is that of the ground under it.
    at -= vec2(riseAt(at, raised)) * u_box;
    // A bridge lies over a boat; everybody else is where they may be.
    if ((v_flags & ${CellBit.boat | Flag.whole}) == ${CellBit.boat} && !shown(${subAt('at')}, v_flags & ${bits})) discard;
  }
  vec4 seen = sceneAt(at, 3.0);
  if (sparked(seen)) discard;
  if (!up && (v_flags & ${CellBit.bird}) == 0) {
    if (shaded(at) || hidden(at, v_flags) || ((v_flags & ${Flag.high}) == 0 && ((v_flags & ${Flag.whole}) != 0 ? roofed(${subAt('at')}) : !shown(${subAt('at')}, v_flags & ${bits})))) discard;
  }
  // What lies on the ground is under water and mud with it, character by character (streets.ts).
  bool beside = (v_flags & ${Flag.beside}) != 0, bottom = role == ${Role.faint};
  if (lies || (beside && bottom)) {
    vec2 deep = floodAt(metersAt(at)) - (beside ? u_kerb : 0.0);
    if (deep.x > ${UNDER.covers} || mired(deep.y, spot())) {
      if (!bottom) discard;
      // A pit is full of it: that is deeper there, and so it is darker.
      vec4 full = texelFetch(u_ground, ground, 0);
      o_pick = vec4(full.rgb * ${PIT}, full.a);
      return;
    }
  }
  float night = darkness();
  // Lamps come on with the dusk, under a storm, and in rain and fog.
  float lamps = max(max(smoothstep(0.3, 0.7, 1.0 - u_lampDay), u_haze), smoothstep(0.2, 0.5, v_rain));
  bool lit = (v_flags & ${Flag.off}) == 0;
  int glyph = int(drawn.r);
  vec3 color = v_paint, glow = vec3(0.0);
  if (role == ${Role.roof}) color *= 0.86;
  else if (role == ${Role.glass}) color = vec3(0.45, 0.76, 0.95);
  else if (role == ${Role.trim}) color = mix(color, vec3(0.5, 0.52, 0.56), 0.7);
  else if (role == ${Role.accent}) color = v_accent;
  else if (role == ${Role.wheel}) color = vec3(0.5, 0.52, 0.58);
  else if (role == ${Role.skin}) color = vec3(0.9, 0.62, 0.44);
  else if (role == ${Role.faint} || role == ${Role.trail}) color *= 0.62;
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
  else if (role == ${Role.flash}) glow = color = ${asVec3(FLASH_COLOR.lamp)};
  else if (role == ${Role.reverse}) glow = color = ${REVERSE};
  else if (role == ${Role.glow}) glow = color;
  else if (role == ${Role.eyes}) glow = color = v_accent;
  else if (role == ${Role.wall}) color = v_accent * 0.38;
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
    // The road behind a brake lamp, red in the dark, or white behind who backs up, and before
    // headlights that blink.
    if (lamps < 0.4) glyph = ${letter(' ')};
    color = glow = glyph == ${letter(' ')} ? vec3(0.0) : glyph == ${letter('+')} ? ${asVec3(FLASH_COLOR.road)} : glyph == ${letter('.')} ? ${REVERSE} * 0.6 : ${asVec3(BRAKE_COLOR.lamp)} * 0.7;
  }
  else if (role >= ${Role.beacon}) glow = color = beacon((v_flags >> (${Flag.beacon} + 2 * (role - ${Role.beacon}))) & 3);
  else if (role >= ${Role.head}) {
    // Lamps: each its own white ahead, or dark glass, a small dim red behind, and amber on the side it turns to.
    bool front = role < ${Role.tail};
    int side = (role - ${Role.head}) & 1;
    int own = v_heads - 1;
    bool dead = front && own >= 0 && ((own >> side) & 1) != 0;
    color = !front ? vec3(0.66, 0.1, 0.08) : dead ? vec3(0.3, 0.32, 0.36) : own < 0 ? ${asVec3(HEAD_COLOR)} : headTint(float(own >> 2) / ${float(HEADS.steps)});
    if (lit && !dead) glow = color * lamps;
    color = front ? mix(v_paint, color, 0.55) : color * 0.7;
    if ((v_flags & (side == 0 ? ${Flag.left} : ${Flag.right})) != 0) glow = ${asVec3(TURN_SIGNAL_COLOR)};
  }
  if ((v_flags & ${CellBit.vehicle | CellBit.train}) != 0) {
    // What it drives past shines in its glass and its bright edges, there on the ground: it slides
    // over them as they move, and holds still as they do.
    ivec2 at = spot();
    if ((role == ${Role.glass} || role == ${Role.lit}) && ((at.x + 2 * at.y) & 63) < 4) color = mix(color, vec3(1.0), 0.5);
    int flash = (v_flags >> ${Flag.beacon}) & 15;
    if (flash != 0) {
      // White light brings out its own paint: a fire truck stays red in it.
      int lamp = (flash & 3) != 0 ? flash & 3 : flash >> 2;
      color = mix(color, lamp == 3 ? min(color * 1.8, vec3(1.0)) : beacon(lamp), 0.2 + 0.2 * night);
    }
  }
  // At night whatever light falls on the ground there falls on it too, and it never goes black.
  float pool = night * smoothstep(0.06, 0.4, lightOf(seen.rgb));
  vec3 ink = max(mix(daylit(color), color, pool), color * vec3(0.72, 0.74, 0.82));
  ink *= mix(vec3(1.0), ${asVec3(SHADED.life)}, v_clouded);
  if (lies) ink *= mix(vec3(1.0), ${asVec3(SHADED.sun)}, shadeOn(ground));
  if (u_night > 0.0 && (v_flags & ${Flag.still}) != 0) ink *= leftAt(at);
  if ((v_flags & ${Flag.candle}) != 0) ink = max(ink, color * mix(vec3(0.7), vec3(1.0, 0.8, 0.5), night));
  seen.a = (v_flags & ${Flag.held}) != 0 ? 1.0 : 0.0;
  if ((v_flags & ${Flag.fore}) != 0) glyph = overRain(glyph);
  put(glyph, max(ink, glow) * v_light, seen);
}
`;
