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
import { classId, Flags, MAX_CLASSES, PAINT_MASK, PastBit, ROOF_PAINT_COUNT } from '../../classes';
import { ROOF_HALF, RoofBit } from '../../glyphs/roofs';
import { SUB } from '../../glyphs/select';
import { gustGlsl } from '../../life/gusts';
import { TORCH_LIGHT } from '../../life/lights';
import { ROOM, roomGlsl } from '../../life/rooms';
import { SKY, skyNoiseGlsl } from '../../life/sky';
import { CellState } from '../../picking';
import { candlesGlsl, cutGlsl } from '../../power/mark';
import { AWNING } from '../../raster/tile-marks';
import { asVec3, drawingGlsl, letter, letters } from '../drawings';
import { cellHashGlsl } from '../hash';
import { Shown, leaningGlsl, tiltGlsl, SHOWN } from '../tilt';
import { flagGlsl } from './flags';

/**
 * How the shaders know a class: what stands (a roof, a slab, a part of a landmark), the ground it
 * stands on, or a street that a shop's awning hangs over.
 */
export const Built = { none: 0, roof: 1, slab: 2, part: 3, ground: 4, street: 5 } as const;

/** Up to how many m a character covers every building has its outline. */
const CLOSE = 1.25;
/** A roof fewer characters across than this is only its two slopes. */
const PLAIN = 11;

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

const paintGlsl = /* glsl */ `
uniform sampler2D u_subId;
uniform sampler2D u_glyphs;
uniform sampler2D u_stamps;    // drawings/furniture.ts stampSheet
uniform vec3 u_roofs[${ROOF_PAINT_COUNT}];
uniform vec2 u_sun;            // the way to it over the ground, east and south
uniform vec3 u_air;            // the color the hour gives everything
vec3 air;                      // and what the moon makes of it, where no lamp outshines it
ivec2 slot;                    // which character it is of the roof: where it would be if nothing leaned
uniform float u_night;
uniform int u_slabs;           // which paints are bare concrete, a bit each
uniform float u_awake[${MAX_CLASSES}]; // how bright a class's roofs are, by who is up (drawings/roofs.ts)
${cellHashGlsl}
float metersAcross() { return u_box.x / u_perMeter; }
// How much of a roof's light is left by who is up under it. What falls on it from outside, a street's
// lamp or a landmark's floodlights, stays.
float awakeAt(ivec2 sub, vec4 seen) {
  return mix(u_awake[classOf(sub)], 1.0, smoothstep(0.25, 0.5, lightOf(seen.rgb)));
}
// The character a line draws in this box, or -1: off is how far (px) the box's middle is past the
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
float peakOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
uint idAt(ivec2 sub) {
  uvec3 id = uvec3(texelFetch(u_subId, sub, 0).rgb * 255.0 + 0.5);
  return id.r | id.g << 8u | id.b << 16u;
}
// Which paint a roof has, from 1; 0 where its class says its color.
int paintByte(ivec2 sub) { return int(texelFetch(u_subId, sub, 0).a * 255.0 + 0.5); }
int paintAt(ivec2 sub) { return paintByte(sub) & ${PAINT_MASK}; }
// Whether a roof is a bare slab, by its class, its record or its paint.
bool slabAt(ivec2 sub) {
  int built = int(u_look[classOf(sub)].a);
  return built != ${Built.roof} || (u_slabs >> paintAt(sub) & 1) == 1 || texelFetch(u_subAttr, sub, 0).a == 0.0;
}
// A roof's own color, as full as a character needs it, and how much light falls on it.
vec4 paintOf(ivec2 sub, vec4 seen) {
  // Pointed at, or picked.
  int state = int(texelFetch(u_glyphs, sub / ivec2(SUBS), 0).b * 255.0 + 0.5) & 3;
  if (state > ${CellState.hover}) return vec4(u_accent, 1.0);
  int paint = paintAt(sub);
  vec4 look = u_look[classOf(sub)];
  vec3 color = paint > 0 && int(look.a) == ${Built.roof} ? u_roofs[min(paint, ${ROOF_PAINT_COUNT}) - 1] : look.rgb;
  color /= peakOf(color);
  if ((u_slabs >> paint & 1) == 1) {
    // No two slabs are the same grey: limewash, moss, old paint.
    float hue = float(cellHash(ivec2(idAt(sub), 7)) & 255u) / 40.6;
    color = 0.8 + 0.2 * cos(hue + vec3(0.0, 2.1, 4.2));
  } else color = clamp(mix(vec3(dot(color, vec3(0.33))), color, 2.0), 0.0, 1.0);
  color *= air;
  float light = peakOf(seen.rgb);
  color = mix(color, seen.rgb / max(light, 0.02), 0.1 + 0.2 * u_night);
  // The higher it stands, the more of the light it has.
  float high = 0.94 + 0.18 * smoothstep(5.0, 16.0, texelFetch(u_subAttr, sub, 0).r * 255.0);
  high *= awakeAt(sub, seen);
  // A guess about the past is dimmed at every other character (classes.ts PastBit).
  if ((paintByte(sub) & ${PastBit.guess}) != 0 && ((u_base.x + slot.x + u_base.y + slot.y) & 1) == 1) high *= 0.6;
  return vec4(color, state == ${CellState.hover} ? 1.25 : high * mix(0.6, 1.0, smoothstep(0.06, 0.5, light)));
}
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

/** Whatever only a map that leans has (tilt.ts); the other's program stays without it. */
const tiltOnly = (tilted: boolean, glsl: string) => (tilted ? glsl : '');

/** A shop's awning hangs over the street before it, in its trade's stripes. */
const awningGlsl = /* glsl */ `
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
/** How high up they hang, m. */
const AWNED = 2.8;

/** What a character of a wall is made of: which color it has, and whether a lamp shines in it. */
const Made = { wall: 0, trim: 1, glass: 2, door: 3, shade: 4, inside: 5 } as const;
/**
 * What the walls below are made of: the character in the drawing, the one on the map, and its color.
 * A line runs as it does on the wall, whichever way that leans: `|` up it, and `-` and `=` along it.
 */
const BRICKS = {
  '#': ['#', Made.wall],
  '%': ['%', Made.wall],
  $: ['#', Made.trim],
  '|': ['|', Made.trim],
  '-': ['-', Made.trim],
  '+': ['+', Made.trim],
  '=': ['=', Made.shade],
  ':': [':', Made.shade],
  '"': ['"', Made.glass],
  '!': ['|', Made.glass],
  '^': ['^', Made.glass],
  '@': ['@', Made.glass],
  '[': ['[', Made.door],
  ']': [']', Made.door],
  _: ['=', Made.door],
  '.': [':', Made.inside],
} as const;
const codes = Object.keys(BRICKS);
const code = (brick: keyof typeof BRICKS) => codes.indexOf(brick);
/**
 * A bay of a storey, by what kind of building it is of or by what is on the ground floor: how long it
 * is, m, and how much of that is wall; and how it looks. From the top: over the windows, their heads,
 * the windows, and below them. From the left: the pier, an opening's left side, its middle and its
 * right, and the wall up to the next pier. A storey that is one character high has only its windows.
 * One that stands in for another (`balcony`, `blank`, `door`, `shut`) has the other's lengths.
 */
export const BAYS = {
  house: [3.4, 2.2, '#####', '#"""#', '#"""#', '#####'],
  block: [3.4, 1.1, '|####', '|"""#', '|"""#', '+----'],
  balcony: [3.4, 1.1, '|####', '|"""%', '|"""%', '|===='],
  school: [4.6, 0.9, '|####', '|""""', '|""""', '+===='],
  hospital: [6, 0.8, '#####', '#""""', '#""""', '$----'],
  church: [3.8, 3.3, '$####', '$^^^#', '$!!!#', '$####'],
  sheet: [1, 0.5, '|####', '|""""', '|####', '|####'],
  blank: [3.4, 2.2, '#####', '#####', '#####', '#####'],
  door: [3.4, 2.2, '#####', '#[_]#', '#[_]#', '#[_]#'],
  open: [3.6, 0.7, '|####', '|====', '|....', '|....'],
  shut: [3.6, 0.7, '|####', '|====', '|====', '|===='],
} as const satisfies Record<string, readonly [number, number, string, string, string, string]>;
const bay = (name: keyof typeof BAYS) => Object.keys(BAYS).indexOf(name);
/** Four bits a character, and five characters to a word. */
const drawnBays = Object.values(BAYS).flatMap(([, , ...rows]) =>
  rows.map((row) => `${[...row].reduce((bits, of, i) => bits + codes.indexOf(of) * 16 ** i, 0)}u`),
);
/** What walls are painted: cream, pink, mint, blue, yellow, white; bare concrete, and wood. */
const PLASTER = [0xffdb8f, 0xffa88f, 0x8febb3, 0x8ac2ff, 0xffcc5c, 0xf2f0e6, 0xb3b8bd, 0xcc854d];
const array = (type: string, of: readonly string[]) => `${type}[${of.length}](${of.join(', ')})`;
const isClass = (...names: Parameters<typeof classId>[0][]) =>
  names.map((name) => `cls == ${classId(name)}`).join(' || ');

/**
 * A wall that leans into view, in the characters between the edge of its roof and its foot. Its
 * storeys and bays are of whole characters, so they are even: storeys are counted from its foot, and
 * bays by the characters of the ground it stands on, which stay where they are through a pan. What a
 * hash decides goes by those too, and by what the building is. `foot` is where the wall stands.
 */
const facadeGlsl = /* glsl */ `
const ivec2 BRICKS[${codes.length}] = ${array(
  'ivec2',
  Object.values(BRICKS).map(([glyph, made]) => `ivec2(${letter(glyph)}, ${made})`),
)};
const uint BAYS[${drawnBays.length}] = ${array('uint', drawnBays)};
const vec2 LONG[${Object.keys(BAYS).length}] = ${array(
  'vec2',
  Object.values(BAYS).map(([long, wall]) => `vec2(${long}, ${wall})`),
)};
const vec3 PLASTER[${PLASTER.length}] = ${array(
  'vec3',
  PLASTER.map((color) => asVec3([16, 8, 0].map((shift) => ((color >> shift) & 255) / 255))),
)};
// The character of a line that runs this way.
int lineOf(vec2 way) {
  way /= u_box;
  float lean = abs(way.y) / max(abs(way.x), 0.001);
  return lean < 0.62 ? '-' : lean > 2.4 ? '|' : way.x * way.y > 0.0 ? '\\' : '/';
}
// What the walls of a class are like: low and pitched a house, high or a slab of concrete a block.
int wallsOf(int cls, float high, bool block) {
  if (${isClass('building_religious', 'building_part', 'building_woodwork')}) return ${bay('church')};
  if (${isClass('building_market', 'building_station')}) return ${bay('sheet')};
  if (${isClass('building_hospital')}) return ${bay('hospital')};
  if (high > (block ? 6.5 : 11.5)) return ${bay('block')};
  return ${isClass('building_school', 'building_daytime')} ? ${bay('school')} : ${bay('house')};
}
void facade(vec2 foot, Seen shown, vec4 seen) {
  ivec2 of = subOf(foot), at = (u_base + slot) & 4095;
  vec4 record = texelFetch(u_subClass, of, 0), attr = texelFetch(u_subAttr, of, 0);
  float turn = float(shown.turn) * ${(2 * Math.PI) / SHOWN.turns}, high = attr.r * 255.0;
  vec2 n = vec2(cos(turn), sin(turn)), run = vec2(-n.y, n.x), reach = abs(n) * u_box;
  // Up the wall is away from the middle of the screen. Its height is counted that way, by lines or by
  // columns, and its length the other way; or, where it is seen almost from its end, as it faces.
  vec2 up = foot - u_tilt.xy, far = abs(up / u_box);
  bool steep = far.y > far.x, lies = steep ? reach.y > 0.35 * reach.x : reach.x < 0.35 * reach.y;
  vec2 axis = steep != lies ? n : lies ? vec2(0.0, 1.0) : vec2(1.0, 0.0);
  // The way to the next character along it, px, and how far that is, m.
  vec2 next = run * (lies ? u_box.x / run.x : u_box.y / run.y);
  float across = length(next) / u_perMeter;
  // How much of its height a character shows, m; which one this is from the foot, and of how many.
  float each = lies ? u_box.y * abs(axis.y) : u_box.x * abs(axis.x), out_ = abs(dot(up, axis)) / each;
  float tall = 1.0 / max(out_ * u_tilt.z, 0.0001), lean = leanOf(high);
  int count = max(int(out_ * lean / (1.0 - lean) + 0.5), 1);
  int row = min(int(abs(dot(vec2(shown.by) * u_box, axis)) / each + 0.5), count - 1);
  vec4 paint = paintOf(of, seen);
  if (row == min(int(${AWNED} / tall), count - 1) && awned(foot, n, of, lies, glyph, ink)) {
    ink *= paint.a;
    return;
  }

  bool shop = (int(attr.g * 255.0 + 0.5) & ${Flags.frontage}) != 0, slab = slabAt(of);
  int kind = wallsOf(int(record.r * 255.0 + 0.5), high, slab || shop);
  bool church = kind == ${bay('church')}, hall = kind == ${bay('sheet')}, house = kind == ${bay('house')};
  // How many characters a storey has, and which of them this is. A church is one storey, and a hall
  // has stalls with a wall of sheet over them. Without room for two each, there are fewer storeys.
  int storey = church ? count : hall ? clamp(int(4.0 / tall + 0.5), 1, count) : count / clamp(int(high / 3.2 + 0.3), 1, count);
  if (!house && !hall && count > 1) storey = max(storey, 2);
  int level = min(row / storey, hall ? 1 : count / storey - 1), step_ = row - level * storey;
  if (hall && level == 1) storey = count - storey;

  // A building's dice, and those of a bay of it. As with rooms (lampAt), idAt won't do.
  uint own = cellHash(ivec2(paintAt(of) * 256 + int(high + 0.5), int(fract(attr.b * 2.0) * 16.0 + 0.5) & 15));
  shop = level == 0 && (shop || hall);
  int art = shop ? ${bay('open')} : kind, column = lies ? at.x : at.y;
  int bays = max(int(LONG[art].x / across + 0.5), art == ${bay('block')} ? 3 : 2);
  int open = clamp(bays - int(LONG[art].y / across + 0.5), 1, bays - 1), i = column % bays;
  uint die = cellHash(ivec2(column / bays, int(own & 4095u) + 4096 * level));
  bool night = u_lamps > 0.0;
  // One window is of one room: that behind its middle.
  vec3 lamp = night && i > 0 && i <= open ? lampAt(of, metersAt(foot + next * (0.5 * float(1 + open) - float(i))) + 40.0 * float(level)) : vec3(0.0);
  // By day a few shops are shut, and by night as many as the markets' hours say (drawings/roofs.ts).
  if (shop) art = float(die & 255u) / 256.0 < mix(0.88, 1.8 * u_lit[${classId('building_market')}].x, u_night) ? art : ${bay('shut')};
  else if (house) art = count == 1 && lamp.b == 0.0 ? ${bay('blank')} : level == 0 && lies && open > 1 && (die & 3u) == 0u ? ${bay('door')} : (die & 60u) == 0u ? ${bay('blank')} : art;
  else if (kind == ${bay('block')} && (level & 1) == 1) art = ${bay('balcony')};

  float share = (float(step_) + 0.5) / float(storey);
  bool window = storey == 1 || (share > 0.33 && share < 0.76), head = window && storey > 2 && share + 1.0 / float(storey) >= 0.76;
  int line = head ? 1 : window ? 2 : step_ == 0 ? 3 : 0, part = i == 0 ? 0 : i > open ? 4 : i == open ? 3 : i == 1 ? 1 : 2;
  int brick = int(BAYS[art * 4 + line] >> (part * 4) & 15u);
  vec2 side = vec2(-sin(attr.b * 3.14159265), cos(attr.b * 3.14159265));
  if (church && attr.a > 0.0 && int(u_look[classOf(of)].a) != ${Built.part} && abs(dot(run, side)) > 0.7) {
    // Its front, under the end of the ridge: a door in the middle, and a round window over it. Its
    // towers, parts of a landmark, have none.
    vec2 off = foot - ((vec2(of) + 0.5) / SUBS * u_cell - u_shift);
    float aside = (unpacked(record.g) * record.b * ${ROOF_HALF} + dot(off, side) / u_perMeter) / across, door = max(1.0, 1.4 / across);
    brick = part == 0 ? ${code('$')} : ${code('#')};
    if (abs(aside) < door && float(row) * tall < 3.0) brick = abs(aside) + 1.0 < door ? ${code('_')} : aside > 0.0 ? ${code('[')} : ${code(']')};
    else if (abs(aside) < 1.0 && count > 2 && row == count * 2 / 3) brick = ${code('@')};
  }
  // Beside some windows is an air conditioner, and some houses are of woven bamboo.
  if (brick == ${code('%')} && (i < bays - 1 || (die & 64u) == 0u)) brick = ${code('#')};
  if (house && count > 1 && (own & 7u) == 7u && brick == ${code('#')}) brick = ${code('%')};
  // The corner where the wall ends. As far in as in turnOf, or a slanted wall would be all corners.
  vec2 inside = foot - n * 1.1 * (reach.x + reach.y);
  if (count > 1 && min(highAt(subOf(inside + next * 0.9)), highAt(subOf(inside - next * 0.9))) < high - 0.6) brick = kind == ${bay('block')} && !lies ? ${code('|')} : ${code('$')};

  glyph = BRICKS[brick].x;
  int made = BRICKS[brick].y;
  // Where the way up it looks like the way along it, piers are of \`#\`, or else slabs are drawn aslant.
  bool alike = kind != ${bay('hospital')} && lineOf(up) == lineOf(run);
  if (made == ${Made.glass} && !lies && glyph != '@') glyph = '"';
  else if (made == ${Made.door} && !lies) glyph = '=';
  else if (glyph == '|' || (glyph == '^' && n.y < 0.0)) glyph = alike && lies ? '#' : lineOf(up);
  else if (glyph == '-' || (glyph == '=' && !lies)) glyph = !alike || lies ? lineOf(run) : run.x * run.y > 0.0 ? '\\' : '/';

  float lit = dot(n, u_sun), light = paint.a * (lit > 0.0 ? 0.65 + 0.27 * lit : 0.6 + 0.08 * lit) * (church ? 0.85 : 1.0);
  // A lit window is a whole pane of light. From afar the roofs are of \`#\`, so their walls are not.
  if (lamp.b > 0.0 && glyph == '"') glyph = '#';
  else if ((glyph == '#' || glyph == '%') && metersAcross() > ${CLOSE}) glyph = ':', light *= 1.6;
  if (made == ${Made.glass}) ink = lamp.b > 0.0 ? lamp * mix(0.6, 1.0, u_night) : mix(paint.rgb, vec3(0.55, 0.85, 1.0) * air, 0.8) * awakeAt(of, seen) * (0.25 + light) * (1.0 - 0.65 * u_night);
  else if (made == ${Made.inside}) {
    // A shop that is open has its light on, or in a brownout a candle here and there.
    float power = u_cut ? texelFetch(u_light, of / ivec2(SUBS), 0).b : 0.0;
    ink = vec3(1.0, 0.82, 0.5) * mix(light, ${cutGlsl('power')} ? peakOf(lamp) : 1.0, u_night);
  } else if (made == ${Made.door}) ink = PLASTER[own >> 3u & 7u] * vec3(1.0, 0.7, 0.45) * air * light * 1.4;
  else {
    // It is dark under the eaves, and at the foot of a high wall.
    bool dark = made == ${Made.shade} || (count > 2 && !slab && row == count - 1) || (count > 4 && row == 0);
    ink = paint.rgb == u_accent ? u_accent : mix(PLASTER[own & 7u] * air, paint.rgb, church ? 0.6 : 0.3);
    ink *= light * (dark ? 0.42 : made == ${Made.trim} ? 0.75 : 0.52);
  }
}
`;

export const roofFragment = ({ home, trade, slope }: Kits, kinds: number, tilted = false) =>
  letters(/* glsl */ `${drawingGlsl}
${builtGlsl}
${paintGlsl}
${tiltOnly(tilted, tiltGlsl + leaningGlsl)}
${skyNoiseGlsl}
${gustGlsl}
${roomGlsl}
uniform float u_time;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform sampler2D u_light;     // the cells' lights, and which have no power (power/mark.ts)
uniform bool u_cut;            // whether there are any without
uniform vec2 u_lit[${MAX_CLASSES}];    // of a class's windows by night, how many are lit, and of those by a television
uniform float u_washing;       // how many of the washing lines have their clothes out
uniform bool u_far;            // a house is a character or two (characters.ts)
uniform float u_lamps;         // u_night, and less of it from afar: how many of the lit windows show
uniform ivec3 u_things[${kinds}];  // each thing's columns, rows and first row in the sheet

vec2 metersAt(vec2 at) { return u_meterOrigin + (at + u_shift) / u_cell * u_meterStep; }
// What is drawn here. A compiler writes a function out wherever it is called: put, only once.
int glyph = -1;
vec3 ink = vec3(0.0);

float unpacked(float place) { place = place * 2.0 - 1.0; return place * abs(place); }
// The light in the room behind a window, or none (life/rooms.ts). A room is known by where it is and
// by its roof's paint, which are the same for every visitor: idAt goes by which tile came first.
vec3 lampAt(ivec2 of, vec2 meters) {
  vec2 lit = u_lit[classOf(of)];
  uint room = cellHash(ivec2(mod(meters, ${SKY.wrap}.0) / ${ROOM.size}) + ivec2(paintAt(of) * 4096, 0));
  if (!roomLit(room, lit.x * u_lamps)) return vec3(0.0);
  float power = u_cut ? texelFetch(u_light, of / ivec2(SUBS), 0).b : 0.0;
  if (${cutGlsl('power')}) {
    // Candles are lit in one room after another. Here and there someone looks for theirs, and a
    // flashlight goes by behind the window.
    float own = float(room >> 16u & 255u) / 255.0, beat = float(room >> 24u);
    if (own >= ${candlesGlsl('power')}) return vec3(0.0);
    if ((room & 7u) == 0u) return fract((u_time + beat) / 4.0) < 0.4 ? vec3(${TORCH_LIGHT.color.join(', ')}) : vec3(0.0);
    return vec3(1.0, 0.56, 0.2) * (0.62 + 0.18 * sin(u_time * 7.0 + beat) * sin(u_time * 3.1 + own));
  }
  bool past = (paintByte(of) & ${PastBit.past}) != 0;
  if (past || float(room >> 8u & 255u) / 256.0 >= lit.y) return vec3(1.0, 0.78, 0.36);
  // What a television shows is another blue every second or so.
  uint shown = cellHash(ivec2(room, int(u_time * 0.9 + float(room >> 16u & 255u) / 256.0)));
  return mix(vec3(0.24, 0.42, 1.0), vec3(0.7, 0.92, 1.0), float(shown & 3u) / 3.0);
}
// Which face of its roof a record is on.
bvec2 faceOf(vec4 record) { return greaterThan(record.ga, vec2(0.5)); }

// What stands on a roof: one thing at most on each block of it, where all of it fits, on a slope on
// the one face of it. Blocks lie along the walls.
bool standing(vec2 mid, ivec2 sub, mat2 walls, bool slab, float light) {
  float across = metersAcross();
  int size = across < 0.6 ? 0 : across < ${CLOSE} ? 1 : 2;
  float pitch = size == 0 ? 6.0 : size == 1 ? 7.5 : 12.0;
  // Along and across the walls. The way to a thing is worked out from there too: some cards' sine is
  // a little off, which kilometers from the meters' origin adds up to half a block.
  vec2 meters = metersAt(mid) * walls;
  vec2 block = floor(meters / pitch);
  uint h = cellHash(ivec2(block) ^ ivec2(idAt(sub) & 4095u, size));
  if ((h & 15u) > (slab ? 13u : 3u)) return false;
  vec2 dice = vec2(float((h >> 8u) & 255u), float((h >> 16u) & 255u)) / 255.0;
  vec2 place = mid + walls * ((block + 0.4 + 0.2 * dice) * pitch - meters) * u_perMeter;
  int kind = int((!slab ? ${packed(slope)} : int(u_look[classOf(sub)].a) == ${Built.roof} ? ${packed(home)} : ${packed(trade)}) >> ((h >> 4u & 7u) * 4u) & 15u);
  ivec3 stamp = u_things[kind];
  vec2 heart = floor((place + u_offset) / u_box);
  vec2 from = vec2(slot) - heart;
  if (any(greaterThan(abs(from), vec2(5.0, 3.0)))) return false;
  // Its shape is even or odd: its middle is where the character it is counted from says.
  vec2 center = (heart + 0.5 * vec2(stamp.xy & 1)) * u_box - u_offset;
  vec2 reach = (vec2(stamp.xy) * 0.5 + (size == 2 ? 0.0 : 0.55)) * u_box;
  vec4 id = texelFetch(u_subId, sub, 0), record = texelFetch(u_subClass, sub, 0);
  for (int i = 0; i < 4; i++) {
    ivec2 at = subOf(center + reach * cornerOf(i));
    if (texelFetch(u_subId, at, 0) != id || (!slab && faceOf(texelFetch(u_subClass, at, 0)) != faceOf(record))) return false;
  }
  if (kind == 0) {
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
${tiltOnly(tilted, awningGlsl + facadeGlsl)}
void draw(vec2 mid, vec4 seen) {
  ivec2 sub = subOf(mid);
  vec4 record = texelFetch(u_subClass, sub, 0);
  vec4 attr = texelFetch(u_subAttr, sub, 0);
  float high = highAt(sub), across = metersAcross();
  int built = int(u_look[int(record.r * 255.0 + 0.5)].a);
  if (sparked(seen) || (u_far && high == 0.0 && u_lamps == 0.0)) discard;
  ivec2 at = (u_base + slot) & 4095;
  uint die = cellHash(at);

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
  ${tiltOnly(tilted, 'wall = false; if (riseAt(mid, rise) != ivec2(0)) rise = 0.0;')}
  bool window = rise > 2.4 && (at.x & 1) == 0;
  vec3 lamp = window && u_lamps > 0.0 ? lampAt(of, metersAt(mid - u_box * off)) : vec3(0.0);
  // From farther a low house has no room for its wall, but its lamps still show beside it.
  if (!wall && lamp.b == 0.0) rise = 0.0;
  if (rise == 0.0 && high == 0.0) {
    // Ground at a roof's edge is left bare, so each stands clear of what is round it.
    for (int i = 0; i < 4 && built == ${Built.ground} && across < ${CLOSE}; i++)
      if (${tilted ? 'seenIn(slot + ivec2(i & 1, i >> 1) * 2 - 1).what != 0' : 'highAt(subOf(mid + u_box * 0.5 * cornerOf(i))) > 0.0'}) glyph = ' ';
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
  bool slab = slabAt(sub);
  float turn = attr.b * 3.14159265;
  vec2 ridge = vec2(cos(turn), sin(turn)), side = vec2(-ridge.y, ridge.x);
  mat2 walls = mat2(ridge, side);
  float half_ = record.b * ${ROOF_HALF};
  bool plain = 2.0 * half_ < ${PLAIN}.0 * across;
  bool past = (paintByte(sub) & ${PastBit.past}) != 0;
  if (!u_far && !past && (slab || !plain) && standing(mid, sub, walls, slab, paint.a)) return;

  if (slab) {
    if (u_far) {
      glyph = '#';
      ink = paint.rgb * paint.a * 0.62;
      return;
    }
    // Panels, no two as light, with moss and damp in patches over them; and from close up the joints
    // between them, and the shadow of the wall round it.
    bool wide = across > ${CLOSE};
    float pitch = wide ? 14.0 : across > 0.6 ? 9.0 : 5.0;
    vec2 meters = metersAt(mid), panel = meters * walls / pitch;
    ivec2 edge = subOf(mid + u_sun / max(abs(u_sun.x), abs(u_sun.y)) * u_box * 1.5);
    if (across < 0.7 && idAt(edge) != idAt(sub) && highAt(edge) <= high) {
      glyph = '/';
      ink = paint.rgb * paint.a * 0.25;
      return;
    }
    vec2 off = (panel - floor(panel + 0.5)) * pitch * u_perMeter;
    glyph = wide ? -1 : stroke(off.x, ridge);
    if (glyph < 0 && !wide) glyph = stroke(off.y, side);
    uint tone = cellHash(ivec2(floor(panel)) ^ ivec2(idAt(sub) & 4095u));
    float light = paint.a * (glyph >= 0 ? 0.62 : (wide ? 0.48 : 0.34) + 0.2 * float(tone & 3u) / 3.0);
    float damp = skyNoise(meters, wide ? 800 : 1600, 41u);
    if (glyph < 0 && damp > 0.6) {
      glyph = wide || damp > 0.72 || (die & 3u) == 0u ? '%' : ':';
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
  float lit = dot(down, u_sun);
  if (abs(lit) < 0.2) lit = 0.2 * (hip > 0.0 && !plain ? front : sign(ac));
  bool sunny = lit > 0.0;
  if (sunny) paint.rgb = clamp(mix(vec3(dot(paint.rgb, vec3(0.33))), paint.rgb, 1.35), 0.0, 1.0);
  float light = paint.a * (sunny ? 0.8 + 0.2 * lit : 0.44 + 0.1 * lit);
  ink = paint.rgb * light;
  if (plain || u_far) {
    glyph = u_far || across > ${CLOSE} ? (sunny || u_far ? '#' : '=') : (sunny ? '=' : '-');
    return;
  }
  // The ridge, and the hips down from its ends, from how far off the record says they are.
  vec2 aside = mid - ((vec2(sub) + 0.5) / SUBS * u_cell - u_shift);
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
    return;
  }
  // Sheets lie in rows down the slope, every other row a little darker, and here and there one has
  // rusted or is new.
  float row = floor((abs(ac) + max(hip, 0.0)) * half_ / max(2.2, 2.0 * u_box.y / u_perMeter));
  if (mod(row, 2.0) > 0.5) light *= 0.7;
  float column = floor(dot(metersAt(mid), vec2(-down.y, down.x)) / 1.7);
  uint sheet = cellHash(ivec2(column, int(row) + 64 * int(idAt(sub) & 63u) + (sunny ? 0 : 2048))) & 63u;
  if (across < 0.75 && sheet < 3u) paint.rgb = sheet < 2u ? mix(paint.rgb, vec3(0.85, 0.36, 0.14) * air, 0.7) : mix(paint.rgb, air, 0.5);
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
  vec2 foot = mid - vec2(shown.by) * u_box;
  slot -= shown.by;
  seen = sceneAt(foot, 2.5);`,
  )}
  air = moonlit(u_air, lightOf(seen.rgb));
  ${tilted ? `if (shown.what == ${Shown.wall}) facade(foot, shown, seen); else draw(foot, seen);` : 'draw(mid, seen);'}
  if (glyph < 0) discard;
  put(glyph, ink, seen);
}
`);

export const wallVertex = (marks: number, tilted = false) => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_who;   // a wall's ends, tile units, the building on its right; or a point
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
${builtGlsl}
${flagGlsl}
${tiltOnly(tilted, tiltGlsl)}
flat out ivec2 v_rise;                // by how many characters a mark is out of its place
bool fits(vec2 middle, vec2 reach, float high) {
  for (int i = 0; i < 4; i++) if (!stands(middle + reach * cornerOf(i), high)) return false;
  return true;
}
void main() {
  vec2 a = a_who.xy * u_place.xy + u_place.zw, b = a_who.zw * u_place.xy + u_place.zw, at;
  v_mark = 0;
  v_rise = ivec2(0);
  v_stamp = ivec3(0);
  if (u_points) {
    int cls = int(a_more.x + 0.5);
    v_mark = u_marks[cls];
    v_high = a_more.y;
    at = a;
    gl_PointSize = 13.0;
    if (v_mark < 0) {
      gl_PointSize = ceil(30.0 * u_perMeter / u_box.x);
      if (v_high < 2.4 || int(a_more.w + 0.5) == ${RoofShape.flat}) v_mark = 0;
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
    v_rise = ${tilted ? 'liftAt(at, v_high)' : 'ivec2(0)'};
    at += vec2(v_rise) * u_box;
    // A point off the screen isn't drawn, though some of what is round it may be on it.
    at = (at + u_offset) / u_box;
    vec2 shown = clamp(at, vec2(0.0), u_slots);
    if (length(shown - at) < 0.5 * gl_PointSize) at = shown;
    if (v_mark == 0) at = vec2(-99.0) * u_slots;
  } else {
    v_high = a_more.x;
    vec2 span = b - a;
    float long_ = length(span);
    vec2 along = span / max(long_, 0.01);
    vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
    // From farther only a large building has an outline; a house is what its roof is.
    if (u_box.x / u_perMeter > ${CLOSE} && long_ < 7.0 * u_box.x) corner = vec2(0.0);
    vec2 from = a, to = b;
    ${tiltOnly(tilted, 'from += vec2(liftAt(a, v_high)) * u_box; to += vec2(liftAt(b, v_high)) * u_box; corner *= 1.7;')}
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
${awningGlsl}
void main() {
  vec2 mid = middle();
  slot = ivec2(gl_FragCoord.xy);
  vec4 seen = sceneAt(mid, 2.5);
  if (sparked(seen)) discard;
  ${tiltOnly(
    tilted,
    `// Not where something higher leans over it.
  if (seenIn(slot).high > v_high + 0.6) discard;
  ivec2 by = v_mark > 0 ? v_rise : riseAt(mid, v_high);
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
  // Where its wall shows, it hangs from that (\`facade\`).
  if (${tilted ? 'by == ivec2(0) && ' : ''}awned(on, -inward, inside, lies, glyph, color)) color *= paint.a;
  put(glyph, color, seen);
}
`);
