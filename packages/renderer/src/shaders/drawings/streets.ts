/**
 * Streets and the ground between things as ASCII drawings (drawings/streets.ts):
 *
 * - `groundFragment` gives every character of open ground the pattern of what it is made of, and
 *   draws the kerbs as one line round all streets, from the distance in their strips (roads.ts).
 *   Grass, waves and mist go with the wind; rain splashes, and leaves puddles.
 * - `markFragment` draws what has a direction of its own, from the tiles' records: paint, crossings,
 *   sidewalks beside the streets, parking bays, tracks, fences and footpaths; and the small things
 *   that stand on the ground, each as a few characters of its own (drawings/furniture.ts).
 */
import { FITS } from '../../characters';
import { classId, MAX_CLASSES, PavingVariant } from '../../classes';
import { stampIndex } from '../../drawings/furniture';
import { SUB } from '../../glyphs/select';
import { FixturePart as Part } from '../../life/fixtures';
import { FLOOD, floodGlsl } from '../../life/flood';
import { HEAP, RAKE } from '../../life/sweep';
import { gustGlsl } from '../../life/gusts';
import { lampTintGlsl } from '../../life/lights';
import { mireGlsl } from '../../life/mire';
import { BANKS, mistGlsl } from '../../life/mist';
import { patchGlsl } from '../../life/patches';
import { PALAY_STRIP } from '../../life/palay';
import { DROPS, LEAPS, RINGS, ringGlsl } from '../../life/rings';
import {
  BankKind,
  BED_RISE_M,
  BROOK_GRAVEL,
  muddyGlsl,
  RiverPart,
  siltGlsl,
} from '../../life/river-look';
import { skyNoiseGlsl } from '../../life/sky';
import { DRIES, strawGlsl } from '../../life/year';
import { BAY } from '../../raster/lot-bays';
import { GRAY } from '../../pavement';
import { CellState } from '../../picking';
import { ROAD_CODE, RoadLine, RoadRank, RoadShape } from '../../raster/road-records';
import { SCENE } from '../../scene';
import { bandGlsl } from '../band';
import { packedGlsl } from '../packed';
import { asVec3, drawingGlsl, letters } from '../drawings';
import { BLOCK, housesAroundGlsl } from './blocks';
import { CONCRETE, concreteGlsl, jointGlsl } from './concrete';
import { dirtAtGlsl, dirtBandGlsl, dirtGlsl } from './dirt';
import { dustGlsl, weedDustGlsl } from './dust';
import { cellHashGlsl } from '../hash';
import { pavedGlsl, ROAD_LOOK, roadDistanceGlsl } from '../roads';
import { leaningGlsl, tiltGlsl } from '../tilt';
import { flagGlsl } from './flags';
import { is as quarterIs, quarterAtGlsl, quarterGlsl, Yard } from './quarters';
import { Side, SIDES, sidewalkGlsl, Walk } from './sidewalks';
import { shoreGlsl } from './shore';
import { soilGlsl } from './soil';
import { bladesGlsl } from './blades';
import { waterGlsl } from './wet';
import { miredGlsl, miryGlsl } from './mire';
import { mossGlsl } from './moss';
import { vineGlsl } from './vines';

/** What open ground is made of; 0 is left to the ground's own characters (shaders/ascii.ts). */
export const Ground = {
  none: 0,
  earth: 1,
  grass: 2,
  paving: 3,
  walk: 4,
  parking: 5,
  court: 6,
  street: 7,
  /** A building's class: its grounds are a yard, and the building itself is not ground. */
  yard: 8,
  water: 9,
  /** A small thing's own spot: what is beside it. */
  spot: 10,
  seat: 11,
  field: 12,
  /** A river's, out of the water. */
  bed: 13,
} as const;

/** What rain stands on, a bit each. */
const PAVED = [Ground.street, Ground.paving, Ground.yard, Ground.walk, Ground.parking].reduce(
  (bits, ground) => bits | (1 << ground),
  0,
);

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
/** From how much ground a character covers, m, a dirt road is a band of them, with no ruts in it. */
export const BAND = FITS.kerbs;
/**
 * How bright a small street's kerbs are, of any others', from there to so many m a character: they come
 * close together there, and many streets in full lines would be all that one sees.
 */
export const QUIET_KERBS = { to: 2, from: 0.8, least: 0.5 } as const;

/** How large the plates are that mud dries into, m. */
const PLATE = 2.4;

/** And those that old asphalt breaks into, m; or in characters, where those are larger. */
const CRACKS = { plate: 3, boxes: 6 } as const;

/** How much of the streets' paint is seen in the dark, of what else is. */
const PAINT_BY_NIGHT = 0.6;

/** How fast waves go, of a gust's speed, and the water in the streets, which houses shelter. */
const WAVES = 0.1;
const CREEP = 0.05;
/** From afar, where no wave is to be seen, the light on that: patches of some 22 m (life/sky.ts `wrap`). */
const GLINTS = { pace: 0.3, cells: 364 } as const;

/**
 * Water that stands in the streets after long rain (life/flood.ts), by how deep it is, m: what lies
 * flat on the ground is under it from `covers` on, and a kerb fades from the first to the last of
 * `kerb`. A street is a flooded line from afar from `line` on. As far as `shore` it is broken up, and
 * at `deep` it is at its darkest and calmest.
 */
export const UNDER = {
  covers: 0.05,
  kerb: [0.12, 0.36],
  line: 0.1,
  deep: 0.4,
  shore: 0.03,
} as const;
/** Mud in it, where it is shallow and deep, and the sky on it; and all of it from afar. */
export const MUD = {
  shallow: 'vec3(1.0, 0.8, 0.54)',
  deep: 'vec3(0.72, 0.56, 0.38)',
  sky: 'vec3(0.74, 0.82, 0.9)',
  line: 'vec3(1.0, 0.84, 0.62)',
} as const;
/** The hashes and the noise that all who ask for it need (agents.ts too), and where on the ground a place is. */
export const wetGlsl = /* glsl */ `
uniform vec2 u_meterOrigin;    // the cells' corner on the ground, m, and a cell's size
uniform vec2 u_meterStep;
${cellHashGlsl}
${skyNoiseGlsl}${floodGlsl}vec2 metersAt(vec2 at) { return u_meterOrigin + (at + u_shift) / u_cell * u_meterStep; }
`;

export const strokeGlsl = /* glsl */ `
// The character a line draws in this box, or -1: off is how far (px) the box's middle is past the
// line, along n across it. One to a row where it is steep, one to a column where it is flat, so it
// never breaks or doubles. A nearly flat one takes a row in three small steps, by where characters
// have their ink: high, in the middle, at the foot. One that leans more runs along the foot of a
// row, and a slant takes it to the next.
int stroke(float off, vec2 n) {
  vec2 s = n * u_box;
  bool steep = abs(s.x) >= abs(s.y);
  if (!steep) s = s.yx;
  float at = -off / s.x, lean = -s.y / s.x, slope = abs(lean);
  int slant = lean > 0.0 ? '\\' : '/';
  if (!steep && slope < 0.42) return at <= -0.39 || at > 0.61 ? -1 : at > 0.26 ? '_' : at > -0.1 ? '-' : '"';
  if (!steep) return at <= -0.5 * slope || at > 1.0 - 0.5 * slope ? -1 : at > 0.5 * slope ? '_' : slant;
  if (at <= -0.5 || at > 0.5) return -1;
  return slope < 0.55 && abs(at) + 0.5 * slope < 0.52 ? '|' : slant;
}
`;

/** So much brighter quiet ground is right under a lamp, and from how much light of the scene on, to where it is all of that. */
const QUIET = { lamps: 0.9, lit: [0.38, 0.75] } as const;

/** What both, and the fog's (fog.ts), read of the ground, and how they light what they draw. */
export const placeGlsl = /* glsl */ `
uniform sampler2D u_road;      // the streets' strips (shaders/roads.ts)
uniform sampler2D u_subAttr;
uniform float u_outside;
uniform float u_scale;
uniform int u_made[${MAX_CLASSES}];
uniform float u_lamps;         // 0-1: how far the streetlights are on
${roadDistanceGlsl}${pavedGlsl}
vec4 seen;
float light;
${strokeGlsl}vec4 strip(vec2 at) {
  vec2 all = u_size * ${SCENE}.0;
  return textureLod(u_road, vec2(at.x, all.y - at.y) / all, 0.0);
}
// How far inside a street, canvas px.
float inside(vec2 at) { return ${SCENE}.0 * unpackInside(strip(at).r); }
// The rank of the street here, -1 off it, how worn it is (pavement.ts), and 1 if it is of concrete.
vec3 asphaltAt(vec2 at) {
  ivec2 all = textureSize(u_road, 0), px = ivec2(at / ${SCENE}.0);
  return unpackPaved(texelFetch(u_road, clamp(ivec2(px.x, all.y - 1 - px.y), ivec2(0), all - 1), 0).a);
}
// How far that is short of plain gray, and how far past it, 0-1.
float youth(float wear) { return 1.0 - min(1.0, wear / ${float(GRAY)}); }
float oldness(float wear) { return max(0.0, (wear - ${float(GRAY)}) / ${float(1 - GRAY)}); }
int madeAt(vec2 at) {
  int made = u_made[classAt(at)];
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return made == ${Ground.yard} && texelFetch(u_subAttr, ivec2(sub), 0).r > 0.0 ? ${Ground.none} : made;
}
// Whether paving is poured concrete, as before a gas station.
bool pouredAt(vec2 at) {
  ivec2 sub = ivec2((at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0));
  return classAt(at) == ${classId('paving')} && int(texelFetch(u_subAttr, sub, 0).b * 255.0 + 0.5) == ${PavingVariant.concrete};
}
// What rain stands on: not the soil, which drinks it.
bool pavedAt(int made) { return ((${PAVED} >> made) & 1) == 1; }
void look(vec2 at) {
  seen = sceneAt(at, 1.5);
  if (sparked(seen)) discard;
  light = lightOf(seen.rgb);
}
// Quiet ground, which the moon lights too, and what stands out on it, in the light of the scene. Near a
// lamp it is brighter still, or its light would look the same from right under it to where it ends.
vec3 quiet(vec3 ink, float gain) { return moonlit(ink * (clamp(light * gain, 0.35, 1.2) + ${float(QUIET.lamps)} * u_lamps * smoothstep(${QUIET.lit.map(float).join()}, light)), light); }
vec3 clear(vec3 ink) { return ink * clamp(0.35 + light * 1.8, 0.45, 1.1); }
`;

/** The water in the streets, and the mud it leaves, over `placeGlsl`. */
export const floodedGlsl = /* glsl */ `${wetGlsl}${mireGlsl}// How deep the water stands here, m, d px inside a street or outside: the ground is higher there.
// Rivers and fields have their own.
float under = -1.0;            // how deep it would be on the street
float stood = -1.0;            // and how deep it was here at its highest
float floodOn(vec2 at, int made, float d) {
  if ((u_flood <= 0.0 && u_mire.x <= 0.0 && u_pondCount == 0) || (d <= 0.0 && (made == ${Ground.water} || made == ${Ground.field}))) return -1.0;
  vec2 deep = floodAt(metersAt(at));
  under = deep.x;
  // The strips know no farther than u_outside how far the street is.
  float kerb = made == ${Ground.street} ? 0.0 : clamp(-d / min(0.6 * u_perMeter, ${SCENE - 0.5} * u_outside), 0.0, 1.0);
  stood = deep.y - ${float(FLOOD.kerb)} * kerb;
  return under - ${float(FLOOD.kerb)} * kerb;
}
`;

/** What the cells show of the season and the harvest, over the ground and the fog. */
export const hungGlsl = /* glsl */ `
uniform sampler2D u_fixtures;  // what hangs over or lies on the ground (life/fixtures.ts)
uniform bool u_decked;         // the carnival is on a stage of its own (festive/fiesta.ts)
// The carnival and candles are drawn cell by cell, in their own colors; -1: none here.
int hung(vec2 at) {
  vec4 fixture = texelFetch(u_fixtures, ivec2((at + u_shift) / u_cell), 0);
  int part = int(fixture.g * 255.0 + 0.5) & 63;
  return fixture.a == 0.0 ? -1 :
    part == ${Part.candle} ? ''' :
    u_decked && part >= ${Part.carnivalRoof} && part <= ${Part.bumperMotion} ? -1 :
    part == ${Part.carnivalGround} ? '.' :
    part == ${Part.carnivalLight} || part == ${Part.festiveLight} ? '*' :
    part >= ${Part.carnivalRoof} && part <= ${Part.bumperMotion} ? '%' : -1;
}
`;

/**
 * What a traffic light throws on the ground round it by night (life/fixtures.ts `SIGNAL_POOL`): its
 * color, and in alpha how much of it is here. Every cell knows the light that has it.
 */
const signalPoolGlsl = /* glsl */ `
uniform sampler2D u_signalLight;
uniform vec3 u_signals[3];     // red, amber, green
uniform vec2 u_pool;           // how far it goes, and from how far ahead of the light, canvas px
vec4 poolAt(vec2 at) {
  vec2 cells = (at + u_shift) / u_cell;
  vec4 from = u_lamps > 0.0 ? texelFetch(u_signalLight, ivec2(cells), 0) : vec4(0.0);
  if (from.a == 0.0) return vec4(0.0);
  ivec2 source = ivec2(cells) + ivec2(from.rg * 255.0 + 0.5) - 128;
  vec4 head = texelFetch(u_fixtures, source, 0);
  int phase = int(head.b * 255.0 + 0.5);
  // Between two blinks of a broken one there is none.
  if ((int(head.g * 255.0 + 0.5) & 63) != ${Part.signal} || phase > 2) return vec4(0.0);
  float turn = from.b * 6.2586;
  vec2 way = vec2(cos(turn), sin(turn)), off = (cells - vec2(source) - 0.5) * u_cell;
  off -= way * clamp(dot(off, way), 0.0, u_pool.y);
  return vec4(u_signals[phase], u_lamps * head.a * (1.0 - smoothstep(0.15, 1.0, length(off) / u_pool.x)));
}
// The ground's own characters take on the color, and shine the more of it they have.
vec3 pooled(vec3 ink, vec4 pool) {
  return mix(ink, pool.rgb * max(max(ink.r, max(ink.g, ink.b)), sqrt(pool.a)), min(1.6 * pool.a, 0.95));
}
`;

export const groundFragment = letters(
  drawingGlsl +
    placeGlsl +
    floodedGlsl +
    hungGlsl +
    signalPoolGlsl +
    /* glsl */ `
uniform float u_time;
uniform float u_rain;          // 0-1: how hard it rains, and how wet the streets are
uniform float u_wet;
uniform float u_mirrors;       // 0-1: less where the lamps' light and the rain on the water are drawn over this (river/)
uniform bool u_fish;
uniform vec4 u_riverTone;      // what some of a river's water leans to at this time of the year, and how much
uniform vec3 u_ripples[4];     // the visitor's rings: where, in cells, and how old, s
${bandGlsl}${miryGlsl}${siltGlsl}${muddyGlsl}${strawGlsl}${patchGlsl}${gustGlsl}${ringGlsl}${waterGlsl}${mistGlsl(BANKS)}${dustGlsl}${dirtGlsl}${concreteGlsl}${weedDustGlsl}${soilGlsl}${quarterAtGlsl}${quarterGlsl}${sidewalkGlsl}${shoreGlsl(Ground.none)}${mossGlsl}${bladesGlsl}// Patches of ground a few characters wide, 0-1.
float drift(ivec2 at) {
  ivec2 whole = at >> ivec2(3, 2);
  vec2 part = vec2(at & ivec2(7, 3)) / vec2(8.0, 4.0);
  part *= part * (3.0 - 2.0 * part);
  vec4 near = vec4(cellHash(whole) & 255u, cellHash(whole + ivec2(1, 0)) & 255u,
    cellHash(whole + ivec2(0, 1)) & 255u, cellHash(whole + ivec2(1, 1)) & 255u) / 255.0;
  vec2 rows = mix(near.xz, near.yw, part.x);
  return mix(rows.x, rows.y, part.y);
}
// The ring over this character, if any: how far from its middle, and how wide it has opened.
vec3 opened = vec3(99.0);
void ring(vec2 away, float radius) {
  float far = length(away * vec2(1.0, ${float(RINGS.aspect)}));
  if (far < radius + 0.5 && (radius < 1.5 || far > radius - 0.5)) opened = vec3(away, radius);
}
// A river's or a pond's fish leaps, and leaves a ring; and rings follow the visitor's pointer.
int leaping(vec2 mid, ivec2 at) {
  for (int i = 0; i < 4; i++)
    if (u_ripples[i].z > 0.0) ring(floor((mid - u_ripples[i].xy * u_cell + u_shift) / u_box + 0.5), 0.3 + u_ripples[i].z * ${float(RINGS.pointer)});
  int cls = classAt(mid);
  if (!u_fish || (cls != ${classId('water_river')} && cls != ${classId('water_area')})) return -1;
  vec4 leap = leapAt(at);
  if (madeAt(mid - leap.xy * u_box) != ${Ground.water}) return -1;
  float since = leap.z - ${float(LEAPS.out)};
  if (since > 0.0 && since < ${float(LEAPS.ring)}) ring(leap.xy, since * ${float(RINGS.fish)});
  // From above: its tail, its back and its head.
  float ahead = leap.x * leap.w;
  return since > 0.0 || leap.y != 0.0 || abs(ahead) > 1.0 ? -1 : ahead < 0.0 ? '~' : ahead == 0.0 ? '0' : leap.w > 0.0 ? '>' : '<';
}
// Where on the water this is, which the wind carries in rows, each at a pace of its own.
ivec2 afloat(ivec2 at) {
  vec2 carried = u_gustOffset * ${WAVES} * u_perMeter / u_box;
  int row = at.y - int(floor(carried.y + float(cellHash(ivec2(at.x >> 4, 78)) & 255u) / 256.0));
  uint own = cellHash(ivec2(row, 77));
  float along = float(at.x) - carried.x * (0.7 + 0.2 * float(own & 3u)) + float((own >> 4) & 63u);
  return ivec2(int(floor(along)), row);
}
// Waves are short runs in those rows.
uint waveAt(ivec2 at) { return cellHash(ivec2(int(floor(float(at.x) / 5.0)), at.y)); }
float runAt(ivec2 at) { return float(waveAt(afloat(at)) & 255u) / 255.0; }
// And on that between the houses. It runs along its rows only: where a patch of it is so small, one
// that takes a step down would be seen to jump.
ivec2 adrift(ivec2 at) {
  vec2 carried = u_gustOffset * ${CREEP} * u_perMeter / u_box.x;
  uint own = cellHash(ivec2(at.y, 77));
  return ivec2(int(floor(float(at.x) - (carried.x - 0.5 * carried.y) * (0.7 + 0.2 * float(own & 3u)) + float((own >> 4) & 63u))), at.y);
}
// A flood so deep, m: muddy, and all of one piece, but broken up along its shore. The deeper the
// darker and the calmer, with the sky on some of its waves, and a leaf or a slipper here and there.
// Beside the street it is thinner, so that one still sees where the street is. -1: what is under it.
int muddy(float deep, bool street, bool band, ivec2 at, float dice, out vec3 ink) {
  ivec2 on = adrift(at);
  // By night there is no sky to light it, only lamps.
  vec3 lit = clamp(0.4 + 4.0 * light, 0.5, 1.2) * (!street ? 0.5 : band ? 1.25 : 1.0) * mix(vec3(1.0), vec3(0.62, 0.66, 0.8), u_lamps);
  uint wave = waveAt(on);
  float run = float(wave & 255u) / 255.0, calm = smoothstep(0.04, ${float(UNDER.deep)}, deep);
  ink = mix(${MUD.shallow}, ${MUD.deep}, calm) * lit * (0.8 + 0.4 * float((wave >> 8) & 255u) / 255.0);
  if (deep < ${float(UNDER.shore)}) return dice < 0.3 ? '-' : dice < 0.45 ? '.' : dice < 0.6 ? ''' : -1;
  uint bit = cellHash(on + ivec2(271, 828)) % 1400u;
  if (bit < 2u && u_box.x < 0.8 * u_perMeter) {
    ink = clear(bit == 0u ? vec3(0.45, 0.68, 0.22) : (wave & 1u) == 0u ? vec3(0.95, 0.4, 0.35) : vec3(0.8, 0.9, 1.0));
    return bit == 0u ? ',' : 'o';
  }
  if (run < 0.1) ink = ${MUD.sky} * lit;
  // A street that is only a few characters wide has none to spare.
  if (band && street) return '~';
  float full = street ? 0.95 - 0.15 * calm : band ? 0.16 : 0.32;
  // Roofs are full of dashes, so a street has few.
  return run < (street ? 0.8 : 0.5) * full ? '~' : run < full ? '-' : street || deep > 0.12 ? ' ' : -1;
}
// Whether this is a river's water, and not a pond's or the sea's (shaders/cell.ts).
bool riverAt(vec2 at) {
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return texelFetch(u_subClass, clamp(ivec2(sub), ivec2(0), textureSize(u_subClass, 0) - 1), 0).g > 0.5;
}
// Of the river's bed: how much sand is in it, and how far from the water it is, m.
vec2 bedAt(vec2 at) {
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  vec4 of = texelFetch(u_subAttr, clamp(ivec2(sub), ivec2(0), textureSize(u_subAttr, 0) - 1), 0);
  return vec2(of.b, of.a * ${float(BED_RISE_M)});
}
// What dries or wears out breaks into plates, so many meters across: the crack that is nearest, m, the
// way over it, and its own dice, 0-1.
vec4 crackAt(vec2 meters, float across) {
  vec2 from = meters / across, own = vec2(0.0), next = vec2(0.0);
  float near = 9.0, second = 9.0;
  uint a = 0u, b = 0u;
  for (int i = 0; i < 9; i++) {
    ivec2 plate = ivec2(floor(from)) + ivec2(i % 3, i / 3) - 1;
    uint h = cellHash(plate + 5000);
    vec2 to = vec2(plate) + 0.15 + 0.7 * vec2(h & 255u, (h >> 8) & 255u) / 255.0 - from;
    float far = dot(to, to);
    if (far < near) { second = near; next = own; b = a; near = far; own = to; a = h; }
    else if (far < second) { second = far; next = to; b = h; }
  }
  vec2 way = normalize(next - own);
  return vec4(dot(0.5 * (own + next), way) * across, way, float(((a ^ b) >> 7u) & 1023u) / 1023.0);
}
// A river's bed from above: sand in ripples or cracked mud, darker where it is still wet; the lines
// the falling water has left along it, small pools, and here and there a branch it brought.
int bedPart(vec2 mid, vec2 meters, float dice, float patchy, out vec3 ink) {
  vec2 bed = bedAt(mid);
  float sand = bed.x, away = bed.y, wide = u_box.x / u_perMeter;
  float dry = smoothstep(0.4, 3.0, away);
  ink = mix(vec3(0.68, 0.57, 0.46), vec3(0.94, 0.82, 0.59), sand) * (0.7 + 0.3 * dry);
  if (wide < 0.8) {
    ivec2 plot = ivec2(floor(meters / 14.0));
    uint h = cellHash(plot + 9000);
    if ((h & 3u) == 0u && away > 0.8) {
      float turn = float((h >> 8) & 255u) * 0.0123;
      vec2 along = vec2(cos(turn), sin(turn));
      vec2 off = meters - (vec2(plot) + 0.3 + 0.4 * vec2((h >> 16) & 255u, h >> 24) / 255.0) * 14.0;
      int branch = abs(dot(off, along)) < 0.8 + 0.4 * float((h >> 4) & 7u) ? stroke(dot(off, along.yx * vec2(-1.0, 1.0)) * u_perMeter, along.yx * vec2(-1.0, 1.0)) : -1;
      if (branch >= 0) {
        ink = vec3(0.8, 0.6, 0.42);
        return branch;
      }
    }
    float pool = puddleAt(meters, 1.0, 0.5);
    if (pool > 0.0 && away > 0.5) {
      ink = vec3(0.45, 0.62, 0.72);
      return pool < 0.03 ? '-' : '~';
    }
    vec2 r = vec2(1.5 * u_box.x, 0.0);
    vec2 up = vec2(bedAt(mid + r).y - bedAt(mid - r).y, bedAt(mid + r.yx).y - bedAt(mid - r.yx).y);
    // Each line at its own height; none at the foot of the bank, where the heights end.
    float line = floor(away / 2.6 + 0.5);
    if (dot(up, up) > 0.0 && line > 0.0 && away < ${float(BED_RISE_M - 0.5)} && patchy > 0.55) {
      int left = stroke((away - 2.6 * line) * u_perMeter, normalize(up));
      if (left >= 0) {
        ink *= 0.8;
        return left;
      }
    }
    if (sand < 0.4 && wide < 0.3 && away > 1.6 && patchy > 0.45) {
      vec4 crack = crackAt(meters, ${float(PLATE)});
      int part = stroke(crack.x * u_perMeter, crack.yz);
      if (part >= 0) {
        return part;
      }
    }
  }
  if (sand > 0.5) return dice < 0.34 ? '.' : dice < 0.56 ? ':' : dice < 0.62 ? ',' : dice < 0.66 ? ''' : dice > 0.985 ? 'o' : ' ';
  // Closer together from farther away, where it lies beside soil that looks much like it.
  dice *= 1.0 - 0.3 * smoothstep(0.3, 0.55, wide);
  return dice < 0.3 ? ':' : dice < 0.55 ? '.' : dice < 0.65 ? ';' : dice < 0.68 ? '%' : ' ';
}
// Whether there is water within a character or two.
bool ashore(vec2 at) {
  vec2 x = vec2(2.0 * u_box.x, 0.0), y = vec2(0.0, 1.4 * u_box.y);
  return madeAt(at + x) == ${Ground.water} || madeAt(at - x) == ${Ground.water} ||
    madeAt(at + y) == ${Ground.water} || madeAt(at - y) == ${Ground.water};
}
// Whether a lamp near by lies in the water here: broken into streaks, that shimmer in their turn.
bool mirrored(ivec2 at, float share) {
  float lamp = share * u_lamps * smoothstep(0.18, 0.4, light) * smoothstep(0.55, 1.2, seen.r / max(seen.b, 0.02));
  ivec2 streak = ivec2(at.x >> 1, at.y);
  int turn = int(floor(u_time * 0.6 + float(cellHash(streak) & 255u) / 256.0));
  return float(cellHash(streak + turn * ivec2(7919, 104729)) & 255u) / 255.0 < 0.7 * lamp;
}
// A film of water makes the ground darker, and takes its warmth; what has dried is pale beside it.
float fresh = 0.0;
vec3 wetted(vec3 ink, float damp) { return ink * (damp > 0.0 ? vec3(0.4, 0.5, 0.68) : vec3(1.0 + 0.45 * fresh)); }
void main() {
  vec2 mid = middle();
  int made = madeAt(mid);
  if (made == ${Ground.spot}) made = madeAt(mid + 1.4 * u_cell);
  // Before any character is left out, as nothing is known of the next one once that has gone: how
  // deep the water is, and how much deeper it was a character on.
  float d = inside(mid);
  vec2 meters = metersAt(mid);
  // A dirt road has no kerb, but weeds that come in over its edge.
  vec4 road = strip(mid);
  float dirt = dirtOf(road, mid), aside = dirt - d / u_perMeter;
  if (dirt > 0.0) d -= frayed(meters, dirt) * u_perMeter;
  if (dirt > 0.0 && d <= 0.0 && (made == ${Ground.street} || made == ${Ground.walk})) made = ${Ground.earth};
  // What people have made of the ground round their houses.
  int yard = ${Yard.wild};
  if (made == ${Ground.earth} && d <= 0.0 && dirt <= 0.0 && classAt(mid) != ${classId('rail')}) yard = yardAt(mid, meters);
  else if (made == ${Ground.paving} && d <= 0.0 && pouredAt(mid)) yard = ${Yard.slab};
  if (yard == ${Yard.lawn}) made = ${Ground.grass};
  if (yard == ${Yard.slab}) made = ${Ground.paving};
  float puddle = -1.0, flood = floodOn(mid, made, d);
  vec2 slope = vec2(dFdx(stood), dFdy(stood));
  int glyph = hung(mid);
  // What hangs in a crown shows between its leaves too.
  if (made == ${Ground.none} && glyph < 0) discard;
  look(mid);
  if (glyph >= 0) {
    vec3 own = sceneAt(mid, 0.0).rgb;
    put(glyph, own / max(max(own.r, max(own.g, own.b)), 0.3), seen);
    return;
  }
  if (d <= 0.0) askShore();
  vec4 pool = poolAt(mid);
  bool paved = d > 0.0 || pavedAt(made), small = u_box.x > ${float(BAND)} * u_perMeter;
  bool soil = made == ${Ground.earth} || made == ${Ground.spot};
  vec2 across = vec2(1.0, 0.0);
  float damp = 0.0;
  // Where the edge of a flood is broken up its puddles show too: they are there before it and after it.
  if (flood < ${float(UNDER.shore)} && u_wet > 0.0 && (paved || soil)) {
    vec2 water = waterAt(mid, meters, d);
    // Soil gets dark as well, but drinks what would stand on it.
    if (paved) puddle = water.x;
    damp = water.y;
    // What has dried is paler until all of it has; by night that hardly shows.
    if (damp == 0.0 && dirt == 0.0) fresh = min(1.0, 5.0 * soaking) * (1.0 - min(1.0, 10.0 * raining)) * (1.0 - 0.7 * u_lamps);
  }
  if (small && dirt > 0.0) {
    if (d > -0.2 * u_box.x && puddle <= 0.0 && flood <= 0.0) {
      float ranked = 0.76 + 0.14 * clamp(asphaltAt(mid).x, 0.0, 3.0);
      vec3 mud;
      int part = u_mire.x > 0.0 ? miryBand(stood, d, cellHash(site() + 311), mud) : -1;
      if (part >= 0) put(part, pooled(wetted(quiet(mud, 4.0) * ranked, 0.0), pool), seen);
      else {
        vec3 bare = dirtBand(site(), u_wet, dustLeft(mid).x);
        put(':', pooled(max(quiet(bare, 4.0), 0.34 * bare) * ranked, pool), seen);
      }
      return;
    }
  } else if (dirt == 0.0 && d > -1.5 * u_box.y) {
    vec2 r = vec2(0.6 * u_box.x, 0.0);
    vec2 n = vec2(inside(mid + r) - inside(mid - r), inside(mid + r.yx) - inside(mid - r.yx));
    n /= max(length(n), 0.001);
    across = n;
    glyph = stroke(d, n);
    if (glyph >= 0) {
      // Under water it is dimmer, but still says where the street is.
      float above = 1.0 - 0.55 * smoothstep(${UNDER.kerb.map(float).join(', ')}, under);
      // Between parking bays there is no kerb, but the end of their lines; and on a bridge it is
      // the railing that one is to see.
      vec2 out_ = mid - n * 1.4 * u_box;
      int beside = madeAt(out_);
      int walk = beside == ${Ground.walk} ? walkAt(out_) : ${Walk.path};
      bool loose = walk != ${Walk.mapped} && walk != ${Walk.deck} && sideOf(quarterAt(mid, meters), asphaltAt(mid + n * u_box).x > 1.5) >= ${Side.gravel};
      vec3 stone = quiet(vec3(0.9, 0.87, 0.8), 3.4);
      if (loose) {
        // Without a kerb it is where the asphalt breaks off into the gravel.
        uint chip = cellHash(site() + 1900) & 7u;
        if (chip > 4u) glyph = chip == 5u ? ';' : ':';
        stone *= vec3(0.88, 0.79, 0.62);
      } else stone = max(stone, 0.45);
      // Those of the main streets stand out from farther away; the others stay a thin edge.
      if (small && asphaltAt(mid + n * u_box).x >= ${RoadRank.mid}.0) stone = min(1.3 * stone, 1.0);
      else if (small) stone *= mix(${float(QUIET_KERBS.from)}, ${float(QUIET_KERBS.least)}, smoothstep(${float(BAND)}, ${float(QUIET_KERBS.to)}, u_box.x / u_perMeter));
      float green = u_moss > 0.0 && flood <= 0.0 && walk != ${Walk.deck} ? mossAt(mid, meters) : 0.0;
      if (green > 0.0) {
        uint tuft = cellHash(site() + 2900);
        float dice = float(tuft & 255u) / 256.0;
        if (dice < 0.4 * green) glyph = dice < 0.2 * green ? '%' : ';';
        stone = mix(stone, 1.25 * mossInk(float(tuft >> 8u & 255u) / 255.0), min(1.0, 1.3 * green));
      }
      put(glyph, pooled(stone * above * (beside == ${Ground.parking} || walk == ${Walk.deck} ? 0.6 : 1.0), pool), seen);
      return;
    }
  }
  ivec2 at = site();
  // The dawn's mist: only once here, for whatever is drawn below.
  int veil = u_mist > 0.0 && d <= 0.0 ? mistPart(at, mid, meters) : -1;
  // What is still a river's band keeps the characters that has (shaders/band.ts).
  if (d <= 0.0 && veil < 0 && made == ${Ground.water} && inBand(u_subClass, floor(gl_FragCoord.xy) * u_box - u_offset, float(cellHash(at) >> 24u) / 255.0)) discard;
  if (d <= 0.0 && (made == ${Ground.water} || (made == ${Ground.court} && flood <= 0.0))) {
    // Where it ends within the box is its shore, or a court's line; the way out of it is across that.
    vec2 past = vec2(0.0);
    bool bared = false;
    for (int i = 0; i < 12; i++) {
      float turn = float(i) * 0.5235988;
      vec2 way = vec2(cos(turn), sin(turn));
      int beside = madeAt(mid + way * u_box * 0.66);
      if (beside != made && beside != ${Ground.none}) past += way;
      bared = bared || beside == ${Ground.bed};
    }
    if (dot(past, past) > 1.0) {
      float lean = abs(past.y) / (abs(past.x) + 0.0001);
      // Mist over a shore only veils its line, or the water would lose its shape.
      float veiled = made == ${Ground.water} && veil >= 0 ? 0.8 * min(misted, 1.0) : 0.0;
      int line = lean < 0.45 ? '|' : lean > 2.6 ? (past.y > 0.0 ? '_' : '-') : past.x * past.y > 0.0 ? '/' : '\\';
      vec3 rim = vec3(0.85, 0.82, 0.7);
      // At its foot the bank says what it is made of; where the bed lies bare that is farther off.
      if (made == ${Ground.water} && !bared && bankOff < 5.0) line = shoreLine(site(), line, rim);
      put(line, mix(clear(rim), 0.8 * mistInk(), veiled), seen);
      return;
    }
  }
  uint hash = cellHash(at);
  float dice = float(hash & 1023u) / 1023.0, tone = 0.8 + 0.4 * float((hash >> 10) & 255u) / 255.0;
  bool odd = (at.y & 1) == 1;
  int stagger = at.x + (odd ? 2 : 0);
  float patchy = drift(at);
  vec3 own = seen.rgb / max(light, 0.02), ink;
  bool water = made == ${Ground.water} && d <= 0.0;
  bool blades = made == ${Ground.grass} || (soil && yard == ${Yard.wild} && (patchy > 0.56 || (dirt > 0.0 && dirtVerge(d / u_perMeter))));
  vec2 press = blades || water ? pressAt(mid, meters) : vec2(0.0);
  float push = length(press);
  // How dry the grass is here: least beside water.
  float dry = 0.0;
  if (u_straw > 0.0 && (blades || made == ${Ground.court})) {
    dry = strawOn(meters, soil ? ${float(DRIES.weeds)} : driesHow(classAt(mid)));
    if (dry > 0.0 && ashore(mid)) dry *= 0.3;
    // Somebody waters it.
    if (yard == ${Yard.lawn}) dry *= 0.5;
  }
  int fish = water ? leaping(mid, at) : -1;
  if (u_rain > 0.0) {
    float shower = showerAt(mid), rain = max(u_rain, shower) * open;
    light *= 1.0 - 0.25 * shower;
    if (water) rain *= u_mirrors;
    if (rain > 0.001 && (water || paved || flood > 0.0)) {
      // A drop opens its ring on water, and only splashes on a street.
      vec3 drop = dropAt(at, rain);
      if (drop.z < (water || puddle > 0.0 || flood > 0.0 ? ${DROPS.ring} : ${DROPS.splash})) ring(drop.xy, drop.z * ${float(RINGS.drop)});
    }
  }
  if (flood > 0.0) {
    bool street = d > 0.0 || made == ${Ground.street};
    glyph = muddy(flood, street, small && !(street && asphaltAt(mid).x >= ${RoadRank.mid}.0), at, dice, ink);
  } else glyph = -1;
  // Black is what stays clear: no sun makes its gaps fuller (sunshine.ts).
  if (glyph == ' ' && d <= 0.0) ink = vec3(0.0);
  // Under water there is no mud to be seen, but right at its edge, nor in a puddle until that has dried.
  if (glyph < 0 && puddle <= 0.0 && u_mire.x > 0.0 && flood < ${float(UNDER.shore)} && !(d <= 0.0 && made == ${Ground.water})) glyph = miry(stood, slope, d > 0.0 || made == ${Ground.street}, d, across, cellHash(at + 311), patchy, ink);
  vec3 slopeInk;
  int sloped = glyph < 0 && d <= 0.0 && dirt <= 0.0 && (made == ${Ground.grass} || soil) ? bankPart(at, patchy, slopeInk) : -1;
  bool covered = glyph >= 0 || puddle > 0.0;
  if (glyph >= 0) {
    blades = false;
    puddle = -1.0;
    damp = 0.0;
  } else if (puddle > 0.0) {
    glyph = puddle < 0.03 ? '-' : '~';
    ink = clear(dirt > 0.0 ? DIRT_WATER : vec3(0.45, 0.58, 0.7));
  } else if (dirt > 0.0 && d > 0.0) {
    vec2 dust = dustLeft(mid);
    vec2 r = vec2(0.6 * u_box.x, 0.0);
    vec2 n = vec2(inside(mid + r) - inside(mid - r), inside(mid + r.yx) - inside(mid - r.yx));
    glyph = dirtPart(at, meters, aside, d / u_perMeter, dirt, n / max(length(n), 0.001), max(u_wet, dust.y), dust.x, strawOn(meters, ${float(DRIES.weeds)}), ink);
    // The grass on it stays green.
    if (ink.r > ink.g) ink = mix(ink, soiled(ink, mid), 0.8);
    // By moonlight it is pale, but less than what is paved.
    ink = quiet(ink, mix(4.5, 2.6, u_lamps));
  } else if (d > 0.0 || made == ${Ground.street}) {
    // Asphalt is an even grain, so a street is a gray band; a lamp lights it up.
    float lit = clamp(light * 3.0, 0.3, mix(1.0, 2.2, u_lamps)) + 1.4 * pool.a;
    vec3 top = asphaltAt(mid);
    bool slabs = top.z > 0.5;
    glyph = dice < lit - 1.3 || (dice > 1.02 - 0.2 * patchy && !small) ? ':' : ((at.x + at.y) & 1) == 0 && (!small || dice > 0.6) ? '.' : dice < 0.06 ? ''' : ' ';
    float wear = top.y, young = youth(wear), old = slabs ? max(0.0, (wear - ${float(CONCRETE.cracks)}) / ${float(1 - CONCRETE.cracks)}) : oldness(wear);
    // New asphalt is black and smooth: fewer and darker grains, until the sun has bleached it.
    if (young > 0.0 && glyph != ':' && float(hash >> 20u & 255u) / 255.0 < 0.75 * young) glyph = ' ';
    // Old, it is pale and coarse.
    if (glyph == '.' && dice < 0.5 * old) glyph = ':';
    ink = moonlit(mix(mix(vec3(0.5, 0.55, 0.68), vec3(0.4, 0.42, 0.62), young), own, clamp(lit - 0.7, 0.2, 0.8)) * lit * (0.62 + 0.24 * patchy) * (1.0 - 0.45 * young), light);
    ink = mix(ink, dot(ink, vec3(0.34)) * vec3(1.14, 1.09, 1.0), old);
    if (slabs) {
      glyph = concretePart(at, wear, dice, patchy);
      // What nobody has driven on yet is pale all over.
      if (small && glyph == ':') glyph = ((at.x + at.y) & 1) == 0 ? (wear < 0.03 ? ':' : '.') : wear < 0.03 ? '.' : ' ';
      ink = moonlit(concreteInk(wear) * (wear < 0.03 ? 1.3 : 1.0) * (0.6 + 0.3 * lit) * (0.84 + 0.16 * patchy), light);
    }
    // Under water the grain is gone, but for a glint; where the tires have dried it, it is all there.
    if (damp > 0.0) glyph = slabs && dice < 0.75 ? '.' : dice < 0.3 ? '.' : dice > 0.96 ? ''' : ' ';
    // Under trees it lies there the longest, and has a little of the sky in it.
    if (damp > 0.0 && dice > 1.0 - 0.22 * min(1.0, 2.0 * shaded)) {
      glyph = dice > 0.95 ? '~' : '-';
      ink = 2.0 * clear(vec3(0.62, 0.7, 0.78));
    } else if (damp <= 0.0 && dice < fresh) glyph = dice < 0.6 * fresh ? ':' : glyph == ' ' ? '.' : glyph;
    if (old > 0.0) {
      // And it breaks, also under a film of water: a few cracks at first, that later run together.
      float across = ${float(CRACKS.plate)} * exp2(max(0.0, ceil(log2(${float(CRACKS.boxes)} * u_box.x / (${float(CRACKS.plate)} * u_perMeter)))));
      vec4 crack = crackAt(meters + 0.12 * across * sin(meters.yx * vec2(1.9, 2.3)), across);
      int part = crack.w < old * (0.55 + 0.6 * patchy) ? stroke(crack.x * u_perMeter, crack.yz) : -1;
      if (part >= 0) {
        glyph = part;
        ink *= vec3(0.62, 0.56, 0.52);
      }
    }
    ink = dirtCarried(ink, road, float(hash >> 22u & 255u) / 255.0);
  } else if (sloped >= 0) {
    glyph = sloped;
    ink = moonlit(clear(slopeInk) * tone, light);
    blades = bank == ${BankKind.grass};
    if (blades) ink = strawed(ink, 0.7 * dry);
  } else if (made == ${Ground.water}) {
    // Under a gust the waves crowd together, choppy and dark: a cat's paw.
    float run = runAt(at), rough = clamp(1.6 * push + 0.3 * (dice - 0.5), 0.0, 1.0);
    bool river = riverAt(mid), still = u_rivers && !river && classAt(mid) == ${classId('water_area')};
    // Mud from the mountain is thicker than water: it has no gaps, and an even color.
    vec2 mud = river ? mudHere() : vec2(0.0);
    bool thick = mud.r > 0.0;
    float turned = thick ? 0.95 : river && silty(at, u_riverTone.a) ? 0.85 : 0.0;
    vec3 turn = thick ? mudInk(mud) : u_riverTone.rgb;
    glyph = mud.g > 0.5 ? (dice < 0.5 ? 'o' : '~') : rough > 0.55 && dice < 0.5 ? '^' : run < 0.28 + rough + 0.4 * mud.r ? '~' : run < 0.75 || thick ? '-' : ' ';
    ink = mix(clear(mix(mix(vec3(0.2, 0.62, 1.0), own, 0.35), turn, turned)) * (glyph == '-' && !thick ? 0.7 : 1.1), mix(vec3(0.1, 0.45, 0.95), 0.75 * turn, turned), 0.6 * rough);
    // By day the open water has the sky in it, a piece in each wave, and at the bank whatever stands
    // there; a gust and the rain break that up.
    if (still) {
      // A pond only lies there: a glint in it here and there, that is another every few seconds.
      ivec2 run_ = ivec2(at.x >> 2, at.y);
      uint own_ = cellHash(run_), now_ = cellHash(run_ + int(floor(u_time * 0.22 + float(own_ & 255u) / 256.0)) * ivec2(7919, 104729));
      if (rough < 0.62) glyph = (now_ & 255u) < 34u ? '-' : (now_ & 255u) < 44u ? '=' : ' ';
      run = float((own_ >> 8) & 255u) / 255.0;
    }
    float sky = skyward() * (1.0 - u_lamps) * (1.0 - 0.8 * turned) * (1.0 - 0.6 * rough) * (still ? 0.75 : 0.6);
    if (sky > 0.0) ink = mix(ink, clear(skyHere(fract(run * 1.7 + 0.13 * float((hash >> 17) & 7u)))) * (glyph == '-' ? 0.85 : 1.05), sky);
    vec3 lies;
    float lain = lying(mid, lies) * (1.0 - 0.5 * rough) * (1.0 - 0.5 * u_rain) * (thick ? 0.55 : 1.0);
    // Its rim shimmers with the waves that carry it.
    if (lain > 0.12 + 0.75 * run) {
      ink = mix(ink * 0.55, clear(lies) * 1.3, 0.75);
      glyph = dice < 0.3 ? '~' : dice < 0.55 ? '-' : ' ';
    }
  } else if (made == ${Ground.walk}) {
    int walk = walkAt(mid);
    bool beside = walk == ${Walk.mapped} || walk == ${Walk.derived};
    int side = beside ? sideOf(quarterAt(mid, meters), true) : ${Side.same};
    // One that is on the map is there wherever it is.
    if (walk == ${Walk.mapped} && side >= ${Side.gravel}) side = ${Side.concrete};
    if (side == ${Side.same}) {
      glyph = ':';
      ink = quiet(vec3(0.78, 0.69, 0.55), 3.6) * (0.75 + 0.25 * tone);
    } else glyph = sidePart(side, meters, at, -d / u_perMeter, ink);
  } else if (yard == ${Yard.slab}) {
    glyph = slabPart(meters, at, dice, tone, ink);
  } else if (made == ${Ground.paving} || made == ${Ground.yard}) {
    // Laid in courses, while there is room for a stone or two; only their corners in a yard.
    bool laid = made == ${Ground.paving} && u_box.x < 1.3 * u_perMeter;
    glyph = stagger % 4 == 0 ? (laid ? '|' : ':') : laid ? '_' : (at.x & 1) == 0 ? '.' : ' ';
    ink = quiet(vec3(0.52, 0.43, 0.33), 3.8) * (0.7 + 0.4 * patchy) * tone;
  } else if (yard == ${Yard.lawn}) {
    glyph = lawnPart(meters, dice, tone, ink);
    if (dry > 0.6) glyph = withered(glyph, float(hash >> 20u & 255u) / 255.0);
    ink = strawed(ink, dry);
  } else if (made == ${Ground.grass}) {
    // Blades stand thick in the lush patches, and in bloom here and there.
    float lush = dice * (1.35 - 0.6 * patchy);
    glyph = lush < 0.16 ? '"' : lush < 0.3 ? ',' : lush < 0.44 ? ''' : lush < 0.55 ? ';' : lush < 0.63 ? 'v' : lush < 0.82 ? '.' : ' ';
    ink = quiet(mix(vec3(0.3, 0.42, 0.13), vec3(0.2, 0.58, 0.22), patchy), 6.5) * tone;
    if (u_box.x < 0.8 * u_perMeter && (hash >> 18) % 211u == 0u) {
      glyph = '*';
      ink = clear((hash >> 27) % 3u == 0u ? vec3(0.95, 0.55, 0.7) : (hash >> 27) % 3u == 1u ? vec3(0.95, 0.85, 0.35) : vec3(0.9));
      blades = false;
    } else if (dry > 0.0) {
      if (dry > 0.5) glyph = withered(glyph, float(hash >> 20u & 255u) / 255.0);
      ink = strawed(ink, dry);
    }
  } else if (made == ${Ground.field}) {
    // Rows of a crop, in the color of its stage.
    glyph = odd ? ' ' : (at.x & 1) == 1 ? '.' : dice < 0.7 ? 'i' : '"';
    ink = quiet(mix(vec3(0.6, 0.75, 0.25), own, 0.5), 4.0) * 0.75;
  } else if (made == ${Ground.bed}) {
    glyph = bedPart(mid, meters, dice, patchy, ink);
    ink = quiet(ink, 3.0) * (0.9 + 0.1 * tone);
  } else if (made == ${Ground.seat}) {
    glyph = '=';
    ink = quiet(vec3(0.8, 0.62, 0.4), 2.5);
  } else if (made == ${Ground.court}) {
    glyph = stagger % 4 == 0 ? '.' : ' ';
    ink = strawed(quiet(vec3(0.4, 0.6, 0.33), 5.0), dry);
  } else if (made == ${Ground.parking}) {
    glyph = ((at.x + at.y) & 1) == 0 ? '.' : ' ';
    ink = quiet(vec3(0.42, 0.44, 0.52), 6.0) * (0.75 + 0.3 * patchy);
  } else if (blades) {
    // Between the houses the weeds come up in patches, on trodden earth.
    glyph = dice < 0.2 ? ',' : dice < 0.38 ? '"' : dice < 0.52 ? ''' : dice < 0.58 ? ';' : dice < 0.75 ? '.' : ' ';
    if (dry > 0.5) glyph = withered(glyph, float(hash >> 20u & 255u) / 255.0);
    ink = strawed(quiet(vec3(0.3, 0.42, 0.16), 6.0) * tone, dry);
  } else if (yard == ${Yard.swept}) {
    glyph = sweptPart(meters, dice, tone, ink);
    ink = mix(ink, soiled(ink, mid), 0.35);
  } else if (yard == ${Yard.trodden}) {
    glyph = troddenPart(meters, dice, tone, ink);
    ink = mix(ink, soiled(ink, mid), 0.5);
  } else {
    glyph = dice < 0.4 ? '.' : dice < 0.52 ? ',' : dice < 0.6 ? ':' : dice < 0.615 ? 'o' : ' ';
    ink = quiet(mix(vec3(0.5, 0.38, 0.25), vec3(0.62, 0.49, 0.33), u_straw), 6.0) * tone * 0.85;
    ink = soiled(ink, mid);
  }
  if (u_moss > 0.0 && paved && dirt == 0.0 && !covered) {
    uint tuft = cellHash(at + 2900);
    if (float(tuft & 255u) / 256.0 < 0.85 * mossOn(mid, meters, d)) {
      glyph = mossPart(float(tuft >> 16u & 255u) / 255.0);
      ink = mossInk(float(tuft >> 8u & 255u) / 255.0);
      // Water only makes it darker: it keeps its green.
      if (damp > 0.0) ink *= 1.5;
    }
  }
  if (blades) ink = dustyWeed(ink, mid, float(hash >> 12u & 255u) / 255.0, tone);
  if (puddle <= 0.0 && (dirt == 0.0 || d <= 0.0)) ink = paved || damp == 0.0 ? wetted(ink, damp) : ink * vec3(0.6, 0.56, 0.6);
  // Mist lies on the water, and where it is thick some of it spills over the shore.
  if (veil >= 0 && !water) veil = misted < ${BANKS.spill[0]} || !ashore(mid) ? -1 : misted < ${BANKS.spill[1]} ? '.' : '-';
  if (veil >= 0) {
    glyph = veil;
    ink = mistInk() * (water ? 1.0 : 0.8);
    blades = false;
  }
  if (blades && glyph != ' ' && push > 0.05) {
    // Some stand stiffer than others, so a gust is bent blades among the upright, never a solid block.
    float soft = float(hash >> 22u & 255u) / 255.0;
    glyph = bent(glyph, press, 1.4 * soft * push / max(1.0, u_wind));
    ink *= 1.0 + 0.5 * min(push, 1.0);
  }
  if (u_lamps > 0.0 && water && mirrored(at, u_mirrors)) {
    glyph = dice < 0.5 ? '=' : dice < 0.7 ? '~' : '-';
    ink = vec3(1.0, 0.68, 0.28) * u_lamps * (veil < 0 ? 1.0 : 1.0 - 0.6 * min(misted, 1.0));
  }
  int part = fish < 0 ? ringPart(opened.xy, opened.z) : fish;
  if (part >= 0) {
    glyph = part;
    ink = clear(vec3(0.75, 0.88, 1.0)) * (fish < 0 ? 1.1 - 0.15 * opened.z : 1.2);
  }
  put(glyph, pooled(ink, pool), seen);
}
`,
);

/** What `markVertex` is given (`u_from`): road records and stamps, or a tile's lines or points. */
export const From = { records: 0, lines: 1, points: 2 } as const;
/** What a record becomes, after the road records' own shapes. */
export const Mark = {
  fence: 8,
  path: 9,
  stream: 10,
  arm: 11,
  stamp: 12,
  wire: 13,
  string: 14,
  /** A strip of palay on the roadside (life/gather.ts). */
  palay: 15,
  /** From a house to its street (raster/driveways.ts). */
  drive: 16,
} as const;
/** From here on a record's code is a mark's, with its shape in the high byte; a road's stays below. */
export const MARK_CODE = Mark.fence << 8;
/** What hangs from a string: the season's pennants, a feast's red and yellow, or bulbs. */
export const Hung = { pennants: 0, feast: 1, warm: 2, christmas: 3 } as const;
/**
 * What a stamp does with its looks (drawings/furniture.ts `LOOKS`): a flag takes the wind's, a
 * tree's lights run through them by night, and a star that hangs in the wind glows from one to the
 * next. A digit is the look its seed says, so many characters aside as it has `looks`. A fan goes
 * from one to the next day and night.
 */
export const Moves = { none: 0, flies: 1, runs: 2, glows: 3, counts: 4, spins: 5 } as const;

/** Up to how much ground a character covers, m, there is more to see of what stands than its light. */
export const NEAR = FITS.standing;
/** How high over the street wires and strings hang, m. */
const OVER = { wire: 8, string: 5 } as const;
/** From wheel to wheel on a drive, m. */
const TRACKS = 1.5;
/** From a track's middle to its rails, m. */
const GAUGE = 0.53;

/** Of a strip of palay (life/palay.ts), m: half its width, and how far from its middle anything of it is. */
const PALAY = { half: PALAY_STRIP.width / 2, reach: 3 } as const;
/**
 * A strip of palay from above: a carpet of grain that is raked in rows, freshest behind the rake; the
 * same drawn together from both ends into a heap; and the tarp that is pulled over that, with sacks
 * beside it at the end of the day. Its shape is that of life/gather.ts, by which the people move.
 */
const palayGlsl = /* glsl */ `
void mark(int glyph, vec3 ink);
// Whether this character is the one with a place in it, m from the strip's middle.
bool holds(float u, float v, float span, vec2 dir, vec2 n) {
  return from(v_ends.xy + dir * (0.5 * span + u * u_perMeter) + n * v * u_perMeter) == ivec2(0);
}
void palay(float x, float y, float span, vec2 dir, vec2 n, float pace, float next) {
  float far = span / u_perMeter, u = (x - 0.5 * span) / u_perMeter, v = y / u_perMeter;
  // How much ground a character covers across the strip, and along it, m.
  float row = pace / u_perMeter, col = next / u_perMeter;
  uint h = cellHash(site());
  float grain = float(h & 255u) / 255.0, speck = float(h >> 8u & 255u) / 255.0;
  float sweep = v_half.x, tarp = mod(v_half.y, 2.0), sacks = floor(v_half.y * 0.5), own = v_paint.x;
  float heap = max(${float(HEAP.least)}, ${float(HEAP.share)} * far), edge = mix(0.5 * far, heap, sweep);
  // How much what faces the upper left has of the light, on a heap.
  vec2 slope = n * v / ${float(HEAP.wide)} + dir * 0.6 * u / heap;
  float lit = clamp(0.5 - 0.5 * dot(slope, vec2(0.5, 0.85)), 0.0, 1.0);

  // The tarp, from the end it is pulled from up to its front.
  float side = own < 0.5 ? -1.0 : 1.0, ends = heap + ${float(HEAP.tarp)}, wide = ${float(HEAP.wide + HEAP.tarp)};
  float ahead = side * u, front = ends * (1.0 - 2.0 * tarp);
  for (float i = 0.0; i < sacks; i++) {
    float at = -0.8 * ends + i * max(1.2, 1.5 * col), beside = wide + max(0.8, 1.2 * row);
    ivec2 by = from(v_ends.xy + dir * (0.5 * span + at * u_perMeter) + n * beside * u_perMeter);
    if (by.y != 0 || abs(by.x) > (u_box.x < 0.6 * u_perMeter ? 1 : 0)) continue;
    mark(by.x < 0 ? '(' : by.x > 0 ? ')' : '8', clear(vec3(0.94, 0.9, 0.8) * (by.x == 0 ? 0.85 : 1.0)));
    return;
  }
  if (tarp > 0.0 && ahead >= front && ahead <= ends && abs(v) <= max(wide, 0.5 * row)) {
    vec2 up = v < 0.0 ? -n : n;
    int hem = stroke((abs(v) - wide + 0.5 * row) * u_perMeter, up);
    if (hem < 0) hem = stroke((ahead - ends + 0.5 * col) * u_perMeter, side * dir);
    if (hem < 0) hem = stroke((front + 0.5 * col - ahead) * u_perMeter, -side * dir);
    if (tarp >= 1.0)
      for (int i = 0; i < 6; i++)
        if (holds(float(i / 2 - 1) * 0.75 * ends, i % 2 == 0 ? 0.5 * row - wide : wide - 0.5 * row, span, dir, n)) {
          mark('o', clear(vec3(0.82, 0.8, 0.76)));
          return;
        }
    // Its folds run slantwise over the heap.
    vec2 crease = normalize(dir + 0.7 * n);
    float fold = (fract((u + 0.7 * v) / 1.9 + own) - 0.5) * 1.9 / length(vec2(1.0, 0.7));
    int line = hem < 0 ? stroke(fold * u_perMeter, crease) : hem;
    vec3 blue = mix(vec3(0.08, 0.24, 0.72), vec3(0.22, 0.52, 1.0), lit);
    mark(line >= 0 ? line : grain < 0.7 ? '#' : '%', clear(hem >= 0 ? vec3(0.5, 0.74, 1.0) : line >= 0 ? blue * 1.35 + 0.08 : blue));
    return;
  }

  // The rim wavers, and one end of the strip is thinner than the other.
  float along = own > 0.5 ? 0.5 + u / far : 0.5 - u / far;
  float wave = 0.2 * sin(1.1 * u + 40.0 * own) + 0.12 * sin(2.9 * u + 90.0 * own);
  float broad = mix(${float(PALAY.half)} + wave - 0.55 * smoothstep(0.6, 1.0, along), ${float(HEAP.wide)} + 0.4 * wave, sweep);
  float bend = clamp((edge + wave - abs(u)) / 1.5, 0.0, 1.0);
  broad = max(broad * sqrt(bend * (2.0 - bend)), 0.5 * row);
  // Stones along it, for whoever drives by; from far up they would take too much of it.
  if (sweep < 0.02 && row < 1.6) {
    float cell = floor(u / 6.0);
    uint dice = cellHash(ivec2(int(cell) + 512, int(own * 4096.0)));
    float at = (cell + 0.2 + 0.6 * float(dice & 255u) / 255.0) * 6.0;
    if (abs(at) < 0.5 * far - 1.0 && holds(at, (dice & 256u) == 0u ? -${float(PALAY.half)} : ${float(PALAY.half)} + 0.25, span, dir, n)) {
      mark((dice & 512u) == 0u ? 'o' : '0', clear(vec3(0.78, 0.76, 0.74)));
      return;
    }
  }
  if (bend <= 0.0 || abs(v) > broad + (grain - 0.6) * min(0.5, row)) {
    // A few grains stay behind where it lay.
    if (sweep <= 0.0 || abs(v) > ${float(PALAY.half)} || abs(u) > 0.5 * far || grain > 0.09) discard;
    mark(speck < 0.7 ? '.' : ''', quiet(vec3(0.85, 0.62, 0.24), 3.0) * 0.8);
    return;
  }

  // Rows along it, as the rake left them: crests of grain, and between them what its teeth drew,
  // crisp where it has just been and trodden later.
  float pitch = max(0.45, 2.0 * row), off = abs(fract(v / pitch) - 0.5);
  int groove = off > 0.25 ? stroke((fract(v / pitch + 0.5) - 0.5) * pitch * u_perMeter, n) : -1;
  float fresh = 0.0;
  if (v_paint.y >= 0.0) {
    float run = far - ${float(2 * RAKE.inset)}, leg = run / ${float(RAKE.speed)} + ${float(RAKE.turn)};
    float lane = v < ${float((RAKE.lanes[0] + RAKE.lanes[1]) / 2)} ? 0.0 : v < ${float((RAKE.lanes[1] + RAKE.lanes[2]) / 2)} ? 1.0 : 2.0;
    float into = clamp(u + 0.5 * far - ${float(RAKE.inset)}, 0.0, run);
    // The last time the rake came by here: every third leg, and there and back by turns.
    for (float i = lane - 6.0; i < 6.0; i += 3.0) {
      float since = v_paint.y - i * leg - ((mod(i, 2.0) > 0.5 ? run - into : into) + ${float(RAKE.behind)}) / ${float(RAKE.speed)};
      if (since >= 0.0) fresh = max(fresh, 1.0 - since / 30.0);
    }
  }
  float heaped = smoothstep(0.55, 1.0, sweep);
  // What the brooms push along stands in a bank.
  float bank = sweep > 0.0 && sweep < 1.0 ? (1.0 - smoothstep(0.3, 1.3, edge - abs(u))) : 0.0;
  vec3 deep = vec3(0.8, 0.52, 0.13), gold = vec3(1.0, 0.76, 0.24), pale = vec3(1.0, 0.92, 0.55);
  int glyph = grain < 0.55 ? '%' : grain < 0.75 ? '&' : grain < 0.9 ? '*' : ';';
  vec3 ink = mix(gold, pale, 0.45 * speck + 0.35 * fresh);
  if (off > 0.25) {
    // From farther up a character is as wide as a row or two: there it is grain in two golds.
    if (row > 0.95) glyph = grain < 0.45 ? '%' : grain < 0.8 ? '*' : '&';
    else glyph = groove >= 0 && speck < 0.35 + 0.65 * fresh ? groove : grain < 0.6 ? ':' : grain < 0.85 ? ';' : '*';
    ink = mix(deep, gold, 0.25 + 0.4 * speck);
  }
  if (max(heaped, bank) > 0.3 + 0.4 * speck) {
    glyph = grain < 0.5 ? '%' : grain < 0.75 ? '&' : grain < 0.9 ? '8' : ';';
    ink = mix(deep, pale, heaped > 0.5 ? 0.1 + 0.9 * lit * lit + 0.15 * speck : 0.5 + 0.4 * speck);
  }
  mark(glyph, clear(ink));
}
`;

/** What the weather gives the ground, all of it nothing on a fair day. */
export const WEATHER: Readonly<Record<string, string>> = {
  u_flood: '0.0',
  u_mire: 'vec2(0.0)',
  u_pondCount: '0',
  u_rain: '0.0',
  u_wet: '0.0',
  u_fronted: 'vec4(0.0)',
  u_showerCount: '0',
  u_muddy: 'false',
  u_mist: '0.0',
};

/**
 * The same ground without any weather, which takes a compiler half as long and less to draw: the map
 * has that first and on every fair day, and the whole one when it rains (drawings/streets.ts).
 */
export const fairGroundFragment = groundFragment.replace(
  /uniform (\w+) (u_\w+);/g,
  (uniform, type: string, name: string) =>
    name in WEATHER ? `const ${type} ${name} = ${WEATHER[name]};` : uniform,
);

export const markVertex = (stamps: number) => /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;   // tile units: from and to, or one point; a line's or a point's as shares (../packed.ts)
layout(location = 1) in vec4 a_shape;  // a road record's, a stamp's, or a line's or a point's class and variant
layout(location = 2) in vec3 a_paint;  // a road record's, or a stamp's seed, ${'`Moves`'} and how many looks; a string's seed, and whether it is out
uniform vec4 u_place;                  // tile units to canvas px: scale, offset
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_perMeter;
uniform float u_lamps;
uniform int u_from;
uniform vec3 u_places[${stamps}];              // the stamps at this size: columns, rows, first row
flat out ivec2 v_code;                 // its shape, and all of its code
flat out vec4 v_ends;                  // canvas px
flat out vec2 v_half;
flat out vec3 v_paint;
flat out ivec3 v_stamp;                // its first slot, and its first row of characters
out vec2 v_press;                      // the air on a string, from end to end of it
${packedGlsl}
${flagGlsl}
void main() {
  bool whole = u_from != ${From.records};
  vec4 ends = whole ? shorts(a_ends) : a_ends, form = whole ? bytes(a_shape) : a_shape;
  int code = int(form.z + 0.5), kind = int(form.x + 0.5), variant = int(form.w + 0.5);
  int shape = code & 7;
  if (u_from == ${From.lines})
    shape = kind == ${classId('barrier')} ? ${Mark.fence} : kind == ${classId('path')} ? ${Mark.path} : kind == ${classId('water_stream')} || (kind == ${classId('water_river')} && variant == ${RiverPart.brook}) ? ${Mark.stream} : ${RoadShape.corner};
  else if (u_from == ${From.points}) {
    // Statues are the first stamp, then the furniture by its variant, with gates in a gap of theirs.
    if (kind == ${classId('monument')}) variant = 0;
    else if (kind == ${classId('entrance')} || kind == ${classId('barrier')}) variant = 3;
    else if (kind != ${classId('furniture')} || variant == 0 || variant == 3) variant = 9;
    shape = variant < 7 ? ${Mark.stamp} : ${RoadShape.corner};
    kind = variant > 4 ? variant - 1 : variant;
  } else if (code >= ${MARK_CODE}) shape = code >> 8;
  vec2 a = ends.xy * u_place.xy + u_place.zw, b = ends.zw * u_place.xy + u_place.zw;
  gl_Position = vec4(-9.0, -9.0, 0.0, 1.0);
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  v_code = ivec2(shape, code);
  v_ends = vec4(a, b);
  v_half = shape == ${Mark.stamp} ? vec2(u_from == ${From.points} ? 0.0 : form.y) : form.xy * (shape > ${Mark.stamp} ? 1.0 : u_perMeter);
  v_paint = a_paint;
  v_stamp = ivec3(shape == ${Mark.stream} ? variant : 0, 0, 0);
  v_press = vec2(0.0);
  if (shape == ${RoadShape.corner} || (shape >= ${Mark.arm} && shape != ${Mark.stamp} && shape != ${Mark.palay} && u_box.x > ${float(NEAR)} * u_perMeter)) return;
  vec2 to;
  int moves = shape == ${Mark.stamp} ? int(a_paint.y + 0.5) : ${Moves.none}, look = 0;
  bool swings = moves == ${Moves.flies} || moves == ${Moves.glows} || (shape == ${Mark.string} && kind < ${Hung.warm});
  if (swings) v_press = airAt(mix(a, b, q.x));
  if (shape == ${Mark.stamp}) {
    // It stands on the middle of its last row; a tree, seen from above, is all round its own.
    vec3 size = u_places[kind];
    if (size.x == 0.0) return;
    vec2 first = floor((a + u_offset) / u_box) - vec2(floor(size.x * 0.5), kind == ${stampIndex('fir')} ? floor(size.y * 0.5) : size.y - 1.0);
    if (moves == ${Moves.flies}) look = flagLook(v_press, int(a_paint.x));
    else if (moves == ${Moves.counts}) {
      look = int(a_paint.x + 0.5);
      first.x += a_paint.z;
    } else if (moves != ${Moves.none}) v_half = vec2(u_lamps);
    if ((moves == ${Moves.runs} || moves == ${Moves.glows}) && u_lamps > 0.0)
      look = int(u_time * (moves == ${Moves.runs} ? 1.6 : 0.7) + 0.3 * a_paint.x) % int(a_paint.z + 0.5);
    // A star swings a character over at the crest of a gust.
    if (moves == ${Moves.glows} && abs(v_press.x) > 0.4) first.x += sign(v_press.x);
    v_stamp = ivec3(first, size.z + float(look) * size.y);
    to = first + q * size.xy;
  } else {
    float span = length(b - a), wide = 0.0, past = length(u_box);
    vec2 dir = span > 0.0 ? (b - a) / span : vec2(1.0, 0.0);
    if (shape <= ${RoadShape.arrow} || shape == ${RoadShape.hump}) wide = max(v_half.x, v_half.y);
    if (shape == ${Mark.palay}) wide = ${float(PALAY.reach)} * u_perMeter;
    if (shape == ${Mark.drive}) wide = v_half.x * u_perMeter;
    if (shape == ${RoadShape.rail}) wide = ${float(GAUGE)} * u_perMeter + past;
    wide += past;
    // Bays lie beside service streets, and a row may start behind the edge of one.
    if (shape == ${RoadShape.carriageway}) past = wide += (((code >> ${ROAD_CODE.rank}) & 3) == ${RoadRank.service} ? ${float(BAY.depth + BAY.beside)} : ${float(BAY.depth)}) * u_perMeter;
    vec2 p = a + dir * mix(-past, span + past, q.x) + vec2(-dir.y, dir.x) * mix(-wide, wide, q.y);
    to = (p + u_offset) / u_box;
  }
  gl_Position = vec4(to / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

export const markFragment = letters(
  drawingGlsl +
    placeGlsl +
    floodedGlsl +
    miredGlsl +
    'uniform sampler2D u_fixtures;' +
    signalPoolGlsl +
    tiltGlsl +
    leaningGlsl +
    /* glsl */ `
flat in ivec2 v_code;
flat in vec4 v_ends;
flat in vec2 v_half;
flat in vec3 v_paint;
flat in ivec3 v_stamp;
in vec2 v_press;
uniform float u_time;
uniform sampler2D u_stamps;    // color, and which character; past 128, its own light
uniform vec3 u_flags[3];       // the season's colors
uniform float u_river;         // how high the rivers stand, and the color of their water
uniform vec4 u_riverTone;
uniform float u_wet;           // how wet the streets are, 0-1
${siltGlsl}${muddyGlsl}${dirtAtGlsl}${dirtBandGlsl}${jointGlsl}${quarterAtGlsl}${sidewalkGlsl}${vineGlsl}
// How many characters from the one that point is in, to this one.
ivec2 from(vec2 at) { return ivec2(floor((middle() + u_offset) / u_box) - floor((at + u_offset) / u_box)); }
${palayGlsl}${lampTintGlsl}// What is drawn here, or -1. A compiler writes a function out wherever it is called: put, only once.
int drawn = -1;
vec3 inked = vec3(0.0);
// A gap that is left on purpose is black, or the flashlight would fill it with grain.
void mark(int glyph, vec3 ink) {
  drawn = glyph;
  inked = glyph == ' ' ? vec3(0.0) : ink;
}
// Whether a row of bays reaches this far past a kerb, m: where the lot starts behind that, so does the row.
bool bayed(vec2 at, vec2 up, float past) {
  if (past < ${float(BAY.depth)}) return true;
  return past < ${float(BAY.depth + BAY.beside)} && madeAt(at + up * (${float(BAY.beside)} - past) * u_perMeter) == ${Ground.parking} &&
    madeAt(at + up * (max(past - ${float(BAY.depth)}, 0.5) - past) * u_perMeter) != ${Ground.parking};
}
// From a house to the kerb: poured, or two tracks through what grows there.
void drive(float x, float y, float span, float d, int made, vec2 n, vec2 up, float pace) {
  if (x < 0.0 || x > span + pace || d > -0.4 * pace || made != ${Ground.earth}) discard;
  float wide = v_half.x * u_perMeter;
  uint hash = cellHash(site() + 2700);
  float dice = float(hash & 255u) / 255.0, tone = 0.8 + 0.4 * float(hash >> 8u & 255u) / 255.0;
  if (v_half.y > 0.5) {
    // Where there is no room for two of them, they are one.
    float apart = max(pace, ${float(TRACKS)} * u_perMeter);
    int track = stroke(3.0 * pace > 2.0 * apart ? y : abs(y) - 0.5 * apart, 3.0 * pace > 2.0 * apart ? n : up);
    if (track < 0) discard;
    mark(dice < 0.6 ? ':' : '.', quiet(vec3(0.72, 0.57, 0.4), 5.6) * tone);
    return;
  }
  int rim = stroke(abs(y) - wide + 0.5 * pace, up);
  if (abs(y) > wide) discard;
  if (rim >= 0 && 2.0 * wide > 3.5 * pace) mark(rim, quiet(vec3(0.8, 0.79, 0.74), 4.8));
  else mark(dice < 0.8 ? ':' : '.', quiet(vec3(0.74, 0.73, 0.69), 4.8) * tone);
}
void draw(vec2 mid) {
  int shape = v_code.x;
  if (shape == ${Mark.stamp}) {
    vec4 stamp = texelFetch(u_stamps, ivec2(gl_FragCoord.xy) - v_stamp.xy + ivec2(0, v_stamp.z), 0);
    int glyph = int(stamp.a * 255.0 + 0.5);
    if (glyph == 0) discard;
    if (glyph < 128) mark(glyph, clear(stamp.rgb));
    else {
      // A lamp that is broken, or blinks, leaves its street dark; one without power is dark itself.
      float on = v_half.x < 0.0 ? 0.0 : max(v_half.x, u_lamps * smoothstep(0.12, 0.35, light));
      // What moves or counts has numbers of its own there.
      vec3 shine = lampTint(stamp.rgb, v_paint.y == 0.0 ? int(v_paint.x) : 0);
      mark(glyph - 128, mix(clear(vec3(0.75)), shine, on));
    }
    return;
  }
  // Under roofs and trees there is nothing of the street to see.
  int made = madeAt(mid);
  if (made == ${Ground.none} && (shape < ${Mark.wire} || shape == ${Mark.palay} || v_half.y == 0.0)) discard;
  float d = inside(mid);
  // Nor is there of what is painted or lies on it, under water.
  if ((shape <= ${RoadShape.arrow} || shape == ${Mark.path} || shape == ${Mark.drive}) && floodOn(mid, made, d) > ${float(UNDER.covers)}) discard;
  // Mud covers it where it is thick.
  if (mired(stood, site())) discard;
  vec2 a = v_ends.xy, b = v_ends.zw;
  float span = length(b - a), meters = u_box.x / u_perMeter;
  vec2 dir = span > 0.0 ? (b - a) / span : vec2(1.0, 0.0), n = vec2(-dir.y, dir.x);
  float x = dot(mid - a, dir), y = dot(mid - a, n);
  // How far one step of a line across it, and along it, reaches: a column or a row.
  vec2 over = abs(n) * u_box, on = abs(dir) * u_box;
  bool steep = over.x >= over.y;
  float pace = max(over.x, over.y), next = max(on.x, on.y);
  float wide = mix(v_half.x, v_half.y, clamp(x / max(span, 1e-3), 0.0, 1.0));
  // Paint is whitest on new asphalt, and wears off with the street.
  vec3 top = asphaltAt(mid);
  float wear = top.y, old = oldness(wear);
  bool gone = old > 0.0 && float(cellHash(site() + 40) & 255u) / 255.0 < 0.7 * old - 0.12;
  // By night it is only bright in a light (headlights.ts).
  float dims = mix(1.0, ${float(PAINT_BY_NIGHT)}, u_lamps * (1.0 - smoothstep(0.1, 0.3, light)));
  float white = (1.0 + 0.2 * youth(wear) - 0.4 * old) * dims;
  vec3 paint = clear(vec3(0.92, 0.92, 0.88)) * white;
  bool along = x >= 0.0 && x < span;
  int line = along ? stroke(y, n) : -1;
  vec2 up = y < 0.0 ? -n : n;
  float side = length(vec2(x - clamp(x, 0.0, span), y)), s = v_paint.x * u_perMeter + x;
  int rank = (v_code.y >> ${ROAD_CODE.rank}) & 3, painting = (v_code.y >> ${ROAD_CODE.line}) & 3;
  bool street = shape == ${RoadShape.carriageway}, solid = painting == ${RoadLine.solid}, bars = shape == ${RoadShape.crosswalk};
  // The other line of a shape: of its bays or its lanes, its bars, its rails, or across it. Rails
  // are whole steps apart, so a tie always has the same room between them.
  float bay = ${float(BAY.width)} * u_perMeter, pitch = max(u_perMeter, (steep ? 2.0 : 1.0) * pace);
  // Its lanes are as many as the traffic keeps to, each way beside a solid line, and the paint
  // between two of them is the nearest there.
  int lanes = ((v_code.y >> ${ROAD_CODE.lanes}) & 7) + 1;
  float lane = (solid ? wide : 2.0 * wide) / float(lanes), across = solid ? abs(y) : y + wide;
  float off = across - clamp(floor(across / lane + 0.5), 1.0, max(1.0, float(lanes - 1))) * lane;
  float gauge = pace * max(floor(${float(GAUGE)} * u_perMeter / pace + 0.5), 1.0);
  bool beside = shape == ${RoadShape.rail} || (street && side <= wide);
  float step_ = bars ? pitch : bay;
  int other = stroke(
    beside ? (street ? off : abs(y) - gauge) : bars || street ? (fract((bars ? y : s) / step_) - 0.5) * step_ : x - 0.5 * span,
    street && beside && !solid ? n : beside ? up : bars ? n : dir);
  if (shape == ${Mark.palay}) {
    // It keeps off the kerb beside it, and off the water.
    if (d > -0.4 * pace || made == ${Ground.water}) discard;
    palay(x, y, span, dir, n, pace, next);
  } else if (shape == ${Mark.drive}) {
    drive(x, y, span, d, made, n, up, pace);
  } else if (street) {
    // A dirt road has nothing painted on it, laid into it or beside it.
    bool dirt = painting == ${RoadLine.dirt};
    if (2.0 * wide < (steep ? 1.8 : 1.4) * pace) {
      // An alley as narrow as a character is one line, which its next stretch carries on.
      if (!along || side > wide + 0.7 * pace || d > wide + 2.0) discard;
      mark(max(line, ' '), quiet(dirt ? dirtBand(site(), 0.0, 0.0) : vec3(0.62), 3.0));
      return;
    }
    if (dirt) discard;
    if (side > wide) {
      if (d > -0.75 * pace) discard;
      // Ground nothing is mapped on, right by a street, is its sidewalk, or its shoulder.
      if (rank > 0 && made == ${Ground.earth} && meters < ${float(BAND)} && side < wide + max(${float(Math.max(...SIDES))} * u_perMeter, 1.75 * pace)) {
        vec2 place = metersAt(mid);
        int laid = sideOf(quarterAt(mid, place), rank > ${RoadRank.minor});
        bool loose = laid >= ${Side.gravel};
        if (side >= wide + max(SIDES[laid] * u_perMeter, loose ? pace : 1.75 * pace)) discard;
        vec3 ink;
        int part = sidePart(laid, place, site(), (side - wide) / u_perMeter, ink);
        if (loose && part == ' ') discard;
        mark(part, ink);
      }
      // From where there is room for a car between two lines: a row is taller than a column is wide.
      else if (rank == 0 && made == ${Ground.parking} && along && bay > (steep ? 2.8 : 3.5) * next && bayed(mid, up, (side - wide) / u_perMeter))
        mark(other, paint * 0.6);
      else discard;
      return;
    }
    vec2 painted = v_paint.yz * u_perMeter;
    if (painting != ${RoadLine.none} && x >= painted.x && x <= painted.y && 2.0 * wide >= (steep ? 5.0 : 2.6) * pace) {
      float period = max(${float(ROAD_LOOK.dash[0] + ROAD_LOOK.dash[1])} * u_perMeter, 4.0 * next);
      if (!solid) line = -1;
      else if (line >= 0) paint = clear(vec3(0.95, 0.74, 0.2)) * white;
      if (line < 0 && lanes > 1 && fract(s / period) < 0.45 && (!solid || wide > 5.0 * pace)) {
        line = other;
        paint *= 0.8;
      }
      if (line >= 0) {
        if (gone) discard;
        mark(line, paint);
        return;
      }
    }
    if (top.z > 0.5 && along && meters < ${float(BAND)}) {
      // Its joints, across it and down the middle, but none where two streets cross.
      bool own = painted.y > painted.x ? x >= painted.x && x <= painted.y : true;
      int joint = own ? jointAt(s, next, dir) : -1;
      if (joint < 0 && own && 2.0 * wide > 5.0 * pace) joint = stroke(y, n);
      if (joint >= 0) {
        mark(joint, quiet(${asVec3(CONCRETE.joint)}, 3.0));
        return;
      }
    }
    if (rank == 0 || meters > 0.8 || !along) discard;
    // What lies in a street, by how far along it is: a manhole, grates at the kerbs, newer asphalt.
    vec3 iron = quiet(vec3(0.5, 0.52, 0.58), 3.0);
    float hole = floor(s / u_perMeter / 34.0), patch_ = floor(s / u_perMeter / 47.0);
    uint dice = cellHash(ivec2(int(hole), rank)), draw = cellHash(ivec2(int(patch_), 9 + rank));
    vec2 toHole = vec2((hole * 34.0 + 4.0 + float(dice & 15u) * 1.6) * u_perMeter - s + x, (float((dice >> 4) & 7u) / 7.0 - 0.5) * wide);
    ivec2 by = from(a + dir * toHole.x + n * toHole.y);
    if (by.y == 0 && abs(by.x) < (meters < 0.36 ? 2 : 1)) {
      mark(by.x < 0 ? '(' : by.x > 0 ? ')' : meters < 0.36 ? '=' : 'o', iron);
      return;
    }
    float drain = (floor(s / u_perMeter / 28.0) * 28.0 + (y < 0.0 ? 9.0 : 21.0)) * u_perMeter - s + x;
    by = from(a + dir * drain + up * (wide - 0.9 * pace));
    if (d < 2.0 * pace && by.y == 0 && by.x >= 0 && by.x < (meters < 0.36 ? 3 : 1)) {
      mark('#', iron * 0.7);
      return;
    }
    vec2 newer = vec2((patch_ * 47.0 + 14.0 + float(draw & 15u)) * u_perMeter - s, (float((draw >> 4) & 7u) / 7.0 - 0.5) * wide - y);
    if (top.z > 0.5 || wear < 0.35 || (draw >> 8 & 3u) == 0u || abs(newer.x) > (1.6 + float(draw >> 10 & 3u)) * u_perMeter || abs(newer.y) > 0.9 * u_perMeter) discard;
    // Under a film of water it is as dark as the rest, and comes out again as that dries.
    if (float(cellHash(site()) & 255u) < 512.0 * u_wet) discard;
    mark(':', quiet(vec3(0.3, 0.33, 0.42), 3.0) * 0.7);
  } else if (bars) {
    if (x < -0.3 * next || x > span + 0.3 * next || abs(y) > wide) discard;
    // Bars along the street, one to every other column, or to each row.
    int bar = steep || pitch > 1.7 * pace ? other : 0;
    if (gone && bar >= 0) discard;
    mark(bar < 0 ? ' ' : steep ? bar : '=', paint * (meters > 0.7 ? 0.7 : 0.9));
  } else if (shape == ${RoadShape.stop}) {
    if (abs(y) > wide || other < 0) discard;
    mark(steep ? '=' : '|', paint);
  } else if (shape == ${RoadShape.arrow}) {
    if (meters > ${float(FITS.arrows)}) discard;
    mark(from(b) == ivec2(0) ? (steep ? (dir.y < 0.0 ? '^' : 'v') : dir.x < 0.0 ? '<' : '>') : x < span - 0.5 * next ? line : -1, paint * 0.85);
  } else if (shape == ${RoadShape.hump}) {
    // A striped bar over its top, and marks up either side of it, the one toward the light brighter.
    float up_ = x - 0.5 * span;
    if (d < 0.0 || abs(y) > wide || (other < 0 && abs(up_) > 0.5 * span)) discard;
    bool odd = ((steep ? site().x : site().y) & 1) == 1;
    vec3 yellow = clear(vec3(1.0, 0.78, 0.16)) * white;
    vec2 to = up_ < 0.0 ? dir : -dir;
    if (other >= 0) mark('#', odd ? yellow : paint);
    else mark(!odd || gone ? ' ' : steep ? (to.y < 0.0 ? '^' : 'v') : to.x < 0.0 ? '<' : '>', yellow * (0.72 + 0.2 * dot(to, vec2(0.7))));
  } else if (shape == ${RoadShape.rail}) {
    vec3 steel = clear(vec3(0.75, 0.78, 0.85));
    ivec2 at = site();
    bool tie = steep ? meters > 0.4 || (at.y & 1) == 0 : at.x % 3 == 0;
    if (!along) discard;
    if (meters > 1.3) mark(line < 0 ? line : '#', steel * 0.8);
    else if (other >= 0) mark(other, steel);
    else mark(abs(y) > gauge ? -1 : !tie ? ' ' : steep ? '-' : '|', clear(vec3(0.62, 0.45, 0.3)));
  } else if (shape == ${Mark.fence}) {
    // A post every fifth step; vines hang over it, and here and there beside it.
    vec3 ink;
    uint hash = cellHash(site() + 61);
    int vine = line >= 0 || abs(y) < 1.4 * pace ? vineAt(metersAt(mid), line >= 0 ? 1.0 : 0.3) : 0;
    if (vine == 2 || (vine == 1 && line >= 0 && (hash >> 24u & 1u) == 0u)) {
      int part = vinePart(vine, hash, ink);
      mark(part, clear(ink));
    } else if (line >= 0) mark(fract(x * max(abs(dir.x) / u_box.x, abs(dir.y) / u_box.y) / 5.0) < 0.2 ? '+' : line, clear(vec3(0.66, 0.55, 0.4)));
    else discard;
  } else if (line < 0 || (shape == ${Mark.path} && dirtOf(strip(mid), mid) > 0.0 && d > -0.5 * pace)) discard;
  else if (shape == ${Mark.path}) mark(steep ? ':' : '.', quiet(vec3(0.72, 0.62, 0.48), 4.0));
  else if (shape == ${Mark.stream}) {
    // Any street goes over it.
    if (d > 0.0) discard;
    // A river that is only a line on the map runs between its gravel when it is low, and under the
    // streets that cross it. Where it stands at its banks it is water like any other, with no mark.
    bool river = v_stamp.x == ${RiverPart.brook};
    if (river && (u_river == 0.0 || d > 0.0 || made == ${Ground.street})) discard;
    if (river && float(cellHash(site()) & 255u) < -${float(BROOK_GRAVEL * 255)} * u_river) mark(':', quiet(vec3(0.82, 0.7, 0.52), 3.0));
    else {
      vec2 mud = mudHere();
      bool turned = mud.r > 0.0 || (river && silty(site(), u_riverTone.a));
      mark('~', clear(mix(vec3(0.3, 0.7, 0.95), mud.r > 0.0 ? mudInk(mud) : u_riverTone.rgb, turned ? 0.85 : 0.0)));
    }
  }
  else if (shape == ${Mark.wire}) {
    // A wire gives way to the kerb it crosses, and to one it runs beside.
    vec2 on_ = dir * 4.0 * u_box.x;
    float clear_ = abs(inside(mid + on_) - inside(mid - on_)) < 2.0 * u_box.x ? 3.0 : 0.8;
    mark(abs(d) < clear_ * u_box.x ? -1 : line, quiet(vec3(0.36, 0.37, 0.42), 3.0));
  }
  else if (shape == ${Mark.string}) {
    if (meters > ${float(BAND)}) discard;
    // Every second or third character of the string has something hanging from it.
    int at = steep ? site().y : site().x, hung = int(v_half.x + 0.5), each = steep || hung > ${Hung.pennants} || meters > 0.78 ? 2 : 3;
    int which = at / each + int(v_paint.x);
    bool bulb = hung >= ${Hung.warm};
    vec3 flag = hung == ${Hung.warm} ? vec3(1.0, 0.82, 0.5) : u_flags[hung == ${Hung.feast} ? which & 1 : which % 3];
    if (at % each != 0) mark(line, quiet(vec3(hung == ${Hung.feast} ? 0.24 : 0.5), 3.4));
    else if (bulb) {
      float lamps = u_lamps * (1.0 - v_paint.y);
      if (lamps > 0.0) {
        // By night the bulbs take their next color one after another, the way the string goes; those
        // of a single color pass a brighter light along.
        which = 3072 + ((steep ? dir.y : dir.x) < 0.0 ? -which : which);
        int beat = int(u_time * 2.0) - which;
        flag = hung == ${Hung.warm} ? flag * ((beat & 3) == 0 ? 1.2 : 0.7) : u_flags[(2 * which + (beat >> 2)) % 3];
      }
      mark('*', mix(clear(flag), flag, lamps));
    } else {
      // A gust that runs along the string leans the pennants over, the first and the last by turns.
      float lean = length(v_press);
      bool blown = lean > ((int(u_time * 3.0) + which & 1) == 0 ? 0.2 : 0.45);
      mark(meters > 0.78 ? '*' : !blown ? 'v' : v_press.x < 0.0 ? '/' : '\\', max(clear(flag), flag * (blown ? 1.0 : 0.7)));
    }
  } else mark(line, clear(vec3(0.6, 0.62, 0.68)));
}
void main() {
  vec2 mid = middle();
  // A house may lean over what stands in the street, less often over what hangs across it.
  if (behindHouse(ivec2(gl_FragCoord.xy), v_code.x == ${Mark.wire} ? raisedOf(${OVER.wire}.0) : v_code.x == ${Mark.string} ? raisedOf(${OVER.string}.0) : 0.0)) discard;
  look(mid);
  draw(mid);
  if (drawn < 0) discard;
  // What stands there or hangs over it keeps its own colors, and a gap stays black.
  put(drawn, drawn == ' ' || v_code.x >= ${Mark.arm} && v_code.x <= ${Mark.string} ? inked : pooled(inked, poolAt(mid)), seen);
}
`,
);

/**
 * Streets from afar (`isFar`): each a line a character wide down its middle, from its records.
 * `u_ranks` says which of them, from the least to the most.
 */
export const farVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;
layout(location = 1) in vec3 a_shape;
uniform vec4 u_place;                  // tile units to canvas px: scale, offset
uniform vec2 u_slots;
uniform vec2 u_box;
uniform vec2 u_offset;
uniform ivec2 u_ranks;
flat out vec4 v_ends;
flat out int v_rank;
flat out int v_dirt;
void main() {
  int code = int(a_shape.z + 0.5);
  v_rank = (code >> ${ROAD_CODE.rank}) & 3;
  v_dirt = int(((code >> ${ROAD_CODE.line}) & 3) == ${RoadLine.dirt});
  v_ends = a_ends * u_place.xyxy + u_place.zwzw;
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  vec2 beside = 1.5 * u_box;
  vec2 to = (mix(min(v_ends.xy, v_ends.zw) - beside, max(v_ends.xy, v_ends.zw) + beside, q) + u_offset) / u_box;
  bool drawn = (code & 7) == ${RoadShape.carriageway} && v_rank >= u_ranks.x && v_rank <= u_ranks.y;
  gl_Position = drawn ? vec4(to / u_slots * 2.0 - 1.0, 0.0, 1.0) : vec4(-9.0, -9.0, 0.0, 1.0);
}
`;
/** The colors of such streets, from the least to the most, for a character to say which it is of. */
export const FAR_INK = [
  [0.5, 0.55, 0.68],
  [0.9, 0.92, 1],
  [1, 0.8, 0.38],
] as const;
export const farFragment = letters(
  drawingGlsl +
    strokeGlsl +
    wetGlsl +
    quarterAtGlsl +
    housesAroundGlsl +
    /* glsl */ `
flat in vec4 v_ends;
flat in int v_rank;
flat in int v_dirt;
uniform sampler2D u_glyphs;
uniform vec2 u_gustOffset;
uniform float u_calm;          // 0-1: how far houses are blocks (drawings/blocks.ts), which run over the small streets
// Whether a small street has gone here: not in the country, where nothing takes its place unless
// houses crowd around it, nor one that was picked or is in focus.
bool gone(vec2 mid, vec2 meters, vec4 seen) {
  if (v_rank >= ${RoadRank.mid} || float(cellHash(site() + 377) & 255u) / 256.0 >= u_calm || (u_focus && seen.a > 0.4)) return false;
  int quarter = quarterAt(mid, meters);
  if ((quarter < 0 || quarter == ${quarterIs('country')}) && housesAround(mid) < ${float(BLOCK.crowded)}) return false;
  return (int(texelFetch(u_glyphs, ivec2((mid + u_shift) / u_cell), 0).b * 255.0 + 0.5) & 3) <= ${CellState.hover};
}
uniform float u_clears;        // 0-1: this only clears the ground beside a street, and how much of it
void main() {
  vec2 mid = middle(), way = v_ends.zw - v_ends.xy;
  float span = length(way);
  if (span < 0.01) discard;
  vec2 dir = way / span, n = vec2(-dir.y, dir.x), from = mid - v_ends.xy;
  // A line has one character to a row where it is steep, to a column where it is flat: the one whose
  // middle is on that part of the street.
  bool steep = abs(n.x) * u_box.x >= abs(n.y) * u_box.y;
  float t = steep ? from.y / way.y : from.x / way.x;
  if (!(t >= 0.0 && t < 1.0)) discard;
  float off = dot(from, n);
  int glyph = stroke(off, n);
  vec4 seen = sceneAt(mid, 2.0);
  // Under water it is three characters wide where it is steep, or it would be lost among the houses.
  bool wide = u_flood > 0.0 && steep && abs(off) < 1.5 * abs(n.x) * u_box.x;
  if (u_clears > 0.0) {
    float past = abs(off) / max(abs(n.x) * u_box.x, abs(n.y) * u_box.y);
    if (past > 1.5 || sparked(seen) || float(cellHash(site() + 612) & 255u) / 256.0 >= u_clears) discard;
    put(' ', vec3(0.0), seen);
    return;
  }
  if ((glyph < 0 && !wide) || sparked(seen)) discard;
  vec3 ink = v_rank == ${RoadRank.major} ? ${asVec3(FAR_INK[2])} : v_rank == ${RoadRank.mid} ? ${asVec3(FAR_INK[1])} : ${asVec3(FAR_INK[0])};
  if (v_dirt == 1) ink = vec3(0.72, 0.53, 0.34);
  vec2 meters = metersAt(mid);
  if (floodAt(meters).x > ${float(UNDER.line)}) {
    // It lies there in the light, which wanders over it with the wind.
    float sky = skyNoise(meters - u_gustOffset * ${GLINTS.pace}, ${GLINTS.cells}, 93u);
    glyph = sky > 0.36 ? '~' : '-';
    ink = ${MUD.line} * (0.62 + 0.55 * sky);
  } else if (glyph < 0 || gone(mid, meters, seen)) discard;
  put(glyph, ink * clamp(0.5 + 3.0 * lightOf(seen.rgb), 0.6, 1.0), seen);
}
`,
);
