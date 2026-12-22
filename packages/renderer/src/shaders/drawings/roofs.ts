/**
 * Roofs as ASCII drawings (drawings/roofs.ts), in two programs over the cells' own record of what
 * stands where (class, height, and which slope of which roof):
 *
 * - `roofFragment` runs once a character: the ridge and the hips as lines, sheets that run down each
 *   slope, close and bright on the one in the sun, and a bare slab but for what stands on it.
 * - `wallVertex` and `wallFragment` draw each wall's top edge as a line one character wide, from the
 *   buildings' own corners (raster/wall-records.ts); and at the buildings' middles, from their points,
 *   what tells them apart: a cross, a flag, a dome's ribs.
 */
import { RoofShape } from '@atlas/shared';
import { classId, Flags, MAX_CLASSES, ROOF_PAINT_COUNT } from '../../classes';
import { RoofCode } from '../../glyphs/roofs';
import { SUB } from '../../glyphs/select';
import { FixturePart } from '../../life/fixtures';
import { SKY } from '../../life/sky';
import { CellState } from '../../picking';
import { cellHashGlsl } from '../hash';
import { drawingGlsl, letter } from '../drawings';

/**
 * How the shaders know a class: what stands (a roof, a slab, a part of a landmark), the ground it
 * stands on, or a street that a shop's awning hangs over.
 */
export const Built = { none: 0, roof: 1, slab: 2, part: 3, ground: 4, street: 5 } as const;

/** Up to how many m a character covers a roof has its lines and sheets. */
const CLOSE = 1.25;
/**
 * Small drawings, a row a line; a space leaves what is under it, and a tilde clears it. The four
 * things a slab has stand together, large and then small; and a mark's small one is after its large.
 */
export const STAMPS = {
  tank: ['.---.', '( O )', "'---'"],
  cooler: ['+---+', '|(%)|', '+---+'],
  panels: ['+--+--+', '|##|##|', '+--+--+'],
  hatch: ['.----.', '|=== |', "'----'"],
  tankSmall: ['(O)'],
  coolerSmall: ['[#]'],
  panelsSmall: ['[=|=]'],
  hatchSmall: ['[/]'],
  cross: ['~~~##~~~', '~######~', '~~~##~~~', ' ~~##~~ ', ' ~~##~~ '],
  crossSmall: ['~~#~~', '~###~', '~~#~~', ' ~#~ '],
  flag: ['|##>', '|##>', '|   ', '|   '],
  flagSmall: ['|>', '| '],
  aid: ['+-----+', '|  |  |', '| -+- |', '|  |  |', '+-----+'],
  aidSmall: ['[+]'],
  shop: ['/VVVV\\', '| $$ |', "'----'"],
  shopSmall: ['[$]'],
  train: ['.------.', '|[][][]|', "'oo--oo'"],
  trainSmall: ['[=]'],
  statue: [' o ', '/|\\', '/_\\'],
  statueSmall: ['A'],
} as const satisfies Record<string, readonly string[]>;
export type Stamp = keyof typeof STAMPS;
const NAMES = Object.keys(STAMPS) as Stamp[];
export const stampId = (name: Stamp): number => NAMES.indexOf(name);

/** What a stamp leaves bare; 0 is what it leaves alone. */
const CLEAR = 255;
/** Every stamp's rows under each other, four characters to a word, and where each stamp is in them. */
export function stampSheet(): { sheet: Uint32Array; stamps: Int32Array } {
  const lines = NAMES.flatMap((name) => STAMPS[name] as readonly string[]);
  const sheet = new Uint32Array(lines.length * 2);
  lines.forEach((line, row) =>
    [...line].forEach((character, i) => {
      if (character !== ' ')
        sheet[row * 2 + (i >> 2)]! |=
          ((character === '~' ? CLEAR : letter(character)) << ((i & 3) * 8)) >>> 0;
    }),
  );
  const stamps = new Int32Array(NAMES.length * 3);
  let row = 0;
  NAMES.forEach((name, i) => {
    const drawn: readonly string[] = STAMPS[name];
    stamps.set([row, drawn[0]!.length, drawn.length], i * 3);
    row += drawn.length;
  });
  return { sheet, stamps };
}
const { sheet: SHEET } = stampSheet();

/** Where a point of the screen is in the cells' record, and what stands there. */
const builtGlsl = /* glsl */ `
uniform sampler2D u_subAttr;
uniform int u_built[${MAX_CLASSES}];
uniform ivec3 u_stamps[${NAMES.length}];
ivec2 subOf(vec2 at) {
  return clamp(ivec2((at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_subClass, 0) - 1);
}
int classOf(ivec2 sub) { return int(texelFetch(u_subClass, sub, 0).r * 255.0 + 0.5); }
// The four corners of a box around 0, by turns.
vec2 cornerOf(int i) { return vec2(float(i & 1) * 2.0 - 1.0, float(i & 2) - 1.0); }
bool up(int built) { return built > ${Built.none} && built < ${Built.ground}; }
// Whether a roof of this height, m, is here.
bool stands(vec2 at, float high) {
  ivec2 sub = subOf(at);
  int built = u_built[classOf(sub)];
  return up(built) && abs(texelFetch(u_subAttr, sub, 0).r * 255.0 - high) < 0.6;
}
`;

const paintGlsl = /* glsl */ `
uniform sampler2D u_subId;
uniform sampler2D u_glyphs;
uniform vec3 u_colors[${MAX_CLASSES}];
uniform vec3 u_roofs[${ROOF_PAINT_COUNT}];
uniform vec2 u_sun;            // the way to it over the ground, east and south
uniform vec3 u_air;            // the color the hour gives everything
uniform float u_night;
uniform int u_slabs;           // which paints are bare concrete, a bit each
uniform uvec2 u_sheet[${SHEET.length / 2}];
float metersAcross() { return u_box.x / u_perMeter; }
// The character of a stamp, so far from the one at its middle; 0 where it has none.
int stamped(int which, ivec2 from) {
  ivec3 stamp = u_stamps[which];
  ivec2 at = from + stamp.yz / 2;
  if (any(lessThan(at, ivec2(0))) || any(greaterThanEqual(at, stamp.yz))) return 0;
  uvec2 row = u_sheet[stamp.x + at.y];
  return int((at.x < 4 ? row.x : row.y) >> uint((at.x & 3) * 8) & 255u);
}
// The character for a line that runs dir (in characters), at this height in its box: 0 the top.
int stroke(vec2 dir, float high, float turn) {
  float lean = abs(dir.y) / max(abs(dir.x), 0.001);
  bool falls = dir.x * dir.y > 0.0;
  if (lean < 0.28) return high < 0.72 ? ${letter('-')} : ${letter('_')};
  if (lean < 0.8) return high < 0.34 ? (falls ? ${letter('`')} : ${letter("'")}) : high < 0.67 ? ${letter('-')} : ${letter('.')};
  if (lean > 1.0 && turn < 0.5) return ${letter('|')};
  return falls ? ${letter('\\')} : ${letter('/')};
}
float peakOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
// Which paint a roof has, from 1; 0 where its class says its color.
int paintAt(ivec2 sub) { return int(texelFetch(u_subId, sub, 0).a * 255.0 + 0.5); }
// Whether a roof is a bare slab, by its class, its record or its paint.
bool slabAt(ivec2 sub) {
  int built = u_built[classOf(sub)];
  return built == ${Built.slab} || (built == ${Built.roof} &&
    ((u_slabs >> paintAt(sub) & 1) == 1 || texelFetch(u_subAttr, sub, 0).a == 0.0));
}
// A roof's own color, as full as a character needs it, and how much light falls on it.
vec4 paintOf(ivec2 sub, vec4 seen) {
  // Pointed at, or picked.
  int state = int(texelFetch(u_glyphs, sub / ivec2(${SUB.cols}, ${SUB.rows}), 0).b * 255.0 + 0.5) & 3;
  if (state > ${CellState.hover}) return vec4(u_accent, 1.0);
  int paint = paintAt(sub);
  int cls = classOf(sub);
  vec3 color = paint > 0 && u_built[cls] == ${Built.roof} ? u_roofs[min(paint, ${ROOF_PAINT_COUNT}) - 1] : u_colors[cls];
  color /= peakOf(color);
  color = clamp(mix(vec3(dot(color, vec3(0.33))), color, 1.9), 0.0, 1.0) * u_air;
  float light = peakOf(seen.rgb);
  // From afar it goes over to the scene's, as the farthest roofs are (shaders/ascii.ts).
  color = mix(color, seen.rgb / max(light, 0.02), clamp(0.15 + 0.2 * u_night + (metersAcross() - 4.0) / 5.0, 0.0, 1.0));
  // The higher it stands, the more of the light it has.
  float high = 0.94 + 0.18 * smoothstep(5.0, 16.0, texelFetch(u_subAttr, sub, 0).r * 255.0);
  return vec4(color, state == ${CellState.hover} ? 1.25 : high * mix(0.6, 1.0, smoothstep(0.06, 0.5, light)));
}
`;

export const roofFragment = /* glsl */ `${drawingGlsl}
${cellHashGlsl}
${builtGlsl}
${paintGlsl}
uniform sampler2D u_fixtures;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform bool u_far;            // a house is a character or two (characters.ts)

vec4 attrAt(vec2 at) { return texelFetch(u_subAttr, subOf(at), 0); }
bool lineAt(vec4 attr) { return attr.a * 255.0 > 2.5 && (attr.a * 255.0 < 3.5 || attr.a * 255.0 > 5.5); }
vec2 along(vec4 attr) {
  float turn = attr.b * 3.14159265;
  return vec2(cos(turn), sin(turn)) / u_box;
}
// What stands on a roof: one thing at most on each block of ground, where all of it fits on the slab,
// or on the one slope of it; there it is a skylight or panels, and seldom.
int standing(vec2 mid, ivec2 sub, bool slab, out vec3 ink) {
  float across = metersAcross();
  // Each of these goes into the meters' wrap a whole number of times.
  vec2 pitch = vec2(across > ${CLOSE} ? 16.0 : across > 0.62 ? 8.0 : 5.12);
  vec2 block = floor((u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep) / pitch);
  uint h = cellHash(ivec2(mod(block, ${SKY.wrap}.0 / pitch)));
  if ((h & 7u) > (slab ? 4u : 0u) || (!slab && (paintAt(sub) == 0 || across > ${CLOSE}))) return 0;
  vec2 dice = vec2(float((h >> 8u) & 255u), float((h >> 16u) & 255u)) / 255.0;
  vec2 place = ((block + 0.5 + (dice - 0.5) * 0.25) * pitch - u_meterOrigin) / u_meterStep * u_cell - u_shift;
  int kind = int((h >> 3u) & 3u) | (slab ? 0 : 2);
  int which = kind + (across < 0.4 ? ${stampId('tank')} : ${stampId('tankSmall')});
  vec2 heart = floor((place + u_offset) / u_box);
  int glyph = stamped(which, ivec2(gl_FragCoord.xy) - ivec2(heart));
  if (glyph == 0) return 0;
  vec2 center = (heart + 0.5) * u_box - u_offset;
  vec2 reach = (vec2(u_stamps[which].yz) * 0.5 + vec2(1.0, 0.6)) * u_box;
  vec4 id = texelFetch(u_subId, sub, 0), face = texelFetch(u_subAttr, sub, 0);
  for (int i = 0; i < 4; i++) {
    ivec2 at = subOf(center + reach * cornerOf(i));
    if (texelFetch(u_subId, at, 0) != id || (!slab && texelFetch(u_subAttr, at, 0) != face)) return 0;
  }
  ink = kind == 0 ? vec3(0.45, 0.8, 1.0) : kind == 1 ? vec3(0.85, 0.9, 0.95) : kind == 2 ? vec3(0.35, 0.5, 1.0) : vec3(0.95, 0.85, 0.65);
  return glyph;
}
void main() {
  vec2 mid = middle();
  ivec2 sub = subOf(mid);
  int built = u_built[classOf(sub)];
  vec4 attr = texelFetch(u_subAttr, sub, 0);
  vec4 seen = sceneAt(mid, 2.5);
  if (built == ${Built.none} || built == ${Built.street} || sparked(seen)) discard;
  // Ground at a roof's edge is left bare, so each stands clear of what is round it.
  if (attr.r == 0.0 || built == ${Built.ground}) {
    bool beside = false;
    for (int i = 0; i < 4 && !u_far; i++) {
      vec2 at = mid + u_box * 0.5 * cornerOf(i);
      beside = beside || (up(u_built[classAt(at)]) && texelFetch(u_subAttr, subOf(at), 0).r > 0.0);
    }
    // A church's or a school's grounds are of its class: they are only ground, not a roof.
    vec4 fixture = texelFetch(u_fixtures, ivec2((mid + u_shift) / u_cell), 0);
    bool lamp = fixture.a > 0.0 && (int(fixture.g * 255.0 + 0.5) & 63) != ${FixturePart.shadow};
    if (!beside && (built == ${Built.ground} || lamp)) discard;
    uint die = cellHash(site()) & 15u;
    int bit = beside || die > 4u ? ${letter(' ')} : die > 1u ? ${letter('.')} : die > 0u ? ${letter(',')} : ${letter("'")};
    put(bit, seen.rgb / max(peakOf(seen.rgb), 0.02) * (0.3 + 0.25 * peakOf(seen.rgb)), seen);
    return;
  }
  vec4 paint = paintOf(sub, seen);
  ivec2 at = site();
  int code = int(attr.a * 255.0 + 0.5);
  bool near = metersAcross() < ${CLOSE};
  bool slab = built == ${Built.part} || slabAt(sub);
  vec3 ink;
  int thing = u_far ? 0 : standing(mid, sub, slab, ink);
  if (thing > 0) {
    put(thing, ink * u_air * paint.a, seen);
    return;
  }
  if (slab) {
    if (near) put(((at.x + at.y) & 1) == 0 ? ${letter('+')} : ${letter(' ')}, paint.rgb * paint.a * 0.42, seen);
    else put(u_far ? ${letter('#')} : ${letter('+')}, paint.rgb * paint.a * 0.6, seen);
    return;
  }
  // A ridge or a hip through this character: down its middle column if it lies, along its middle row
  // if it stands.
  for (int k = 0; k < 2 && near; k++) {
    bool lies = k == 0;
    bool before = true;
    for (int i = -1; i < 8; i++) {
      float far = (float(i) + 0.5) / 8.0;
      vec4 here = attrAt(mid + (lies ? vec2(0.0, far - 0.5) : vec2(far - 0.5, 0.0)) * u_box);
      vec2 dir = along(here);
      bool on = lineAt(here);
      if (on && !before && (abs(dir.x) >= abs(dir.y)) == lies) {
        float shift = 0.5 * dir.x / dir.y;
        put(stroke(dir, far, lies ? 1.0 : abs(floor(far + shift) - floor(far - shift))), mix(paint.rgb, vec3(1.0), 0.25) * paint.a, seen);
        return;
      }
      before = on;
    }
  }
  vec2 ridge = along(attr) * u_box;
  vec2 down = code == ${RoofCode.endPos} || code == ${RoofCode.endNeg} ? ridge : vec2(-ridge.y, ridge.x);
  float side = code == ${RoofCode.sideNeg} || code == ${RoofCode.endNeg} ? -1.0 : 1.0;
  float lit = dot(down, u_sun) * side;
  if (abs(lit) < 0.2) lit = 0.2 * side;
  bool sunny = lit > 0.0;
  // Sheets run down the slope, close together in the sun; from farther each side is one tone of its color.
  vec2 run = down / u_box;
  float lean = abs(run.y) / max(abs(run.x), 0.001);
  int glyph;
  if (!near) glyph = sunny || u_far ? ${letter('#')} : ${letter('=')};
  else if (lean < 0.62) glyph = sunny ? ${letter('=')} : ${letter('-')};
  else if (!sunny && ((lean < 2.4 ? at.x + at.y : at.x) & 1) == 1) glyph = ${letter(' ')};
  else glyph = lean > 2.4 ? ${letter('|')} : run.x * run.y > 0.0 ? ${letter('\\')} : ${letter('/')};
  float light = sunny ? 0.62 + 0.24 * lit : 0.46 + 0.1 * lit;
  put(glyph, paint.rgb * paint.a * light, seen);
}
`;

export const wallVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_who;   // a wall's ends, tile units, the building on its right; or a point
layout(location = 1) in vec4 a_more;  // a wall's height, m; or a point's class, height and shape
uniform sampler2D u_subClass;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform bool u_points;
uniform int u_marks[${MAX_CLASSES}];  // the large stamp at the middle of each class, from 1; -1: a dome
uniform vec4 u_place;                 // tile units to canvas px: scale, offset
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_perMeter;
flat out vec4 v_wall;                 // both ends, in characters
flat out float v_high;
flat out int v_mark;
${builtGlsl}
bool fits(vec2 middle, vec2 reach, float high) {
  for (int i = 0; i < 4; i++)
    if (!stands((middle + reach * cornerOf(i)) * u_box - u_offset, high)) return false;
  return true;
}
void main() {
  vec2 a = (a_who.xy * u_place.xy + u_place.zw + u_offset) / u_box;
  vec2 b = (a_who.zw * u_place.xy + u_place.zw + u_offset) / u_box;
  vec2 at = gl_VertexID == 0 ? a : b;
  v_mark = 0;
  v_high = a_more.x;
  gl_PointSize = 1.0;
  if (u_points) {
    int cls = int(a_more.x + 0.5);
    v_mark = u_marks[cls];
    v_high = a_more.y;
    at = a;
    if (v_mark < 0) {
      gl_PointSize = ceil(30.0 * u_perMeter / u_box.x);
      if (v_high < 2.4 || int(a_more.w + 0.5) == ${RoofShape.flat}) v_mark = 0;
    } else if (v_mark > 0) {
      gl_PointSize = 13.0;
      // Clear of the building's name, or else in its middle; the small one where the large won't fit.
      bool placed = false;
      if (cls == ${classId('monument')}) {
        placed = true;
        if (u_box.x / u_perMeter > 0.7) v_mark++;
      }
      for (int size = 0; size < 2 && !placed; size++) {
        vec2 reach = vec2(u_stamps[v_mark - 1 + size].yz) * 0.5 + vec2(0.5, 0.0);
        for (int i = 0; i < 4 && !placed; i++) {
          vec2 to = at + vec2(0.0, (reach.y + 1.5) * float(i == 0 ? -1 : i == 1 ? 1 : i == 2 ? 2 : 0));
          if (fits(to, reach, v_high)) {
            placed = true;
            at = to;
            v_mark += size;
          }
        }
      }
      if (!placed) v_mark = 0;
    }
    // A point off the screen isn't drawn, though some of what is round it may be on it.
    vec2 shown = clamp(at, vec2(0.0), u_slots);
    a = b = at;
    if (length(shown - at) < 0.5 * gl_PointSize) at = shown;
    if (v_mark == 0) at = vec2(-99.0) * u_slots;
  } else if (u_box.x / u_perMeter > ${CLOSE} && length(b - a) < 7.0) {
    // From farther only a large building has an outline; a house is what its roof is.
    at = a = b;
  } else if (abs(b.y - a.y) < 0.28 * abs(b.x - a.x)) {
    // A line on the top of a character is drawn at the foot of the one over it: none lies higher than '-'.
    a.y -= 0.22;
    b.y -= 0.22;
    at.y -= 0.22;
  }
  v_wall = vec4(a, b);
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const wallFragment = /* glsl */ `${drawingGlsl}
${cellHashGlsl}
${builtGlsl}
${paintGlsl}
flat in vec4 v_wall;
flat in float v_high;
flat in int v_mark;
uniform vec3 u_awnings[8];     // each shop's paint, and the pale one between its stripes
void main() {
  vec2 mid = middle();
  vec4 seen = sceneAt(mid, 2.5);
  if (sparked(seen)) discard;
  float light = mix(0.6, 1.0, smoothstep(0.06, 0.5, peakOf(seen.rgb)));
  if (v_mark > 0) {
    int glyph = stamped(v_mark - 1, ivec2(floor(gl_FragCoord.xy) - floor(v_wall.xy)));
    if (glyph == 0) discard;
    put(glyph == ${CLEAR} ? ${letter(' ')} : glyph, vec3(1.0, 0.96, 0.82) * u_air * light, seen);
    return;
  }
  if (v_mark < 0) {
    // A dome or a spire: rings round its top, the sun on one side of it.
    if (!stands(mid, v_high)) discard;
    vec4 paint = paintOf(subOf(mid), seen);
    vec2 out_ = (gl_FragCoord.xy - v_wall.xy) * u_box;
    float lit = dot(normalize(out_ + 0.01), u_sun);
    vec2 across = abs(out_.x) * u_box.y > abs(out_.y) * u_box.x ? vec2(u_box.x, 0.0) : vec2(0.0, u_box.y);
    float apart = max(1.7 * u_perMeter, 2.0 * u_box.y);
    float from = length(out_ - 0.5 * across) / apart, to = length(out_ + 0.5 * across) / apart;
    float ring = max(floor(from), floor(to));
    vec2 round_ = vec2(-out_.y, out_.x) / u_box;
    if (floor(gl_FragCoord.xy) == floor(v_wall.xy)) put(${letter('+')}, vec3(1.0, 0.95, 0.7) * u_air * paint.a, seen);
    else if (floor(from) != floor(to))
      put(stroke(round_, (ring - from) / (to - from), step(abs(round_.y), 2.2 * abs(round_.x))), paint.rgb * paint.a * (0.78 + 0.22 * lit), seen);
    else put(${letter(':')}, paint.rgb * paint.a * (0.42 + 0.26 * lit), seen);
    return;
  }
  vec2 span = v_wall.zw - v_wall.xy;
  bool lies = abs(span.x) >= abs(span.y);
  float t = lies ? (gl_FragCoord.x - v_wall.x) / span.x : (gl_FragCoord.y - v_wall.y) / span.y;
  vec2 on = v_wall.xy + span * clamp(t, 0.0, 1.0);
  vec2 along = normalize(span * u_box);
  vec2 inward = vec2(-along.y, along.x);
  bool level = abs(span.y) < 0.28 * abs(span.x);
  vec2 px = (on + vec2(0.0, level ? 0.22 : 0.0)) * u_box - u_offset;
  // Not under a crown or a taller roof.
  vec2 inside = px + inward * u_box.x * 0.45;
  if (!stands(inside, v_high)) discard;
  ivec2 past = subOf(px - inward * u_box.x * 0.6);
  int beyond = u_built[classOf(past)];
  if (up(beyond) && texelFetch(u_subAttr, past, 0).r * 255.0 > v_high + 0.6) discard;
  vec4 paint = paintOf(subOf(inside), seen);
  float lean = lies ? 0.0 : 0.5 * span.x / span.y;
  float turn = abs(floor(on.x + lean) - floor(on.x - lean));
  int glyph = level ? (fract(on.y) < 0.5 ? ${letter('-')} : ${letter('_')}) : stroke(span, fract(on.y), turn);
  bool sunny = dot(inward, u_sun) < 0.0;
  // A slab has a wall round it.
  if (slabAt(subOf(inside))) glyph = ${letter('#')};
  vec3 color = mix(paint.rgb, u_air, sunny ? 0.35 : 0.12) * paint.a * (sunny ? 1.0 : 0.85);
  // Windows light the wall under some of the eaves at night.
  uint h = cellHash(site() >> 1);
  if (u_night > 0.3 && (h & 7u) < 2u) color = mix(color, vec3(1.0, 0.78, 0.36), u_night);
  // A shop's awning hangs over the street before it, in its trade's stripes.
  int flags = int(texelFetch(u_subAttr, subOf(inside), 0).g * 255.0 + 0.5);
  if ((flags & ${Flags.frontage}) != 0 && metersAcross() < 0.85) {
    bool street = false;
    for (int i = 1; i < 5; i++) street = street || u_built[classAt(px - inward * float(i) * 1.6 * u_perMeter)] == ${Built.street};
    if (street) {
      ivec2 at = site();
      int trade = ((flags & ${Flags.frontageLow}) != 0 ? 2 : 0) + ((flags & ${Flags.frontageHigh}) != 0 ? 4 : 0);
      if (lies) glyph = inward.y < 0.0 ? ${letter('V')} : ${letter('^')};
      else glyph = inward.x < 0.0 ? ${letter('>')} : ${letter('<')};
      color = u_awnings[trade + ((lies ? at.x >> 1 : at.y) & 1)] * u_air * paint.a;
    }
  }
  put(glyph, color, seen);
}
`;
