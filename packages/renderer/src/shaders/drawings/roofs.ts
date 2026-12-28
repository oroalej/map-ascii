/**
 * Roofs as ASCII drawings (drawings/roofs.ts), in two programs over the cells' own record of what
 * stands where (class, height, and where on which roof: glyphs/roofs.ts `RoofBit`):
 *
 * - `roofFragment` runs once a character: the ridge and the hips as bright lines, sheets in rows down
 *   each slope, the one in the sun bright and the other dark, some of them rusty; a slab in its panels,
 *   and what stands on it; and the wall a building shows, or the shadow it casts, away from the sun.
 * - `wallVertex` and `wallFragment` draw each wall's top edge as a line one character wide, from the
 *   buildings' own corners (raster/wall-records.ts); and at the buildings' middles, from their points,
 *   what tells them apart: a cross, a flag, a dome's rings.
 */
import { RoofShape } from '@atlas/shared';
import { FITS } from '../../characters';
import { Flags, MAX_CLASSES, PAINT_MASK, PastBit, ROOF_PAINT_COUNT, RoofMake } from '../../classes';
import { ROOF_HALF, RoofBit } from '../../glyphs/roofs';
import { SUB } from '../../glyphs/select';
import { gustGlsl } from '../../life/gusts';
import { LampState, lightByte, TORCH_LIGHT } from '../../life/lights';
import { ROOM, roomGlsl } from '../../life/rooms';
import { SKY, skyNoiseGlsl } from '../../life/sky';
import { CellState } from '../../picking';
import { candlesGlsl, cutGlsl, FIRE_LIGHT, ownGlsl } from '../../power/mark';
import { Paint } from '../../raster/roof-paints';
import { AWNING } from '../../raster/tile-marks';
import { asVec3, drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { packedGlsl } from '../packed';
import { beamsGlsl, Shown, leaningGlsl, openGlsl, tiltGlsl } from '../tilt';
import { flagGlsl } from './flags';
import { homeGlowGlsl, homeGlsl, homeRoomGlsl } from './homes';
import { lampQuarterGlsl, roomLampGlsl } from './lamplight';
import { roofWetGlsl } from './roof-wet';
import { overgrownGlsl } from './vines';

/**
 * How the shaders know a class: what stands (a roof, a slab, a part of a landmark), the ground it
 * stands on, or a street that a shop's awning hangs over.
 */
export const Built = { none: 0, roof: 1, slab: 2, part: 3, ground: 4, street: 5 } as const;

/** Up to how many m a character covers every building has its outline. */
const CLOSE = 1.25;
/** A roof fewer characters across than this is only its two slopes. */
export const PLAIN = 11;
/**
 * The light that falls out of a lit window onto the ground before it: so far, m, how much of it is
 * left there, and with which character. Up to how many m a character covers it shows.
 */
const SPILL = [
  { far: 0.8, light: 1, glyph: "'*'" },
  { far: 1.6, light: 0.8, glyph: "'+'" },
  { far: 2.6, light: 0.66, glyph: "':'" },
  { far: 3.6, light: 0.5, glyph: "'.'" },
] as const;
const SPILLS = 2.4;
/**
 * In a brownout a window has only a candle or a flashlight behind it: so much of a lamp's light, of
 * which the dark (blackout.ts) leaves less than half. It reaches the ground right before the window and
 * no further, so much of it.
 */
const FAINT = { candle: 1.2, torch: 0.95, spill: 0.4 } as const;

/** What a patched roof is made of: rust, darker rust, bare iron and an old tarp, by turns. */
const SHEETS = ['0.95, 0.42, 0.16', '0.62, 0.3, 0.2', '0.78, 0.86, 0.94', '0.36, 0.56, 0.86'];
/** How large its sheets are, m. */
const SHEET = { wide: 2.1, long: 2.6 } as const;
/**
 * A long roof has a run of clear sheets every so many m, to let the day in: from the ridge to the
 * eaves, or only a short one, or none. Along most ridges stands a vent, so far to each side, m, and
 * so far from the gables, in one piece or in several. A school's roof has a joint where one classroom
 * ends and the next begins, 9 m on.
 */
const RUNS = { hall: [12, 9, 15], room: 9 } as const;
const VENT = { half: 1.3, clear: 6, least: 5, piece: 16, gap: 5 } as const;
/**
 * A roof by night where no lamp shines on it: how much of its light and of its color goes, and what
 * that leaves leans to; and between how much of a lamp's pool it gets both back.
 */
const DARK = { dim: 0.4, gray: 0.6, cool: [0.76, 0.92, 1.26], lit: [0.04, 0.3] } as const;
/** Under a roof on columns: how far apart the joints of its floor are, m, and how light it is by day and at night. */
const FLOOR = { slab: 4, shade: 0.62, lamps: 0.8 } as const;
/** A gas station's canopy, m: how wide its painted edge is, and how far apart the lights under it. */
const CANOPY = { edge: 1.1, lights: 5 } as const;

/** Where a point of the screen is in the cells' record, and what stands there. */
export const builtGlsl = /* glsl */ `
uniform sampler2D u_subAttr;
uniform vec4 u_look[${MAX_CLASSES}];   // a class's color, and what of ${'`Built`'} it is
const vec2 SUBS = vec2(${SUB.cols}.0, ${SUB.rows}.0);
ivec2 subOf(vec2 at) {
  return clamp(ivec2((at + u_shift) / u_cell * SUBS), ivec2(0), textureSize(u_subAttr, 0) - 1);
}
int classOf(ivec2 sub) { return int(texelFetch(u_subClass, sub, 0).r * 255.0 + 0.5); }
// How high what stands here is, m: 0 on the ground.
float highAt(ivec2 sub) {
  float built = u_look[classOf(sub)].a;
  return built > 0.5 && built < ${Built.ground}.0 - 0.5 ? texelFetch(u_subAttr, sub, 0).r * 255.0 : 0.0;
}
bool stands(vec2 at, float high) { return abs(highAt(subOf(at)) - high) < 0.6; }
// The four corners of a box round 0, by turns.
vec2 cornerOf(int i) { return vec2(float(i & 1) * 2.0 - 1.0, float(i & 2) - 1.0); }
`;

export const strokeGlsl = /* glsl */ `// The character a line draws in this box, or -1: off is how far (px) the box's middle is past the
// line, along n across it. One to a row where it is steep, one to a column where it is flat.
int stroke(float off, vec2 n) {
  vec2 s = n * u_box;
  bool steep = abs(s.x) >= abs(s.y);
  if (!steep) s = s.yx;
  float at = -off / s.x, lean = -s.y / s.x, slope = abs(lean);
  if (!steep && slope <= 0.68) return at <= -0.31 || at > 0.69 ? -1 : at > 0.19 ? '_' : '-';
  if (at <= -0.5 || at > 0.5) return -1;
  return steep && slope < 0.55 && abs(at) + 0.5 * slope < 0.52 ? '|' : lean > 0.0 ? '\\' : '/';
}
`;
/** Which building stands there. Needs `u_subId`. */
export const idGlsl = /* glsl */ `uint idAt(ivec2 sub) {
  uvec3 id = uvec3(texelFetch(u_subId, sub, 0).rgb * 255.0 + 0.5);
  return id.r | id.g << 8u | id.b << 16u;
}
`;
/** Its paint, and whether its roof is a slab. Needs `u_subId`, `u_slabs` and `builtGlsl`. */
export const slabGlsl = /* glsl */ `// Which paint a roof has, from 1; 0 where its class says its color.
int paintByte(ivec2 sub) { return int(texelFetch(u_subId, sub, 0).a * 255.0 + 0.5); }
int paintAt(ivec2 sub) { return paintByte(sub) & ${PAINT_MASK}; }
// Whether a roof is a bare slab, by its class, its record or its paint.
bool slabAt(ivec2 sub) {
  int built = int(u_look[classOf(sub)].a);
  return built != ${Built.roof} || (u_slabs >> paintAt(sub) & 1) == 1 || texelFetch(u_subAttr, sub, 0).a == 0.0;
}
`;

export const paintGlsl = /* glsl */ `
uniform sampler2D u_subId;
uniform sampler2D u_glyphs;
uniform sampler2D u_stamps;    // drawings/furniture.ts stampSheet
uniform vec3 u_roofs[${ROOF_PAINT_COUNT}];
uniform vec2 u_sun;            // the way to it over the ground, east and south; shorter where the light is soft
uniform float u_high;          // 0-1: how much of a high sun there is, which lights the far side of a roof too
uniform vec3 u_air;            // the color the hour gives everything
vec3 air;                      // and what the moon makes of it, where no lamp outshines it
ivec2 slot;                    // which character it is of the roof: where it would be if nothing leaned
uniform float u_night;
uniform float u_dark;          // u_night, and less of it in a storm: how much light and color roofs lose without a lamp
uniform int u_slabs;           // which paints are bare concrete, a bit each
uniform float u_awake[${MAX_CLASSES}]; // how bright a class's roofs are, by who is up (drawings/roofs.ts)
uniform sampler2D u_light;     // the cells' lights, and which have no power (power/mark.ts)
uniform bool u_cut;            // whether there are any without
${cellHashGlsl}
float metersAcross() { return u_box.x / u_perMeter; }
${strokeGlsl}float peakOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
// A color as full as a character needs it.
vec3 fullOf(vec3 color) {
  color /= peakOf(color);
  return clamp(mix(vec3(dot(color, vec3(0.33))), color, 2.0), 0.0, 1.0);
}
${idGlsl}${homeGlsl}
// How much of a roof's light is left by who is up under it: a home knows, any other goes by its class.
// What falls on it from outside, as a street's lamp does, stays.
float awakeAt(ivec2 sub, vec4 seen) {
  vec4 home = homeAt(idAt(sub));
  return mix(home.a > 0.0 ? home.a : u_awake[classOf(sub)], 1.0, smoothstep(0.25, 0.5, lightOf(seen.rgb)));
}
${slabGlsl}// A roof's own color, as full as a character needs it, and how much light falls on it.
// \`own\`: how much of the light of its own lamps it stands in.
vec4 paintOf(ivec2 sub, vec4 seen, float own) {
  // Pointed at, or picked.
  int state = int(texelFetch(u_glyphs, sub / ivec2(SUBS), 0).b * 255.0 + 0.5) & 3;
  if (state > ${CellState.hover}) return vec4(u_accent, 1.0);
  int paint = paintAt(sub);
  vec4 look = u_look[classOf(sub)];
  vec3 color = paint > 0 && int(look.a) <= ${Built.slab} ? u_roofs[min(paint, ${ROOF_PAINT_COUNT}) - 1] : look.rgb;
  if ((u_slabs >> paint & 1) == 1) {
    // No two slabs are the same grey: limewash, moss, old paint.
    float hue = float(cellHash(ivec2(idAt(sub), 7)) & 255u) / 40.6;
    color = 0.8 + 0.2 * cos(hue + vec3(0.0, 2.1, 4.2));
  } else color = fullOf(color);
  color *= air;
  float light = peakOf(seen.rgb);
  color = mix(color, seen.rgb / max(light, 0.02), 0.1 + 0.2 * u_night);
  // By night only what a lamp shines on has its own color and its light: the rest is a dark, cool one.
  // Of the beams only a fire's reaches up here (power/mark.ts).
  int lamp = int(texelFetch(u_light, sub / ivec2(SUBS), 0).g * 255.0 + 0.5);
  bool low = (lamp & 7) == ${LampState.beam} && lamp != ${lightByte(LampState.beam, FIRE_LIGHT.seed)};
  float pool = low ? 0.0 : textureLod(u_light, (vec2(sub) + 0.5) / SUBS / vec2(textureSize(u_light, 0)), 0.0).r;
  float dark = u_dark * (1.0 - own) * (1.0 - smoothstep(${DARK.lit.map(float).join(', ')}, pool));
  color = mix(color, dot(color, vec3(0.33)) * ${asVec3(DARK.cool)}, ${float(DARK.gray)} * dark);
  // The higher it stands, the more of the light it has.
  float high = 0.94 + 0.18 * smoothstep(5.0, 16.0, texelFetch(u_subAttr, sub, 0).r * 255.0);
  high *= awakeAt(sub, seen);
  // A guess about the past is dimmed at every other character (classes.ts PastBit).
  if ((paintByte(sub) & ${PastBit.past | PastBit.guess}) == ${PastBit.past | PastBit.guess} && ((u_base.x + slot.x + u_base.y + slot.y) & 1) == 1) high *= 0.6;
  return vec4(color, state == ${CellState.hover} ? 1.25 : high * mix(0.6, 1.0, smoothstep(0.06, 0.5, light)) * (1.0 - ${float(DARK.dim)} * dark));
}
vec4 paintOf(ivec2 sub, vec4 seen) { return paintOf(sub, seen, 0.0); }
// A stamp's character, so far from the one at its middle, and its color; 0 where it has none.
vec4 stampAt(ivec3 stamp, ivec2 from) {
  ivec2 at = from + stamp.xy / 2;
  bool on = all(greaterThanEqual(at, ivec2(0))) && all(lessThan(at, stamp.xy));
  return on ? texelFetch(u_stamps, ivec2(at.x, stamp.z + at.y), 0) : vec4(0.0);
}
`;

/** What stands on roofs, in the order the kits below count them (drawings/roofs.ts `ROOFTOP`). */
export type Kits = Readonly<Record<'home' | 'trade' | 'slope', readonly number[]>>;
/** Eight things to a word, by the hash's bits. */
const packed = (kit: readonly number[]) =>
  `${kit.reduce((bits, kind, i) => bits + kind * 16 ** i, 0)}u`;

/**
 * Which thing stands at a place `mid` of a roof (`sub`), which lies along `walls`, and where, `place`,
 * on this one or on a map that leans (roof-things.ts); returns false where none does. Then, whether it
 * all fits on there. Both need `metersAt` and `u_things`.
 */
export const chosenGlsl = (
  kits: Kits,
  kind = 'int kind',
  place = 'vec2 place',
  slopes = 3,
) => /* glsl */ `  float across = metersAcross();
  int size = across < 0.6 ? 0 : across < ${CLOSE} ? 1 : 2;
  float pitch = size == 0 ? 6.0 : size == 1 ? 7.5 : 12.0;
  // Along and across the walls. The way to a thing is worked out from there too: some cards' sine is
  // a little off, which kilometers from the meters' origin adds up to half a block.
  vec2 meters = metersAt(mid) * walls;
  vec2 block = floor(meters / pitch);
  uint h = cellHash(ivec2(block) ^ ivec2(idAt(sub) & 4095u, size));
  if ((h & 15u) > (slab ? 13u : ${slopes}u)) return false;
  vec2 dice = vec2(float((h >> 8u) & 255u), float((h >> 16u) & 255u)) / 255.0;
  ${place} = mid + walls * ((block + 0.4 + 0.2 * dice) * pitch - meters) * u_perMeter;
  ${kind} = int((!slab ? ${packed(kits.slope)} : int(u_look[classOf(sub)].a) == ${Built.roof} ? ${packed(kits.home)} : ${packed(kits.trade)}) >> ((h >> 4u & 7u) * 4u) & 15u);
  ivec3 stamp = u_things[kind];
`;
export const fitsGlsl = /* glsl */ `  // Its shape is even or odd: its middle is where the character it is counted from says.
  vec2 center = (heart + 0.5 * vec2(stamp.xy & 1)) * u_box - u_offset;
  vec2 reach = (vec2(stamp.xy) * 0.5 + (size == 2 ? 0.0 : 0.55)) * u_box;
  vec4 id = texelFetch(u_subId, sub, 0), record = texelFetch(u_subClass, sub, 0);
  for (int i = 0; i < 4; i++) {
    ivec2 at = subOf(center + reach * cornerOf(i));
    if (texelFetch(u_subId, at, 0) != id || (!slab && faceOf(texelFetch(u_subClass, at, 0)) != faceOf(record))) return false;
  }
`;

/** The same in a fragment shader. On a map that leans they are drawn by themselves (roof-things.ts). */
const standingGlsl = (
  kits: Kits,
) => /* glsl */ `// What stands on a roof: one thing at most on each block of it, where all of it fits, on a slope on
// the one face of it. Blocks lie along the walls.
bool standing(vec2 mid, ivec2 sub, mat2 walls, bool slab, float light) {
${chosenGlsl(kits)}  vec2 heart = floor((place + u_offset) / u_box);
  vec2 from = vec2(slot) - heart;
  if (any(greaterThan(abs(from), vec2(5.0, 3.0)))) return false;
${fitsGlsl}  if (kind == 0) {
    // Washing is hung out and taken in line by line; a gust blows it to one side, where it flaps.
    vec2 press = pressAt(place, metersAt(place));
    uint line = h >> 24u;
    int look = float(line) / 255.0 >= u_washing ? 1 : length(press) < 0.18 ? 0 : (press.x < 0.0 ? 4 : 2) + (int(u_time * 2.5) + int(line) & 1);
    stamp.z += look * stamp.y;
  }
  vec4 one = stampAt(stamp, ivec2(from));
  if (one.a == 0.0) return false;
  glyph = int(one.a * 255.0 + 0.5) & 127;
  ink = one.rgb * air * light;
  return true;
}
`;

/** Whatever only a map that leans has (tilt.ts); the other's program stays without it. */
const tiltOnly = (tilted: boolean, glsl: string) => (tilted ? glsl : '');

/** Needs `u_lit`, `u_lamps`, `quarterOf(room)` (lamplight.ts) and what the rooms of homes.ts need. */
export const lampGlsl = /* glsl */ `${roomLampGlsl}// The light in the room behind a window, or none (life/rooms.ts). A room is known by where it is and
// by its roof's paint, which are the same for every visitor: idAt goes by which tile came first.
vec3 lampAt(ivec2 of, vec2 meters) {
  vec2 lit = u_lit[classOf(of)];
  ivec2 place = ivec2(meters / ${ROOM.size});
  uint room = cellHash(place + ivec2(paintAt(of) * 4096, 0));
  vec4 home = homeAt(idAt(of));
  // From afar they go out one by one.
  bool shows = float(room >> 8u & 255u) < 256.0 * u_lamps / u_night;
  float power = u_cut ? texelFetch(u_light, of / ivec2(SUBS), 0).b : 0.0;
  bool supplied = ${ownGlsl('power')};
  if (home.a > 0.0 ? !shows || !homeLit(place, room, home) : !roomLit(room, (supplied ? max(lit.x, 0.8) : lit.x) * u_lamps)) return vec3(0.0);
  // By a generator of its own the light is warm, and never quite steady; any faster it would rise
  // more than twice a second.
  if (supplied) return vec3(1.0, 0.7, 0.26) * (0.88 + 0.12 * sin(u_time * 9.0) * sin(u_time * 2.7));
  if (${cutGlsl('power')}) {
    // Candles are lit in one room after another. Here and there someone looks for theirs, and a
    // flashlight goes by behind the window.
    float own = float(room >> 16u & 255u) / 255.0, beat = float(room >> 24u);
    if (own >= ${candlesGlsl('power')}) return vec3(0.0);
    if ((room & 7u) == 0u) return fract((u_time + beat) / 4.0) < 0.4 ? vec3(${TORCH_LIGHT.color.map((part) => (part * FAINT.torch).toFixed(3)).join(', ')}) : vec3(0.0);
    return vec3(1.0, 0.5, 0.14) * ${FAINT.candle} * (0.7 + 0.13 * sin(u_time * 7.0 + beat) * sin(u_time * 3.1 + own));
  }
  bool past = (paintByte(of) & ${PastBit.past}) != 0;
  if (home.a > 0.0) return !past && home.b > 0.0 && livingRoom(place, home) ? televisionOf(home) : roomLamp(quarterOf(room), room);
  if (past || float(room >> 8u & 255u) / 256.0 >= lit.y) return roomLamp(quarterOf(room), room);
  // What a television shows is another blue every second or so.
  uint shown = cellHash(ivec2(room, int(u_time * 0.9 + float(room >> 16u & 255u) / 256.0)));
  return mix(vec3(0.24, 0.42, 1.0), vec3(0.7, 0.92, 1.0), float(shown & 3u) / 3.0);
}
`;

/** A shop's awning hangs over the street before it, in its trade's stripes. */
export const awningGlsl = /* glsl */ `
uniform vec3 u_awnings[8];     // each shop's paint, and the pale one between its stripes
// Whether there is one at this place of a wall: how it is drawn. The wall is inside of there, and faces out_.
bool awned(vec2 on, vec2 out_, ivec2 inside, bool lies, inout int glyph, inout vec3 color) {
  int flags = int(texelFetch(u_subAttr, inside, 0).g * 255.0 + 0.5);
  if ((flags & ${Flags.frontage}) == 0 || metersAcross() >= ${FITS.awnings}) return false;
  bool street = false;
  for (int i = 1; i <= ${AWNING.steps}; i++) street = street || int(u_look[classAt(on + out_ * float(i) * ${AWNING.step} * u_perMeter)].a) == ${Built.street};
  if (!street) return false;
  ivec2 at = (u_base + slot) & 4095;
  int trade = ((flags & ${Flags.frontageLow}) != 0 ? 2 : 0) + ((flags & ${Flags.frontageHigh}) != 0 ? 4 : 0);
  glyph = lies ? (out_.y > 0.0 ? 'V' : '^') : out_.x > 0.0 ? '>' : '<';
  color = u_awnings[trade + ((lies ? at.x >> 1 : at.y) & 1)] * air;
  return true;
}
`;
/** A wall whose own edge isn't there to draw it by (drawings/facades.ts), as where a tile isn't loaded. */
const plainWallGlsl = /* glsl */ `
void plainWall(vec2 foot, vec4 seen) {
  vec4 paint = paintOf(subOf(foot), seen);
  glyph = '#';
  ink = paint.rgb * paint.a * 0.4;
}
`;

/**
 * The ground under a roof on columns (raster/raised-records.ts), where that leans off it: slabs in its
 * shade, and after dark in the light of the lamps under a gas station's; under any other it is dark.
 * What is painted and stands on it is the main thread's (raised/), and so are the lamps of a court.
 */
const floorGlsl = /* glsl */ `
void floorUnder(vec2 mid, ivec2 sub, vec4 seen, uint die) {
  float turn = texelFetch(u_subAttr, sub, 0).b * 3.14159265, pitch = max(${FLOOR.slab}.0, 5.0 * metersAcross());
  vec2 ridge = vec2(cos(turn), sin(turn)), side = vec2(-ridge.y, ridge.x), slab = metersAt(mid) * mat2(ridge, side) / pitch;
  vec2 off = (slab - floor(slab + 0.5)) * pitch * u_perMeter;
  glyph = stroke(off.x, ridge);
  if (glyph < 0) glyph = stroke(off.y, side);
  bool joint = glyph >= 0;
  if (!joint) glyph = (die & 3u) == 0u ? ':' : '.';
  // As much light as gets in below it, or as the lamps of a gas station give.
  bool lamps = (paintByte(sub) & ${RoofMake.canopy}) == ${RoofMake.canopy} && !(u_cut && ${cutGlsl('texelFetch(u_light, sub / ivec2(SUBS), 0).b')});
  float lit = lamps ? u_night : 0.0;
  float light = max(${FLOOR.shade} * mix(0.6, 1.0, smoothstep(0.06, 0.5, lightOf(seen.rgb))) * (1.0 - 0.6 * u_night), ${FLOOR.lamps} * lit);
  ink = mix(air, vec3(1.0, 0.95, 0.82), lit) * vec3(0.8, 0.8, 0.76) * light * (joint ? 0.6 : 0.85 + 0.3 * float(die >> 4u & 15u) / 15.0);
}
`;

/** What is left of such a roof from close by, but for its edge: its beams, in its own color. */
const frameGlsl = /* glsl */ `
void beamOver(vec2 mid, ivec2 sub, vec4 seen) {
  vec2 ridge = ridgeAt(sub), off = beamsAt(mid, ridge);
  glyph = stroke(off.x, ridge);
  int other = stroke(off.y, vec2(-ridge.y, ridge.x));
  if (glyph >= 0 && other >= 0) glyph = '+';
  else glyph = max(glyph, other);
  if (glyph < 0) discard;
  vec4 paint = paintOf(sub, seen);
  ink = paint.rgb * paint.a * 0.7;
}
`;

export const roofFragment = (kits: Kits, kinds: number, tilted = false) =>
  letters(/* glsl */ `${drawingGlsl}
${builtGlsl}
${paintGlsl}
${openGlsl}${tiltOnly(tilted, tiltGlsl + leaningGlsl)}
${skyNoiseGlsl}
${gustGlsl}
${roomGlsl}
${homeGlowGlsl}
${homeRoomGlsl}
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform vec2 u_lit[${MAX_CLASSES}];    // of a class's windows by night, how many are lit, and of those by a television
uniform float u_washing;       // how many of the washing lines have their clothes out
uniform bool u_far;            // a house is a character or two (characters.ts)
uniform float u_lamps;         // u_night, and less of it from afar: how many of the lit windows show
uniform ivec3 u_things[${kinds}];  // each thing's columns, rows and first row in the sheet

// They start again somewhere in a view: from there on, too, a place keeps its number.
vec2 metersAt(vec2 at) { return mod(u_meterOrigin + (at + u_shift) / u_cell * u_meterStep, ${SKY.wrap}.0); }
// What is drawn here. A compiler writes a function out wherever it is called: put, only once.
int glyph = -1;
vec3 ink = vec3(0.0);
${roofWetGlsl}

const vec3 SHEETS[4] = vec3[4](${SHEETS.map((sheet) => `vec3(${sheet})`).join(', ')});
const float HALLS[4] = float[4](${[...RUNS.hall, RUNS.hall[0]].map((run) => `${run}.0`).join(', ')});
const vec2 SIDES[4] = vec2[4](vec2(0.0, -1.0), vec2(-1.0, 0.0), vec2(1.0, 0.0), vec2(0.0, 1.0));
const vec3 SPILL[${SPILL.length}] = vec3[${SPILL.length}](${SPILL.map(({ far, light, glyph }) => `vec3(${far}, ${light}, ${glyph})`).join(', ')});
float unpacked(float place) { place = place * 2.0 - 1.0; return place * abs(place); }
${lampQuarterGlsl}int quarterOf(uint room) { return lampQuarter(middle(), room); }
${lampGlsl}${overgrownGlsl}// Which face of its roof a record is on.
bvec2 faceOf(vec4 record) { return greaterThan(record.ga, vec2(0.5)); }

${tilted ? '' : standingGlsl(kits)}${tiltOnly(tilted, beamsGlsl + plainWallGlsl + floorGlsl + frameGlsl)}
void draw(vec2 mid, vec4 seen${tilted ? ', bool roof' : ''}) {
  ivec2 sub = subOf(mid);
  vec4 record = texelFetch(u_subClass, sub, 0);
  vec4 attr = texelFetch(u_subAttr, sub, 0);
  float high = highAt(sub), across = metersAcross();
  int built = int(u_look[int(record.r * 255.0 + 0.5)].a);
  if (sparked(seen) || (u_far && high == 0.0 && u_lamps == 0.0)) discard;
  ivec2 at = (u_base + slot) & 4095;
  uint die = cellHash(at);
  ${tiltOnly(
    tilted,
    `if (!roof && openAt(sub)) {
    floorUnder(mid, sub, seen, die);
    return;
  }
  if (beamed(sub) && withinRoof(mid, high)) {
    beamOver(mid, sub, seen);
    return;
  }`,
  )}

  // The map is seen a little from the south east: whatever stands higher shows its wall there, more
  // of it the higher it is. It is a wall in the sun or not, with lamps behind its windows at night.
  float along = length(u_box) / u_perMeter, rise = 0.0, off = 0.0;
  bool wall = true;
  ivec2 of = sub;
  // From afar a house is a block, and has only its lamps, on the ground beside it.
  int steps = !u_far ? 4 : high == 0.0 ? 2 : 1;
  ${tiltOnly(tilted, 'if (high > 0.0) steps = 1;')}
  for (int i = 1; i < steps && rise == 0.0; i++) {
    ivec2 to = subOf(mid - u_box * float(i));
    float more = highAt(to) - high;
    if (more < (high > 0.0 ? 1.6 : 0.6)) continue;
    wall = !u_far && float(i) <= max(${CLOSE} / across, more * 0.16 / along + 0.5);
    if (!wall && i > 1) break;
    rise = more;
    off = float(i);
    of = to;
  }
  // Where a house shows its own walls, they have its windows; one seen from right above has none, and
  // only its lamps, as from afar.
  ${tiltOnly(tilted, 'wall = false; if (riseAt(mid, raisedOf(rise)) != ivec2(0)) rise = 0.0;')}
  bool window = rise > 2.4 && (at.x & 1) == 0;
  // The ground before a window has its light, whichever side of the house it is on.
  vec2 by = mid - u_box * off;
  int spill = -1;
  if (rise == 0.0 && high == 0.0 && u_lamps > 0.0 && built >= ${Built.ground} && across < ${SPILLS})
    for (int i = 0; i < ${SPILL.length * 4} && spill < 0; i++) {
      vec2 to = mid + SIDES[i & 3] * max(vec2(SPILL[i >> 2].x * u_perMeter), i < 4 ? 0.8 * u_box : vec2(0.0));
      if (highAt(subOf(to)) < 2.4) continue;
      spill = i >> 2;
      of = subOf(by = to);
    }
  // Under a roof on columns there is no room, and no window.
  vec3 lamp = (window || spill >= 0) && u_lamps > 0.0 && !openAt(of) ? lampAt(of, metersAt(by)) : vec3(0.0);
  // From farther a low house has no room for its wall, but its lamps still show beside it.
  if (!wall && lamp.b == 0.0) rise = 0.0;
  if (rise == 0.0 && high == 0.0) {
    // Ground at a roof's edge is left bare, so each stands clear of what is round it.
    for (int i = 0; i < 4 && built == ${Built.ground} && across < ${CLOSE}; i++)
      if (${tilted ? `seenIn(slot + ivec2(i & 1, i >> 1) * 2 - 1).what % ${Shown.thing} != 0` : 'highAt(subOf(mid + u_box * 0.5 * cornerOf(i))) > 0.0'}) glyph = ' ';
    bool faint = spill >= 0 && u_cut && ${cutGlsl('texelFetch(u_light, of / ivec2(SUBS), 0).b')};
    if (faint) lamp *= spill == 0 ? ${FAINT.spill} : 0.0;
    if (spill >= 0 && lamp.b > 0.0 && lightOf(seen.rgb) < 0.5) {
      glyph = across > ${CLOSE} ? ':' : int(SPILL[spill].z);
      ink = lamp * SPILL[spill].y * mix(0.6, 1.0, u_night);
    }
    return;
  }
  vec4 paint = paintOf(of, seen);
  if (rise > 0.0) {
    float shade = 0.3 + 0.14 * max(u_sun.x + u_sun.y, 0.0);
    bool pane = window && across < 0.7;
    glyph = lamp.b > 0.0 || pane ? '"' : '#';
    ink = lamp.b > 0.0 ? lamp * mix(0.6, 1.0, u_night) : (pane ? mix(paint.rgb, vec3(0.6, 0.85, 1.0) * air, 0.6) * awakeAt(of, seen) : paint.rgb * paint.a) * shade;
    return;
  }
  if (!u_far && emptyHome(homeAt(idAt(sub))) && overgrown(mid, high, die)) {
    ink *= air * paint.a;
    return;
  }
  int make = paintByte(sub) & ${RoofMake.canopy};
  bool slab = slabAt(sub);
  float turn = attr.b * 3.14159265;
  vec2 ridge = vec2(cos(turn), sin(turn)), side = vec2(-ridge.y, ridge.x);
  mat2 walls = mat2(ridge, side);
  float half_ = record.b * ${ROOF_HALF};
  bool plain = 2.0 * half_ < ${PLAIN}.0 * across;
  bool past = (paintByte(sub) & ${PastBit.past}) != 0;
  if (make == ${RoofMake.canopy}) {
    // Flat and pale inside a painted edge; after dark the lamps under it make all of it shine.
    float lit = u_night * (u_cut && ${cutGlsl('texelFetch(u_light, sub / ivec2(SUBS), 0).b')} ? 0.0 : 1.0), shine = max(paint.a, 0.95 * lit);
    bool edge = false;
    vec2 rim = max(vec2(${CANOPY.edge} * u_perMeter), 1.7 * u_box);
    for (int i = 0; i < 4 && !edge; i++) {
      vec2 by = mid + SIDES[i] * rim;
      edge = !stands(by, high) || idAt(subOf(by)) != idAt(sub);
    }
    // The one character that has the nearest lamp in it.
    vec2 on = metersAt(mid) * walls, lamp = walls * (on - (floor(on / ${CANOPY.lights}.0) + 0.5) * ${CANOPY.lights}.0) * u_perMeter;
    bool lights = !edge && !u_far && abs(lamp.x) <= 0.5 * u_box.x && abs(lamp.y) <= 0.5 * u_box.y;
    glyph = edge || u_far ? '#' : lights ? 'o' : ((slot.x + u_base.x) & 1) == 0 ? '=' : ' ';
    ink = edge || u_far ? paintOf(sub, seen, lit).rgb * shine : (lights ? vec3(1.0, 0.98, 0.86) : vec3(0.72, 0.76, 0.8)) * mix(air, vec3(1.0), u_night) * shine * (lights ? 1.1 : mix(0.62, 0.92, lit));
    return;
  }
  ${tilted ? '' : `if (!u_far && !past && make != ${RoofMake.hall} && (slab || !plain) && standing(mid, sub, walls, slab, paint.a)) return;`}

  open_ = vec3(0.0);
  plainly = u_far || plain;
  if (slab) {
    // Painted white against the sun, it is brighter and has less moss than bare concrete.
    bool coated = paintAt(sub) == ${Paint.white};
    if (u_far) {
      glyph = '#';
      ink = paint.rgb * paint.a * (coated ? 0.86 : 0.62);
      return;
    }
    // Panels, no two as light, with moss and damp in patches over them; and from close up the joints
    // between them, and the shadow of the wall round it.
    bool wide = across > ${CLOSE};
    float pitch = wide ? 14.0 : across > 0.6 ? 9.0 : 5.0;
    vec2 meters = metersAt(mid), panel = meters * walls / pitch;
    ivec2 edge = subOf(mid + u_sun / max(max(abs(u_sun.x), abs(u_sun.y)), 0.001) * u_box * 1.5);
    if (across < 0.7 && idAt(edge) != idAt(sub) && highAt(edge) <= high) {
      glyph = '/';
      ink = paint.rgb * paint.a * 0.25;
      return;
    }
    vec2 off = (panel - floor(panel + 0.5)) * pitch * u_perMeter;
    glyph = wide ? -1 : stroke(off.x, ridge);
    if (glyph < 0 && !wide) glyph = stroke(off.y, side);
    uint tone = cellHash(ivec2(floor(panel)) ^ ivec2(idAt(sub) & 4095u));
    float light = paint.a * (coated ? 1.5 : 1.0) * (glyph >= 0 ? 0.62 : (wide ? 0.28 : 0.34) + (wide ? 0.34 : 0.2) * float(tone & 3u) / 3.0);
    float damp = skyNoise(meters, wide ? 800 : 1600, 41u);
    if (glyph < 0 && damp > (coated ? 0.76 : 0.6)) {
      glyph = wide || damp > (coated ? 0.84 : 0.72) || (die & 3u) == 0u ? '%' : ':';
      paint.rgb = mix(paint.rgb, air * ((tone & 64u) == 0u ? vec3(0.45, 0.72, 0.4) : vec3(0.72, 0.5, 0.36)), wide ? 0.4 : 0.65);
    }
    if (glyph < 0) glyph = (tone & 4u) == 0u ? (wide ? '+' : ':') : (tone & 8u) == 0u ? (wide ? '=' : '.') : wide ? '+' : '-';
    ink = paint.rgb * light;
    return;
  }

  // A small house is its two slopes, whatever its ends do.
  float ac = unpacked(record.g), hip = unpacked(record.a);
  int code = int(attr.a * 255.0 + 0.5);
  float front = (code & ${RoofBit.front}) != 0 ? 1.0 : -1.0, upright = float(code & ${RoofBit.scale}) / ${RoofBit.scale}.0;
  vec2 down = hip > 0.0 && !plain ? ridge * front : side * sign(ac);
  // Under a gray sky the light comes from all over, and the two sides are nearly alike.
  float direct = length(u_sun), lit = dot(down, u_sun) / max(direct, 0.001);
  if (abs(lit) < 0.2) lit = 0.2 * (hip > 0.0 && !plain ? front : sign(ac));
  bool sunny = lit > 0.0;
  if (sunny) paint.rgb = clamp(mix(vec3(dot(paint.rgb, vec3(0.33))), paint.rgb, 1.0 + 0.35 * direct), 0.0, 1.0);
  float light = paint.a * mix(0.7, sunny ? 0.8 + 0.2 * lit : 0.44 + 0.1 * lit + 0.2 * u_high, direct);
  vec2 lies = metersAt(mid) * walls;
  bool patched = make == ${RoofMake.patched} && !u_far;
  uint piece = 0u;
  if (patched) {
    // No two sheets of it are from the same roof.
    piece = cellHash(ivec2(floor(lies / vec2(${SHEET.wide}, ${SHEET.long}))) ^ ivec2(idAt(sub) & 4095u, 77));
    if ((piece & 7u) > 2u) {
      paint.rgb = mix(paint.rgb, SHEETS[piece >> 3u & 3u] * air, 0.8);
      light *= 0.7 + 0.45 * float(piece >> 6u & 255u) / 255.0;
    }
  }
  ink = paint.rgb * light;
  falls = down;
  open_ = vec3(clamp(abs(ac) + max(hip, 0.0), 0.0, 1.0), sunny ? 0.0 : 1.0, 0.0);
  if (plain || u_far) {
    glyph = u_far || across > ${CLOSE} ? (sunny || u_far ? '#' : '=') : (sunny ? '=' : '-');
    if (patched && (piece >> 14u & 3u) == 0u) glyph = sunny ? '#' : '~';
    return;
  }
  // The ridge, and the hips down from its ends, from how far off the record says they are.
  vec2 aside = mid - ((vec2(sub) + 0.5) / SUBS * u_cell - u_shift);
  bool rooms = make == ${RoofMake.hall} && (paintByte(sub) & ${RoofMake.rooms}) != 0, hall = make == ${RoofMake.hall} && !rooms;
  // Which hall it is, by what every tile and visitor knows of it.
  uint kind = cellHash(ivec2(int(half_ * 4.0 + 0.5), paintAt(sub) + 900));
  uint clear_ = (kind & 3u) == 0u ? 2u : kind >> 3u & 3u;
  // From farther away it is as wide as it takes to see it.
  float lid = max(${VENT.half} * u_perMeter, dot(abs(side), u_box));
  if (hall && (kind & 3u) != 0u && hip + abs(ac) < 0.0 && half_ * u_perMeter > max(${VENT.least}.0 * u_perMeter, 4.0 * lid) && abs(ac) * half_ * u_perMeter < lid + length(u_box)
    && ((kind & 4u) == 0u || mod(lies.x, ${VENT.piece}.0) > ${VENT.gap}.0)
    && idAt(subOf(mid + ridge * ${VENT.clear}.0 * u_perMeter)) == idAt(sub) && idAt(subOf(mid - ridge * ${VENT.clear}.0 * u_perMeter)) == idAt(sub)) {
    // It stands above the ridge: a pale lid between two edges, and its shadow on the side away from the sun.
    float past = ac * half_ * u_perMeter + dot(aside, side), edge = lid;
    glyph = stroke(past - edge, side);
    if (glyph < 0) glyph = stroke(past + edge, side);
    if (glyph >= 0) {
      ink = mix(paint.rgb, air, 0.6) * paint.a * (sunny ? 1.0 : 0.6);
      open_ = vec3(-1.0);
      return;
    }
    if (abs(past) < edge) {
      glyph = '=';
      ink = mix(paint.rgb, air, 0.35) * paint.a * 0.7;
      return;
    }
    if (!sunny) {
      glyph = ' ';
      ink = vec3(0.0);
      return;
    }
  }
  if (hip + abs(ac) < 0.0) {
    glyph = stroke(ac * half_ * u_perMeter + dot(aside, side), side);
    if (glyph == '-') glyph = '=';
  }
  if (glyph < 0 && upright > 0.0) {
    vec2 n = ridge * front * upright - side * sign(ac);
    float size = length(n);
    glyph = stroke(hip * half_ * u_perMeter / size + dot(aside, n / size), n / size);
  }
  if (glyph >= 0) {
    ink = mix(paint.rgb, air, 0.6) * paint.a;
    open_ = vec3(-1.0);
    return;
  }
  if (rooms || (hall && clear_ != 0u)) {
    float run = rooms ? ${RUNS.room}.0 : HALLS[kind >> 5u & 3u], way = lies.x / run, along = (fract(way) - 0.5) * run * u_perMeter;
    // Short ones lie by turns nearer to the ridge and to the eaves.
    float from = clear_ == 1u ? ((int(floor(way)) & 1) == 0 ? 0.22 : 0.52) : 0.16, to = clear_ == 1u ? from + 0.3 : 1.0;
    if (rooms) glyph = stroke(along, ridge);
    else if (abs(along) < 0.6 * dot(abs(ridge), u_box) && abs(ac) > from && abs(ac) < to) glyph = ':';
    if (glyph >= 0) {
      ink = rooms ? mix(paint.rgb, air, 0.3) * light * 0.85 : mix(vec3(0.75, 0.95, 1.0) * air, paint.rgb, 0.25) * (light + 0.12);
      return;
    }
  }
  // Sheets lie in rows down the slope, every other row a little darker, and here and there one has
  // rusted or is new.
  float rows = (abs(ac) + max(hip, 0.0)) * half_ / max(2.2, 2.0 * u_box.y / u_perMeter), row = floor(rows);
  if (mod(row, 2.0) > 0.5) light *= 0.7;
  float column = floor(dot(metersAt(mid), vec2(-down.y, down.x)) / 1.7);
  uint sheet = cellHash(ivec2(column, int(row) + 64 * int(idAt(sub) & 63u) + (sunny ? 0 : 2048))) & 63u;
  if (across < 0.75 && sheet < 3u) paint.rgb = sheet < 2u ? mix(paint.rgb, vec3(0.85, 0.36, 0.14) * air, 0.7) : mix(paint.rgb, air, 0.5);
  // Rust, and where one row laps over the next, keep the water longest.
  open_.z = sheet < 2u || rows - row > 0.55 ? 1.0 : 0.0;
  if (patched) {
    // Laid as they fit: some along the slope, some across it, and a stone here and there to hold them.
    if ((piece >> 14u & 3u) == 0u) down = down.yx * vec2(-1.0, 1.0);
    if ((die & 63u) == 9u && across < 0.75) {
      glyph = 'o';
      ink = vec3(0.6, 0.58, 0.54) * air * light;
      return;
    }
  }
  // They run down it, close together in the sun.
  vec2 run = down / u_box;
  float lean = abs(run.y) / max(abs(run.x), 0.001);
  if (lean < 0.62) glyph = sunny ? '=' : '-';
  else if (!sunny && ((lean < 2.4 ? at.x + at.y : at.x) & 1) == 1) glyph = ' ';
  else glyph = lean > 2.4 ? '|' : run.x * run.y > 0.0 ? '\\' : '/';
  // Black keeps a gap between two sheets clear in the flashlight too.
  ink = glyph == ' ' ? vec3(0.0) : paint.rgb * light;
}
void main() {
  vec2 mid = middle();
  slot = ivec2(gl_FragCoord.xy);
  vec4 seen = sceneAt(mid, 2.5);
  ${tiltOnly(
    tilted,
    `if (sparked(seen)) discard;
  Seen shown = seenIn(slot);
  // Crops, which are there already (fields/stand/).
  if (shown.what == ${Shown.thing}) discard;
  vec2 foot = mid - vec2(shown.by) * u_box;
  slot -= shown.by;
  seen = sceneAt(foot, 2.5);`,
  )}
  air = moonlit(u_air, lightOf(seen.rgb));
  ${tilted ? `if (shown.what == ${Shown.wall}) plainWall(foot, seen); else draw(foot, seen, shown.what == ${Shown.roof});` : 'draw(mid, seen);'}
  if (glyph < 0) discard;
  if (open_.x >= 0.0) ${tilted ? 'wetRoof(foot, metersAt(foot), seen)' : 'wetRoof(mid, metersAt(mid), seen)'};
  put(glyph, ink, seen);
}
`);

export const wallVertex = (marks: number, tilted = false) => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_who;   // as shares (../packed.ts): a wall's ends, tile units, the building on its right; or a point
layout(location = 1) in vec4 a_more;  // a wall's height, m; or a point's class, height and shape
uniform sampler2D u_subClass;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform bool u_points;
uniform int u_marks[${MAX_CLASSES}];  // the mark at the middle of each class, from 1; -1: a dome
uniform ivec3 u_sizes[${marks * 2}];  // each mark in the sheet, large and small
uniform vec4 u_place;                 // tile units to canvas px: scale, offset
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_perMeter;
flat out vec4 v_wall;                 // both ends, canvas px
flat out float v_high;
flat out int v_mark;
flat out ivec3 v_stamp;
${packedGlsl}
${builtGlsl}
${flagGlsl}
${tiltOnly(tilted, tiltGlsl)}
flat out ivec2 v_rise;                // by how many characters a mark is out of its place
bool fits(vec2 middle, vec2 reach, float high) {
  for (int i = 0; i < 4; i++) if (!stands(middle + reach * cornerOf(i), high)) return false;
  return true;
}
void main() {
  // A point has bytes there, and only the first two of its place.
  vec4 who = shorts(a_who), more = u_points ? bytes(a_more) : shorts(a_more);
  vec2 a = who.xy * u_place.xy + u_place.zw, b = who.zw * u_place.xy + u_place.zw, at;
  v_mark = 0;
  v_rise = ivec2(0);
  v_stamp = ivec3(0);
  if (u_points) {
    int cls = int(more.x + 0.5);
    v_mark = u_marks[cls];
    v_high = more.y;
    at = a;
    gl_PointSize = 13.0;
    if (v_mark < 0) {
      gl_PointSize = ceil(30.0 * u_perMeter / u_box.x);
      if (v_high < 2.4 || int(more.w + 0.5) == ${RoofShape.flat}) v_mark = 0;
    } else if (v_mark == 1 && v_high < 0.6) v_mark = 0;
    else if (v_mark > 0) {
      // Clear of the building's name, or else in its middle; the small one where the large won't fit.
      bool placed = false;
      for (int size = 0; size < 2 && !placed; size++) {
        v_stamp = u_sizes[(v_mark - 1) * 2 + size];
        vec2 reach = (vec2(v_stamp.xy) * 0.5 + vec2(0.5, 0.0)) * u_box;
        for (int i = 0; i < 4 && !placed; i++) {
          vec2 to = a + vec2(0.0, (reach.y + 1.5 * u_box.y) * float(i == 0 ? -1 : i == 1 ? 1 : i == 2 ? 2 : 0));
          if (fits(to, reach, v_high)) {
            placed = true;
            at = to;
          }
        }
      }
      if (!placed) v_mark = 0;
      if (v_mark == 2) v_stamp.z += flagLook(airAt(at), gl_VertexID) * v_stamp.y;
    }
    a = b = at;
    v_rise = ${tilted ? 'liftAt(at, raisedOf(v_high))' : 'ivec2(0)'};
    at += vec2(v_rise) * u_box;
    // A point off the screen isn't drawn, though some of what is round it may be on it.
    at = (at + u_offset) / u_box;
    vec2 shown = clamp(at, vec2(0.0), u_slots);
    if (length(shown - at) < 0.5 * gl_PointSize) at = shown;
    if (v_mark == 0) at = vec2(-99.0) * u_slots;
  } else {
    v_high = more.x;
    vec2 span = b - a;
    float long_ = length(span);
    vec2 along = span / max(long_, 0.01);
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    // From farther only a large building has an outline; a house is what its roof is.
    if (u_box.x / u_perMeter > ${CLOSE} && long_ < 7.0 * u_box.x) corner = vec2(0.0);
    vec2 from = a, to = b;
    ${tiltOnly(tilted, 'from += vec2(liftAt(a, raisedOf(v_high))) * u_box; to += vec2(liftAt(b, raisedOf(v_high))) * u_box; corner *= 1.7;')}
    at = 0.5 * (from + to) + corner.x * along * (0.5 * length(to - from) + u_box.y) + corner.y * vec2(-along.y, along.x) * u_box.y;
    at = (at + u_offset) / u_box;
  }
  v_wall = vec4(a, b);
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const wallFragment = (tilted = false) =>
  letters(/* glsl */ `${drawingGlsl}
${builtGlsl}
${paintGlsl}
${tiltOnly(tilted, tiltGlsl + leaningGlsl)}
flat in ivec2 v_rise;
flat in vec4 v_wall;
flat in float v_high;
flat in int v_mark;
flat in ivec3 v_stamp;
${homeGlowGlsl}${lampQuarterGlsl}${roomLampGlsl}${awningGlsl}
void main() {
  vec2 mid = middle();
  slot = ivec2(gl_FragCoord.xy);
  vec4 seen = sceneAt(mid, 2.5);
  if (sparked(seen)) discard;
  ${tiltOnly(
    tilted,
    `// Not where something higher leans over it.
  if (seenIn(slot).raised > raisedOf(v_high) + 0.6) discard;
  ivec2 by = v_mark > 0 ? v_rise : riseAt(mid, raisedOf(v_high));
  slot -= by;
  mid -= vec2(by) * u_box;
  seen = sceneAt(mid, 2.5);`,
  )}
  air = moonlit(u_air, lightOf(seen.rgb));
  if (v_mark > 0) {
    ivec2 from = slot - ivec2(floor((v_wall.xy + u_offset) / u_box));
    vec4 one = stampAt(v_stamp, from);
    if (one.a == 0.0) discard;
    put(int(one.a * 255.0 + 0.5) & 127, one.rgb * air * mix(0.6, 1.0, smoothstep(0.06, 0.5, peakOf(seen.rgb))), seen);
    return;
  }
  if (v_mark < 0) {
    // A dome or a spire: rings round its top, the sun on one side of it.
    if (!stands(mid, v_high)) discard;
    vec4 paint = paintOf(subOf(mid), seen);
    vec2 out_ = mid - v_wall.xy;
    float far = max(length(out_), 0.01), apart = max(1.7 * u_perMeter, 2.0 * u_box.y);
    float lit = dot(out_ / far, u_sun);
    int glyph = stroke(far - max(floor(far / apart + 0.5), 1.0) * apart, out_ / far);
    if (all(lessThanEqual(abs(out_), 0.5 * u_box))) put('+', vec3(1.0, 0.95, 0.7) * air * paint.a, seen);
    else if (glyph >= 0) put(glyph, paint.rgb * paint.a * (0.78 + 0.22 * lit), seen);
    else put(':', paint.rgb * paint.a * (0.42 + 0.26 * lit), seen);
    return;
  }
  vec2 along = normalize(v_wall.zw - v_wall.xy), inward = vec2(-along.y, along.x), from = mid - v_wall.xy;
  bool lies = abs(inward.x) * u_box.x < abs(inward.y) * u_box.y;
  float t = dot(from, along), over = 0.5 * (lies ? u_box.x * abs(along.x) : u_box.y * abs(along.y));
  float off = dot(from, inward);
  int glyph = stroke(off, inward);
  if (glyph < 0 || t < -over || t > length(v_wall.zw - v_wall.xy) + over) discard;
  // Not under a crown or a taller roof,
  vec2 on = v_wall.xy + along * clamp(t, 0.0, length(v_wall.zw - v_wall.xy));
  ivec2 inside = subOf(on + inward * u_box.x * 0.45);
  // and between a landmark's parts only where one stands higher.
  bool part = int(u_look[classOf(inside)].a) == ${Built.part};
  if (abs(highAt(inside) - v_high) > 0.6 || highAt(subOf(on - inward * u_box.x * 0.6)) > v_high + (part ? -0.6 : 0.6)) discard;
  vec4 paint = paintOf(inside, seen);
  bool sunny = dot(inward, u_sun) < 0.0;
  // A slab has a wall round it; a landmark's parts, often one on another, a line each.
  if (slabAt(inside) && !part) glyph = '#';
  vec3 color = mix(paint.rgb, air, sunny ? 0.4 : 0.15) * paint.a * (sunny ? 1.0 : 0.8);
  // Under the eaves shows that somebody is home.
  vec4 home = homeAt(idAt(inside));
  // Where nobody lives, what grows over it hides half of its edge.
  if (emptyHome(home) && (cellHash((u_base + slot) & 4095) & 1u) != 0u) discard;
  float power = u_cut ? texelFetch(u_light, inside / ivec2(SUBS), 0).b : 0.0;
  uint room = cellHash(ivec2(diceOf(home), 43));
  if (home.r > 0.0 && u_night > 0.0 && !${cutGlsl('power')}) color = mix(color, home.b > 0.0 ? televisionOf(home) : roomLamp(lampQuarter(mid, room), room), u_night * (0.7 + 0.4 * home.r));
  // Where its wall shows, it hangs from that (\`facade\`).
  if (${tilted ? 'by == ivec2(0) && ' : ''}awned(on, -inward, inside, lies, glyph, color)) color *= paint.a;
  put(glyph, color, seen);
}
`);
