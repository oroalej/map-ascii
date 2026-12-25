/**
 * The walls of buildings that lean into view once the map is tilted (tilt.ts), as ASCII facades: each
 * of a building's own walls (raster/wall-records.ts), from its foot on the ground to the edge of its
 * roof. Storeys are counted from the foot and bays from corner to corner, in whole characters: windows
 * in their frames, doors, ledges and balconies, and on a street of shops their boards, awnings and
 * goods or shutters. All of a bay is level, so where a wall slants its steps are between the bays.
 */
import { FACADE_MATERIALS, FACADE_STYLES, type FacadeStyle, MOST_FACADES } from '@atlas/shared';
import { classId, Flags, MAX_CLASSES } from '../../classes';
import { packSign } from '../../drawings/facades';
import { roomGlsl } from '../../life/rooms';
import { cutGlsl } from '../../power/mark';
import { EXTENT } from '../../raster/tile-space';
import { asVec3, drawingGlsl, letter, letters } from '../drawings';
import { leaningGlsl, Shown, tiltGlsl } from '../tilt';
import { cellHashGlsl } from '../hash';
import { homeGlowGlsl, homeRoomGlsl } from './homes';
import { lampQuarterGlsl, shopLampGlsl } from './lamplight';
import { awningGlsl, Built, builtGlsl, lampGlsl, paintGlsl } from './roofs';

/** What a character of a wall is made of: what color it has, and whether a lamp shines in it. */
const Made = {
  /** The building's own paint. */
  wall: 0,
  /** Ledges, frames and piers, in a lighter one. */
  trim: 1,
  glass: 2,
  door: 3,
  /** What lies in the shadow of a ledge or an awning. */
  shade: 4,
  /** A shop with its lights on. */
  inside: 5,
  /** Roller shutters and railings. */
  metal: 6,
  plant: 7,
  /** Over a door: lit by night. */
  lamp: 8,
} as const;
/**
 * What the walls below are made of: the character in the drawing; the ones on the map, where the wall
 * runs across the screen and where it runs up it, so that its height is to be read sideways; and what
 * it is made of. `/` stands for a line up the wall, and `_` for one along it.
 */
const BRICKS = {
  '#': ['#', '#', Made.wall],
  $: ['#', '#', Made.trim],
  '|': ['|', '-', Made.trim],
  '-': ['-', '|', Made.trim],
  // The heads and the sills of windows, which stand for their frames where the wall runs up the screen.
  '=': ['=', ']', Made.trim],
  _: ['-', '[', Made.trim],
  '~': ['=', '|', Made.shade],
  '[': ['[', '-', Made.trim],
  ']': [']', '-', Made.trim],
  '+': ['+', '+', Made.glass],
  '"': ['"', '"', Made.glass],
  '^': ['^', '>', Made.glass],
  '@': ['@', '@', Made.glass],
  // An arch, and what is dark under it.
  '/': ['/', '-', Made.trim],
  '\\': ['\\', '-', Made.trim],
  A: ['^', ']', Made.trim],
  '{': ['|', '-', Made.trim],
  ':': [':', ':', Made.shade],
  '(': ['|', '-', Made.door],
  ')': ['|', '-', Made.door],
  D: ['#', '#', Made.door],
  '.': [':', ':', Made.inside],
  o: ['o', 'o', Made.inside],
  '>': ['=', '|', Made.metal],
  H: ['H', 'H', Made.metal],
  '&': ['%', '%', Made.metal],
  '*': ['*', '*', Made.plant],
  // A pipe down from the gutter, the meter by the door, and the lamp over it.
  '!': ['|', '-', Made.metal],
  m: ['8', '8', Made.metal],
  ';': ['o', 'o', Made.lamp],
} as const;
const codes = Object.keys(BRICKS);
const code = (brick: keyof typeof BRICKS) => codes.indexOf(brick);
/**
 * A bay of a storey, by what kind of building it is of or by what is on the ground floor: how long it
 * is, m, and how much of that is wall; and how it looks. From the top: the wall over the windows,
 * their heads, the windows, their sills, the wall below, and the line of the floor. From the left:
 * the pier, an opening's left side, its middle and its right, and the wall up to the next pier. A
 * storey of a few characters has only some of these rows (`rowOf`). One that stands in for another
 * (`balcony`, `door`, `gate`, `stairs`, `shut`) has the other's lengths.
 */
export const BAYS = {
  house: [3.6, 1.5, '#####', '#===#', '#[+]#', '#___#', '#####', '#####'],
  door: [3.6, 1.5, '##;##', '#===#', '#(D)#', '#(D)#', '#(D)#', '#___#'],
  block: [3.4, 1.2, '|####', '|===#', '|[+]#', '|___#', '|####', '-----'],
  balcony: [3.4, 1.2, '|####', '|===#', '|[+]#', '|HHH*', '|HHHH', '-----'],
  ribbon: [3.2, 0.7, '|####', '|"""|', '|"""|', '|___|', '|####', '-----'],
  curtain: [2.4, 0.6, '|"""|', '|"""|', '|"""|', '|"""|', '|"""|', '-----'],
  school: [4.6, 0.9, '|####', '|===|', '|"""|', '|HHH|', '|HHH|', '-----'],
  hospital: [4.8, 0.8, '#####', '#===#', '#"""#', '#___#', '#####', '-----'],
  church: [3.8, 1.6, '$####', '$/A\\#', '$["]#', '$[_]#', '$####', '-----'],
  hall: [1, 0.5, '-----', '|####', '|""""', '|####', '|####', '|####'],
  arcade: [3.4, 1, '#####', '#/A\\#', '#{:{#', '#{:{#', '#{:{#', '-----'],
  blank: [4, 1, '-----', '|:::#', '|####', '|####', '|####', '|####'],
  gate: [3.4, 1.2, '|#;##', '|===#', '|(D)#', '|(D)#', '|(D)#', '|___#'],
  stairs: [3.4, 1.2, '|[:]#', '|[:]#', '|[:]#', '|[:]#', '|[:]#', '|[:]#'],
  shop: [3.6, 0.7, '~~~~~', '~~~~~', '|...|', '|.o.|', '|...|', '|o.o|'],
  shut: [3.6, 0.7, '~~~~~', '~~~~~', '|>>>|', '|>>>|', '|>>>|', '|>>>|'],
} as const satisfies Record<
  FacadeStyle | 'door' | 'gate' | 'stairs' | 'shop' | 'shut',
  readonly [number, number, ...string[]]
>;
/** The rows of a bay as they are listed. */
const Row = { above: 0, head: 1, window: 2, sill: 3, below: 4, line: 5 } as const;
const ROWS = Object.keys(Row).length;
const bay = (name: keyof typeof BAYS) => Object.keys(BAYS).indexOf(name);
/** Five bits a character, and five characters to a word. A blank is the wall. */
const drawnBays = Object.values(BAYS).flatMap(([, , ...rows]) =>
  (rows as readonly string[]).map(
    (row) =>
      `${[...row.replaceAll(' ', '#')].reduce((bits, of, i) => bits + codes.indexOf(of) * 32 ** i, 0)}u`,
  ),
);
const rgb = (color: number) => asVec3([16, 8, 0].map((shift) => ((color >> shift) & 255) / 255));
/** What walls are painted: cream, pink, mint, blue, yellow, white, lilac and peach. */
const PLASTER = [0xffdb8f, 0xffa08f, 0x86ebac, 0x82bcff, 0xffcc4c, 0xf2f0e6, 0xcbaaff, 0xffb870];
/** What a plain wall is drawn with, by what it is of (`FACADE_MATERIALS`). */
const FILLS = { plaster: '#', stone: '%', brick: 'H', wood: '=' } as const satisfies Record<
  (typeof FACADE_MATERIALS)[number],
  string
>;
/** And doors: wood, green, blue and maroon. */
const DOORS = [0xcc7338, 0x4db373, 0x598ce6, 0xd94d4d];
/**
 * What the boards over the shops say, by `FRONTAGE_KINDS`: what kind of shop it is, not whose. The
 * first of each is for a board with no room for the others.
 */
export const SIGNS = [
  ['EAT', 'BAKERY', 'GRILL', 'COFFEE', 'NOODLE', 'PIZZA', 'FOOD', 'SNACKS'],
  ['SHOP', 'STORE', 'PHONES', 'SHOES', 'DRUGS', 'BOOKS', 'MART', 'TILES'],
  ['BANK', 'SALON', 'CLINIC', 'PRINT', 'BARBER', 'TAILOR', 'DENTAL', 'SPA'],
  ['RENT', 'OFFICE', 'HOTEL', 'TRAVEL', 'SUPPLY', 'LOANS', 'AUTO', 'GYM'],
] as const;
/** And what the posters on the walls of malls and markets say. */
export const POSTERS = ['SALE', 'MOVIES', 'FOOD', 'SHOES', 'TOYS', 'PIZZA', 'COFFEE', 'GAMES'];
/** Five bits a letter, from 1. */
const packWords = (words: readonly string[]) =>
  words.map(
    (word) => `${[...word].reduce((bits, of, i) => bits + (of.charCodeAt(0) - 64) * 32 ** i, 0)}u`,
  );
const signs = packWords(SIGNS.flat());
const posters = packWords(POSTERS);
/** What is high on a building of a kind that has no sign of its own (`knownFacades`). */
const signOf = (word: string) => `ivec4(${packSign(word).join(', ')}, 0)`;
const array = (type: string, of: readonly string[]) => `${type}[${of.length}](${of.join(', ')})`;
const isClass = (...names: Parameters<typeof classId>[0][]) =>
  names.map((name) => `cls == ${classId(name)}`).join(' || ');

export const facadeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_who;   // a wall's ends, tile units, the building on its right
layout(location = 1) in vec2 a_more;  // its height, m, and what its building's dice are, over one bit
uniform vec4 u_place;                 // tile units to canvas px: scale, offset
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
flat out vec4 v_wall;                 // both ends, canvas px
flat out float v_high;
flat out int v_die;
flat out ivec3 v_own;                 // the dice of its building, and which of its ends a tile cut
flat out int v_quarter;              // what kind of place it is in, for the color of its lamps
uniform float u_perMeter;
${tiltGlsl}
${cellHashGlsl}
${lampQuarterGlsl}
int cut(vec2 end) { return int(any(equal(end, vec2(0.0))) || any(equal(end, vec2(${EXTENT}.0)))); }
void main() {
  vec2 a = a_who.xy * u_place.xy + u_place.zw, b = a_who.zw * u_place.xy + u_place.zw;
  v_wall = vec4(a, b);
  v_high = a_more.x;
  v_die = int(mod(a_who.x + a_who.y * 7.0 + a_who.z * 3.0, 4096.0));
  v_own = ivec3(int(a_more.y + 0.5) >> 1, cut(a_who.xy), cut(a_who.zw));
  // The same for all of a building's walls: by one of its dice, and not by where each stands.
  v_quarter = lampQuarter(0.5 * (a + b), cellHash(ivec2(v_own.x, 41)));
  vec2 along = normalize(b - a), out_ = vec2(along.y, -along.x), heart = 0.5 * (a_who.xy + a_who.zw);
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

export const facadeFragment = () =>
  letters(/* glsl */ `${drawingGlsl}
${builtGlsl}
${paintGlsl}
${tiltGlsl}
${leaningGlsl}
${roomGlsl}
flat in vec4 v_wall;
flat in float v_high;
flat in int v_die;
flat in ivec3 v_own;
flat in int v_quarter;
${homeGlowGlsl}
${homeRoomGlsl}
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform vec2 u_lit[${MAX_CLASSES}];
uniform float u_lamps;
uniform ivec4 u_known[${MOST_FACADES * 2}]; // buildings whose walls somebody described (drawings/facades.ts)
vec2 metersAt(vec2 at) { return u_meterOrigin + (at + u_shift) / u_cell * u_meterStep; }
int quarterOf(uint room) { return v_quarter; }
${shopLampGlsl}
${lampGlsl}
${awningGlsl}
const ivec3 BRICKS[${codes.length}] = ${array(
    'ivec3',
    Object.values(BRICKS).map(
      ([lying, standing, made]) => `ivec3(${letter(lying)}, ${letter(standing)}, ${made})`,
    ),
  )};
const uint BAYS[${drawnBays.length}] = ${array('uint', drawnBays)};
const vec2 LONG[${Object.keys(BAYS).length}] = ${array(
    'vec2',
    Object.values(BAYS).map(([long, wall]) => `vec2(${long.toFixed(1)}, ${wall.toFixed(1)})`),
  )};
const vec3 PLASTER[${PLASTER.length}] = ${array('vec3', PLASTER.map(rgb))};
const vec3 DOORS[${DOORS.length}] = ${array('vec3', DOORS.map(rgb))};
const uint SIGNS[${signs.length}] = ${array('uint', signs)};
const uint POSTERS[${posters.length}] = ${array('uint', posters)};
const int LETTERS[26] = ${array(
    'int',
    [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].map((of) => `${letter(of)}`),
  )};
const int STYLES[${FACADE_STYLES.length}] = ${array(
    'int',
    FACADE_STYLES.map((style) => `${bay(style)}`),
  )};
const int FILLS[${FACADE_MATERIALS.length}] = ${array(
    'int',
    FACADE_MATERIALS.map((of) => `${letter(FILLS[of])}`),
  )};
vec3 colorOf(int rgb) { return vec3(rgb - 1 >> 16 & 255, rgb - 1 >> 8 & 255, rgb - 1 & 255) / 255.0; }
// The character of a line that runs this way, in characters.
int lineOf(vec2 way) {
  float lean = abs(way.y) / max(abs(way.x), 0.001);
  return lean < 0.5 ? '-' : lean > 2.0 ? '|' : way.x * way.y > 0.0 ? '\\' : '/';
}
// What the walls of a class are like: low and pitched a house, high or a slab of concrete a block.
int wallsOf(int cls, float high, bool block, uint own) {
  if (${isClass('building_religious', 'building_part', 'building_woodwork')}) return ${bay('church')};
  if (${isClass('building_market', 'building_station')}) return ${bay('hall')};
  if (${isClass('building_hospital')}) return ${bay('hospital')};
  if (${isClass('building_school', 'building_daytime')}) return ${bay('school')};
  if (high <= (block ? 5.5 : 8.5)) return ${bay('house')};
  // No two alike: most have a window to a bay, others a row of glass or balconies, a tower glass all over.
  uint look = own >> 6u & 7u;
  return high > 20.0 && look < 4u ? ${bay('curtain')} : look < 4u ? ${bay('block')} : look < 6u ? ${bay('ribbon')} : ${bay('balcony')};
}
// Which row of a bay is so many characters up a storey of so many.
int rowOf(int up, int of) {
  if (of == 1) return ${Row.window};
  if (up == 0) return ${Row.line};
  int head = of >= 6 ? of - 2 : of - 1, sill = of < 4 ? 0 : max(of * 2 / 5, 1);
  return up > head ? ${Row.above} : up == head && of > 2 ? ${Row.head} : up > sill ? ${Row.window} : up == sill ? ${Row.sill} : ${Row.below};
}
// Which column of a wall is so far from its corner, on a line that leans aside with all below it.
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
// Whether a word of so many letters along x (0) or y (1) can be read from this character on: all of it
// is on this wall, with nothing before it.
bool whole(ivec2 from, int of, int a) {
  vec2 foot, low = min(v_wall.xy, v_wall.zw), high = max(v_wall.xy, v_wall.zw);
  ivec2 in_;
  for (int i = -1; i <= of; i++) {
    ivec2 at = from;
    at[a] += i;
    if (at[a] < 0 || at[a] >= textureSize(u_shown, 0)[a]) continue;
    Seen there = seenIn(at);
    // Beside it, the edge of a roof is drawn over the next character.
    if (i < 0 || i == of) {
      if (there.what == ${Shown.roof}) return false;
      continue;
    }
    vec2 mid = middle() + vec2(at - ivec2(gl_FragCoord.xy)) * u_box;
    if (!meets(mid, there, foot, in_) || min(foot[a] - low[a], high[a] - foot[a]) < 0.8 * u_box[a] || edged(mid, at, 1 - a)) return false;
  }
  return true;
}
int lettersOf(uint word) {
  int many = 0;
  for (int k = 0; k < 6; k++) many += int((word >> (5 * k) & 31u) != 0u);
  return many;
}
void main() {
  vec2 mid = middle(), foot;
  slot = ivec2(gl_FragCoord.xy);
  Seen shown = seenIn(slot);
  vec4 seen = sceneAt(mid, 2.5);
  ivec2 of;
  if (sparked(seen) || !meets(mid, shown, foot, of)) discard;
  vec2 along = v_wall.zw - v_wall.xy, eye = mid - u_tilt.xy;
  float size = length(along), high = v_high;
  along /= size;
  vec2 n = vec2(along.y, -along.x);
  // Its height is in lines and its length in columns, or where it runs up the screen the other way
  // round: a is which of x and y is along it, and b which is up it.
  vec2 up = eye / u_box, mean = (0.5 * (v_wall.xy + v_wall.zw) - u_tilt.xy) / u_box, reach = abs(n) * u_box;
  bool lies = abs(mean.y) > abs(mean.x) ? reach.y > 0.35 * reach.x : reach.x < 0.35 * reach.y;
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
  int rows = max(int(abs((center - heart)[b]) * out_ + 0.5), 1), count = rows;

  // What it is the wall of, and where that is on the ground.
  slot = ivec2(floor(base));
  seen = sceneAt(foot, 2.5);
  air = moonlit(u_air, lightOf(seen.rgb));
  vec4 paint = paintOf(of, seen), record = texelFetch(u_subClass, of, 0), attr = texelFetch(u_subAttr, of, 0);
  // A building's dice, the same in every tile that it is in.
  uint own = cellHash(ivec2(v_own.x, 7));
  int flags = int(attr.g * 255.0 + 0.5), cls = int(record.r * 255.0 + 0.5);
  bool shop = (flags & ${Flags.frontage}) != 0, slab = slabAt(of);
  // What somebody said its walls look like, if anybody did.
  ivec4 look = ivec4(0), sign_ = ivec4(0);
  int id = int(idAt(of));
  for (int k = 0; k < ${MOST_FACADES} && u_known[k * 2].x > 0; k++) if (u_known[k * 2].x == id) {
    look = u_known[k * 2];
    sign_ = u_known[k * 2 + 1];
  }
  // One sign is enough for both parts of a wall that a tile cut, but where they are long.
  if (v_own.y == 1 && long_ < 40.0) sign_ = ivec4(0);
  else if (sign_.z == 0) {
    if (cls == ${classId('building_hospital')}) sign_ = ${signOf('HOSPITAL')};
    else if (cls == ${classId('building_station')}) sign_ = ${signOf('STATION')};
    else if (cls == ${classId('building_school')} && (v_die & 3) == 0) sign_ = ${signOf('SCHOOL')};
  }
  int kind = (look.w & 31) > 0 ? STYLES[(look.w & 31) - 1] : wallsOf(cls, high, slab || shop, own), fill = look.w >> 5 & 7;
  bool church = kind == ${bay('church')}, hall = kind == ${bay('hall')}, house = kind == ${bay('house')}, bare = hall || kind == ${bay('blank')};
  bool trades = shop || hall;

  // A bay is of so many characters, with a window in it of one or of three and more. A wall that both
  // slants and leans aside passes a line of the screen in more characters than its foot has, or fewer.
  float spread = clamp(1.0 - aside * way * slope, 0.3, 4.0), each = min(spread, 1.0) / across;
  int wide = max(int(LONG[kind].x * each + 0.5), lies ? 4 : 2);
  int open = max(wide - max(int(LONG[kind].y * each + 0.5), 1), 1);
  if (lies) open = max(open, 3);
  int pace = max(int(float(wide) / spread + 0.5), 1), length_ = max(int(long_ + 0.5), 1);
  int bays = max((length_ - 1) / pace, 1), margin = (length_ - bays * pace) / 2;
  // Which bay this is of, by the foot of the wall below, and where the middle of the bay's own foot is.
  int bay_ = int(floor((before - float(margin)) / float(pace)));
  float along_ = float(margin) + (float(bay_) + 0.5) * float(pace);
  vec2 heel = vec2(first + along_, from[b] + slope * along_), off = heel - vec2(heart[a], heart[b]);
  // Farther from the middle of the screen a wall is higher; but a street of shops has one line of boards.
  if (!trades) count = max(int(abs(off.y) * out_ + 0.5), 1);
  // All of a bay is level, but where the wall is too steep for that.
  bool level_ = abs(slope) * float(wide) < 2.6;
  int row = min(int(max(level_ ? floor((here[b] - heel.y) * way) : (here[b] - base[b]) * way, 0.0)), count - 1);

  // How many characters a storey has, and which of them this is. The ground floor is half as high
  // again as those over it, and what is left over is the edge of the roof. A church is one storey, and
  // a hall has stalls with a wall of sheet over them.
  float tall = high / float(count);
  int told = look.w >> 8, storeys = church ? 1 : hall && told == 0 ? 2 : clamp(told > 0 ? told : int(high / 3.2 + 0.3), 1, count);
  int storey = storeys == 1 ? count : hall ? clamp(int(4.0 / tall + 0.5), 1, count) : clamp(int(float(count) * 1.5 / (float(storeys) + 0.5) + 0.5), 1, count - storeys + 1);
  int level = 0, step_ = row, storeyOf = storey;
  if (row >= storey) {
    int left = count - storey, one = bare && told < 3 ? left : max(int(float(left) / float(storeys - 1) + 0.5), 1);
    level = 1 + (row - storey) / one;
    step_ = (row - storey) % one;
    storey = one;
    if (level > left / one) level = -1;
  }
  // And which column of the bay, which a storey keeps upright: it leans aside from one to the next.
  float tier = float(row - step_) + 0.5 * float(storey);
  int i = level_ ? int(floor(here[a] - floor(heel.x + off.x / max(abs(off.y), 0.5) * tier - 0.5 * float(wide) + 0.5))) : int((before - float(margin + bay_ * pace)) * float(wide) / float(pace));
  if (i < 0) i = wide;
  int column = margin + bay_ * pace + clamp(i, 0, pace - 1);
  bool end = (bay_ < 0 || bay_ >= bays) && length_ < 32;
  // Where a tile cut the building its wall goes on.
  bool corner = min(before + float((back ? v_own.z : v_own.y) * 9), after + float((back ? v_own.y : v_own.z) * 9)) < 0.8;

  shop = level == 0 && trades;
  uint die = cellHash(ivec2(bay_ & 255, v_die + 4096 * max(level, 0)));
  int art = shop ? ${bay('shop')} : kind;
  // One window is of one room: that behind its middle.
  vec3 lamp = u_lamps > 0.0 ? lampAt(of, metersAt(from * u_box - u_offset + next * along_) + 40.0 * float(level)) : vec3(0.0);
  // By day a few shops are shut, and by night as many as the markets' hours say (drawings/roofs.ts).
  if (shop) art = float(die & 255u) / 256.0 < mix(0.88, 1.8 * u_lit[${classId('building_market')}].x, u_night) ? art : ${bay('shut')};
  else if (level == 0 && !church && bays > 1 && bay_ == bays / 2) art = house ? ${bay('door')} : ${bay('gate')};
  // The stairs of a high building are behind grilles, one over the other.
  else if (!church && !bare && !house && storeys > 2 && (cellHash(ivec2(bay_ & 255, v_die + 9)) & 7u) == 0u) art = ${bay('stairs')};
  bool door = art == ${bay('door')} || art == ${bay('gate')};

  int line = rowOf(step_, storey), part = i == 0 ? 0 : i > open ? 4 : open < 3 ? 2 : i == open ? 3 : i == 1 ? 1 : 2;
  // A shop has its board on top, then its awning, and the rest is its front.
  if (shop) line = storey == 1 ? ${Row.window} : step_ == storey - 1 ? ${Row.above} : storey > 2 && step_ == storey - 2 ? ${Row.head} : step_ == 0 ? ${Row.line} : ${Row.window};
  if (bare && level > 0 && storey > 2 && step_ == storey - 1) line = ${Row.above};
  // Steps up to a door, where there is room for them.
  if (door && step_ == 0 && storey < 5) line = ${Row.below};
  int brick = level < 0 ? (row == count - 1 ? ${code('-')} : ${code('#')}) : end ? (line == ${Row.line} && !house && !church ? ${code('-')} : ${code('#')}) : int(BAYS[art * ${ROWS} + line] >> (part * 5) & 31u);

  if (church && int(u_look[cls].a) != ${Built.part} && abs(dot(along, vec2(cos(attr.b * 3.14159265), sin(attr.b * 3.14159265)))) < 0.7) {
    // Its front, under the end of the ridge: a door in the middle, and a round window over it. Its
    // towers, parts of a landmark, have none.
    float at = (here - center)[a] + 0.5, half_ = max(floor(1.4 / across), 1.0);
    int over = int(floor((here - center)[b] * way)), gate = max(int(3.4 / tall + 0.5), 1), rose = rows * 2 / 3;
    float far = floor(at - aside * 0.5 * float(gate)), round_ = floor(at - aside * (float(rose) + 0.5));
    if (over >= 0 && over < gate && abs(far) <= half_) brick = far == -half_ ? ${code('(')} : far == half_ ? ${code(')')} : ${code('D')};
    else if (over == rose && rows > 3 && abs(round_) < (rows > 7 ? 2.0 : 1.0)) brick = round_ < 0.0 ? ${code('[')} : round_ > 0.0 ? ${code(']')} : ${code('@')};
    else if (abs(floor(at - aside * (float(over) + 0.5))) <= half_) brick = ${code('#')};
  }
  // Beside some windows is an air conditioner, on some sills are plants, and rain has stained the walls.
  uint speck = cellHash(ivec2(column & 1023, row + 32 * (v_die & 127)));
  if (!church && !shop && !end && level >= 0 && i == open + 1 && line == ${Row.window} && step_ == storey / 2 && (die & 192u) == 64u) brick = ${code('&')};
  if (line == ${Row.sill} && brick == ${code('_')} && lies && (die & 24u) == 8u) brick = ${code('*')};
  // From close by a house has a darker foot, a pipe from its gutter, a meter, and a vent under its eaves.
  if (house && level >= 0 && storey > 4 && brick == ${code('#')}) {
    if (level == 0 && step_ == 0) brick = ${code('~')};
    else if (lies && (v_die & 3) > 0 && int(before) == 2) brick = ${code('!')};
    else if (level == 0 && bay_ == 0 && i == 0 && step_ == storey / 2) brick = ${code('m')};
    else if (step_ == storey - 1 && i == 1 + open / 2) brick = ${code(':')};
  }
  if (door && brick == ${code('D')} && storey > 4 && open > 3 && i == open - 1 && step_ == storey * 2 / 5) brick = ${code('o')};
  if (corner && count > 1) brick = ${code('$')};

  ivec3 made = BRICKS[brick];
  int glyph = lies ? made.x : made.y;
  if (brick == ${code('$')} && corner) glyph = lineOf(up);
  else if (brick == ${code('-')} && !level_) glyph = lineOf(next / u_box);
  else if (!lies && way < 0.0 && (glyph == '[' || glyph == ']')) glyph = glyph == '[' ? ']' : '[';

  float lit = dot(n, u_sun), light = paint.a * (lit > 0.0 ? 0.8 + 0.2 * lit : 0.7 + 0.1 * lit);
  // What it is built of: most walls are plastered; houses are of boards, bare blocks or woven bamboo too.
  uint built = own >> 9u & 7u;
  vec3 plaster = mix(PLASTER[own & 7u] * air, paint.rgb, church ? 0.6 : 0.15), ink;
  if (house && built == 5u && level != 0 || house && built == 6u) plaster = vec3(0.85, 0.55, 0.3) * air;
  if (house && built == 7u) plaster = vec3(0.7, 0.72, 0.75) * air;
  if (fill == ${FACADE_MATERIALS.indexOf('wood') + 1}) plaster = vec3(0.85, 0.55, 0.3) * air;
  if (look.y > 0) plaster = colorOf(look.y) * air;
  if (paint.rgb == u_accent) plaster = u_accent;
  if (made.z == ${Made.glass}) {
    // A few have their curtains drawn.
    vec3 pane = (die & 1792u) == 0u ? PLASTER[die >> 11u & 7u] : vec3(0.5, 0.85, 1.0);
    ink = lamp.b > 0.0 ? lamp * mix(0.6, 1.0, u_night) : pane * air * awakeAt(of, seen) * (0.25 + 0.7 * light) * (1.0 - 0.4 * u_night) * (storey == 1 && (level & 1) == 1 ? 0.7 : 1.0);
    if (lamp.b > 0.0) glyph = '#';
  } else if (made.z == ${Made.inside}) {
    // A shop that is open has its light on, or in a brownout a candle here and there.
    float power = u_cut ? texelFetch(u_light, of / ivec2(SUBS), 0).b : 0.0;
    ink = SHOP_LAMPS[v_quarter] * mix(light, ${cutGlsl('power')} ? peakOf(lamp) : 1.0, u_night);
    if (glyph == 'o') ink *= PLASTER[speck >> 4u & 7u];
  } else if (made.z == ${Made.door}) ink = DOORS[own >> 3u & 3u] * air * light;
  else if (made.z == ${Made.metal}) ink = vec3(0.62, 0.68, 0.78) * air * light;
  else if (made.z == ${Made.lamp}) ink = u_night > 0.0 && !u_cut ? mix(plaster * light, vec3(1.0, 0.85, 0.5), u_night) : plaster * light;
  else if (made.z == ${Made.plant}) ink = vec3(0.4, 0.95, 0.35) * air * light;
  else if (made.z == ${Made.trim}) ink = (look.z > 0 ? colorOf(look.z) * air : mix(plaster, air, 0.5)) * light * 1.05;
  else {
    ink = plaster * light * (made.z == ${Made.shade} ? 0.34 : (speck & 7u) == 0u ? 0.52 : 0.78);
    if (brick == ${code('#')} && fill > 0) glyph = FILLS[fill - 1];
    else if (house && brick == ${code('#')}) glyph = built == 5u && level != 0 || built == 6u && (own & 4096u) == 0u ? '=' : built == 6u ? 'x' : built == 7u ? '%' : glyph;
  }
  ivec2 slot_ = ivec2(gl_FragCoord.xy), right = lies ? ivec2(1, 0) : ivec2(0, 1);
  // The board over a shop, with what it sells on it, all of a word level; and its awning.
  if (trades && rows > 1 && !corner) {
    int board = min(storeyOf, rows) - 1, unit = length_ / max((length_ + 4) / 14, 1), place = columnOn(board, here[a] - first, aside);
    int which = place / unit, trade = ((flags & ${Flags.frontageLow}) != 0 ? 1 : 0) + ((flags & ${Flags.frontageHigh}) != 0 ? 2 : 0);
    uint what = cellHash(ivec2(which, int(own & 4095u))), word = SIGNS[trade * 8 + (unit < 9 ? 0 : int(what & 7u))];
    int letters_ = lettersOf(word), k = place - which * unit - (unit - letters_) / 2;
    float middle_ = slope * (float(which * unit) + 0.5 * float(unit));
    // None on the board under its own sign, on a wall too low to keep them apart.
    if (sign_.z > 0 && rows < 6 && which * unit <= (length_ + sign_.z) / 2 && (which + 1) * unit >= (length_ - sign_.z) / 2) letters_ = 0;
    bool fits = abs(slope) * float(letters_) < 3.0 && place >= 0 && k >= 0 && k < letters_;
    vec3 color = u_awnings[(int(what >> 4u) & 3) * 2] * air;
    if (fits && int(floor((here[b] - from[b] - middle_) * way)) == board && whole(slot_ - k * right, letters_, a)) {
      glyph = LETTERS[int(word >> (5 * k) & 31u) - 1];
      ink = mix(color, vec3(1.0), 0.45) * max(light, u_night) * 1.2;
    } else if (shop && row == board) {
      glyph = lies ? '=' : '|';
      ink = color * max(light, 0.8 * u_night) * 0.6;
    } else if (shop && line == ${Row.head} && awned(foot, n, of, lies, glyph, ink)) ink *= paint.a;
  } else if (shop && !corner && awned(foot, n, of, lies, glyph, ink)) ink *= paint.a;
  // Posters on the wall over them, each level and in a color of its own, and lit by night.
  if (trades && bare && level == 1 && storey > 2 && !corner && abs(slope) < 0.3) {
    int place = columnOn(storeyOf + storey / 2, here[a] - first, aside), which = place / 14, x = place % 14 - 2;
    int y = int(floor((here[b] - from[b] - slope * (float(which * 14) + 7.0)) * way)) - storeyOf - 1, most = min(storey - 2, 5);
    uint what = cellHash(ivec2(which, int(own & 4095u) + 7));
    bool clear_ = sign_.z == 0 || which * 14 + 12 < (length_ - sign_.z) / 2 || which * 14 > (length_ + sign_.z) / 2;
    if (place >= 0 && x >= 0 && x < 10 && which * 14 + 12 < length_ && y >= 0 && y < most && clear_ && (what & 3u) != 0u) {
      uint word = POSTERS[int(what >> 2u & 7u)];
      int letters_ = lettersOf(word), k = x - (10 - letters_) / 2;
      ink = PLASTER[int(what >> 5u & 7u)] * max(light, u_cut ? 0.0 : 0.9 * u_night);
      if (y == most / 2 && k >= 0 && k < letters_ && whole(slot_ - k * right, letters_, a)) glyph = LETTERS[int(word >> (5 * k) & 31u) - 1];
      else {
        glyph = x == 0 || x == 9 ? (lies ? '|' : '-') : y == most / 2 ? ' ' : lies ? '=' : '|';
        ink *= 0.62;
      }
    }
  }
  // Its own sign, high on every wall that is long enough for it: in the middle if it can be read there,
  // else a line lower, or toward one of the ends.
  int most_ = sign_.z > 0 && rows > 1 && abs(slope) * float(sign_.z) < 3.0 && length_ > sign_.z ? 4 : 0;
  for (int p = 0; p < most_; p++) {
    int line_ = rows - (rows > 4 ? 3 : rows > 2 ? 2 : 1) - (p == 1 && rows > 2 ? 1 : 0), left = int(float(length_ - sign_.z) * (p < 2 ? 0.5 : p == 2 ? 0.2 : 0.8));
    int k = columnOn(line_, here[a] - first, aside) - left;
    int over = int(floor((here[b] - from[b] - slope * (float(left) + 0.5 * float(sign_.z))) * way)) - line_;
    if (abs(over) > 3 || !whole(slot_ - k * right - over * int(way) * (1 - right), sign_.z, a)) continue;
    if (over != 0 || k < -1 || k > sign_.z) break;
    int which = k < 0 || k == sign_.z ? 27 : (k < 6 ? sign_.x : sign_.y) >> (5 * (k % 6)) & 31;
    glyph = which == 27 ? ' ' : LETTERS[which - 1];
    ink = which == 27 ? vec3(0.0) : mix(look.z > 0 ? colorOf(look.z) : vec3(1.0), vec3(1.0), 0.3) * max(light, u_night) * 1.25;
    break;
  }
  put(glyph, ink, seen);
}
`);
