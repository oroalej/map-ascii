/**
 * Trees from above in characters (drawings/trees.ts), one quad each over the picks, from shapes that
 * are painted once (drawings/foliage.ts). A tree is drawn from its trunk's own character outward, so
 * it keeps its characters through a pan. What grows low comes from the same program: stamps, and
 * rows of plants along walls. All of it bends under the same gusts (life/gusts.ts), which take a few
 * leaves along (`leafVertex`).
 *
 * A tree of a kind the city names (species.ts) goes through its year: its leaves turn into flowers,
 * whose petals lie about it, or change color, or drop and leave its boughs and gaps in which nothing
 * is drawn, so that the ground and whoever is on it show.
 */
import { MOST_TREE_SPECIES, utilitySeed } from '@atlas/shared';
import { FITS } from '../../characters';
import { classId, MAX_CLASSES } from '../../classes';
import { BLOSSOM, firstForm, FORMS, SORTS, stampOf, type Sort } from '../../drawings/foliage';
import { SUB } from '../../glyphs/select';
import { FixturePart } from '../../life/fixtures';
import { GUST, gustGlsl } from '../../life/gusts';
import { LampState, lightByte } from '../../life/lights';
import { patchGlsl } from '../../life/patches';
import { skyNoiseGlsl } from '../../life/sky';
import { woodsGlsl } from '../../life/woods';
import { DRIES, strawGlsl } from '../../life/year';
import { CellState } from '../../picking';
import { cutGlsl, FIRE_LIGHT } from '../../power/mark';
import { HEDGE } from '../../raster/tile-marks';
import { dyeGlsl, sproutGlsl } from '../../species';
import { drawingGlsl, letter } from '../drawings';
import { ambientGlsl, closedSkyGlsl } from '../glyph';
import { bandGlsl } from '../band';
import { PARTED } from '../cell';
import { cellHashGlsl } from '../hash';
import { leaningGlsl, tiltGlsl } from '../tilt';
import { BUSH, Grow, treePlaceGlsl } from '../trees';
import { crownDustFragment, crownDustVertex } from './dust';
import { CROWN } from './tilt';

/** How an instance is drawn. */
const Way = { leaves: 0, umbrella: 1, fronds: 2, bamboo: 3, small: 4, stamp: 5, row: 6 } as const;

/**
 * The kinds of crown: the city's looks (`TREE_LOOKS`) and then some more by the seed. The forms and
 * leaves (drawings/foliage.ts) of each, where between yellow-green and blue-green it is, and how much
 * of it is in flower.
 */
const KINDS = {
  dome: ['leaves', 'leafy', 0, 0.1, 0],
  umbrella: ['umbrella', 'umbrella', 2, 0.1, 0],
  tiered: ['leaves', 'leafy', 3, 0.8, 0.07],
  flowering: ['leaves', 'leafy', 0, 0.4, 0.8],
  palm: ['fronds', 'palm', 5, 0.3, 0],
  pine: ['fronds', 'pine', 5, 1, 0],
  round: ['leaves', 'leafy', 1, 0.55, 0],
  crinkled: ['leaves', 'leafy', 4, 0.35, 0],
  banana: ['fronds', 'banana', 5, 0.15, 0],
  bamboo: ['bamboo', 'bamboo', 5, 0.4, 0],
  // The old giants (`OLD_TREE_LOOKS`).
  grand: ['umbrella', 'grand', 6, 0.2, 0],
  dense: ['leaves', 'dense', 1, 0.9, 0],
  lofty: ['leaves', 'lofty', 3, 0.45, 0],
  // A wall of trees between fields: tall, dark and one like the other.
  wall: ['leaves', 'dense', 1, 0.9, 0],
} as const satisfies Record<string, readonly [keyof typeof Way, Sort, number, number, number]>;
const NAMES = Object.keys(KINDS) as (keyof typeof KINDS)[];
/**
 * How each kind gives way to the wind: how far it leans, m under a press of 1 (`pressAt`); how much of
 * that it follows late, or, below 0, how far it then springs back past its place; how much it flutters;
 * and how readily its leaves turn over.
 */
const SWAY: Record<keyof typeof KINDS | 'low', readonly [number, number, number, number]> = {
  dome: [1.9, -0.35, 0.08, 1],
  umbrella: [0.6, 0, 0, 1.3],
  tiered: [1.5, -0.35, 0.05, 0.9],
  flowering: [1.8, -0.35, 0.1, 0.8],
  palm: [2.6, 0.55, 0.25, 0.8],
  pine: [1, -0.4, 0, 0.7],
  round: [1.7, -0.3, 0.05, 1],
  crinkled: [1.8, -0.35, 0.1, 1],
  banana: [2, 0, 0.45, 1],
  bamboo: [8, 0.4, 0.1, 1],
  grand: [0.6, 0, 0, 1.2],
  dense: [0.5, -0.2, 0, 0.6],
  lofty: [1, -0.3, 0, 0.8],
  wall: [2.4, -0.35, 0.06, 1],
  low: [1.5, -0.3, 0.2, 1],
};
/** A clump of bamboo bends over as a whole, its foot staying where it is: up to how far its tips go, radii. */
const BENDS = 0.76;
const Is = Object.fromEntries(NAMES.map((kind, i) => [kind, i])) as Record<keyof typeof KINDS, number>; // prettier-ignore
/** What grows by itself on open ground, and by a house. */
export const WILD = ['grass', 'tuft', 'weed', 'tuft', 'shrub', 'bush', 'shrub', 'flowers', 'daisies', 'fern', 'taro', 'bush', 'weed', 'tuft', 'grass', 'fern']; // prettier-ignore
export const TENDED = ['pot', 'urn', 'pot', 'taro', 'flowers', 'pot', 'shrub', 'fern'];
/** What of the wild is grass, and dries with it (life/patches.ts): a bit each. */
const GRASSY = WILD.reduce((all, name, i) => all | +['grass', 'tuft', 'weed'].includes(name) << i, 0); // prettier-ignore

/** All that as `inkTreeVertex` reads it. */
export const kindUniforms = {
  u_kinds: Object.values(KINDS).flatMap(([way, sort, leaves]) => [Way[way], firstForm(sort), SORTS[sort], leaves]), // prettier-ignore
  u_hues: Object.values(KINDS).flatMap(([, , , hue, flowers]) => [hue, flowers]),
  u_low: [...WILD, ...TENDED].map((name) => stampOf(name)),
  u_sway: [...NAMES, 'low' as const].flatMap((kind) => SWAY[kind]),
};

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** So close to a trunk is the same one, canvas px. */
const PARTED_OFF = 2;
/**
 * What stays of a crown whose leaves are aside: of palms and bamboo, whose fronds and culms run out from
 * the trunk, only their tips, from so far out on, crown radii.
 */
const TIPS = { fronds: 0.62, bamboo: 0.72 } as const;

/** How many trees the visitor can shake at once. */
export const SHAKEN = 3;

/**
 * The boughs a small crown keeps when its leaves have dropped: lines of strokes out from its trunk,
 * evenly round it, each `wide` of the turn from one to the next. The ground shows between them.
 */
export const BOUGHS = { count: 5, wide: 0.3 } as const;

/**
 * How far a stamp (drawings/foliage.ts) reaches from its plant's own character, characters across and
 * down: a small crown's, by its size, and that of what grows low. A quad is no larger, since most of
 * it would be worked out for nothing.
 */
export const QUADS = {
  small: [
    [4.5, 2.5],
    [2.5, 1.5],
    [1.5, 1.5],
  ],
  low: 3.5,
} as const;

/** How bright a leaf still is a month after it came out, of 1. */
const LEAF_FADES = 0.55;
/** How many of a crown's leaves are new for each that was off: the old ones go when the new ones come. */
const LEAVES_CHANGE = 3;
/** How much of a crown in full flower is flowers: a few leaves show between them. */
const BLAZE = 0.93;
/** And how much of one whose pods are open is fluff: tufts along its bare boughs. */
const TUFTS = 0.22;
/** How thick an old giant's limbs are at its trunk, crown radii; toward their tips they thin out. */
const GIRTH = 0.065;
/** How far petals lie, crown radii, and at least characters past its rim. */
const SPILL = { radii: 1.9, least: 2.4 } as const;

/** What a tree's flowers are, by its hash, in a city that names no kinds. */
const petalGlsl = /* glsl */ `
vec3 petals(uint more) {
  uint petal = more >> 9u & 7u;
  return petal < 3u ? vec3(1.0, 0.34, 0.2) : petal < 5u ? vec3(1.0, 0.82, 0.25) : petal < 7u ? vec3(1.0, 0.42, 0.72) : vec3(0.8, 0.6, 1.0);
}`;

export const inkTreeVertex = /* glsl */ `${treePlaceGlsl}
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_time;
uniform vec3 u_noonLift;
uniform float u_daylight;
uniform float u_moon;
uniform bool u_litter;                 // what lies under the crowns, before them
uniform float u_petals;                // above 0: only the petals about them
uniform vec4 u_shed;                   // their leaves there instead, if x is above 0 (storm/carpet.ts)
uniform int u_stamp;                   // how small the stamps are: 0 to 2
uniform int u_over[${MAX_CLASSES}];
uniform ivec4 u_kinds[${NAMES.length}];           // each kind's way, first form, how many, leaves
uniform vec2 u_hues[${NAMES.length}];             // its hue, and how much of it is in flower
uniform int u_low[${WILD.length + TENDED.length}];              // the stamps of what grows wild, and by a house
uniform vec4 u_sway[${NAMES.length + 1}];             // how each kind gives way to the wind, and what grows low
uniform vec3 u_shaken[${SHAKEN}];             // where the visitor shakes a tree, canvas px, and how far it leans now, -1 to 1
uniform vec4 u_parted[${PARTED.all}];             // the trees whose leaves are aside (touch/parting.ts): the trunk, canvas px, and how far; or in a wood, below 0, what is under them
uniform float u_cloudCover;
flat out float v_parted;               // how many of its leaves are aside, 0-1
flat out vec2 v_trunk;                 // the character its crown is over; where a row starts, canvas px
flat out ivec2 v_rise;                 // by how many that is out of where it stands (tilt.ts)
flat out vec3 v_tree;                  // its radius, canvas px; height, m; how much of it is in flower, or, below 0, of its sunny side
flat out vec3 v_year;                  // its leaves that are on, those that have turned, and its petals on the ground
flat out vec3 v_turned;                // what they turn
flat out vec3 v_sprout;                // its leaves lately, and before that; the color of its new ones, 0xRRGGBB
flat out ivec4 v_form;                 // its way; its form or stamp; its leaves; its seed
flat out vec4 v_turn;                  // its form's turn; a row's direction, and length, canvas px
out vec2 v_lean;                       // how far the wind bends its rim, canvas px
out float v_stir;                      // how hard it blows through its leaves
flat out vec3 v_deep;                  // its color in the shade, between, and in the sun
flat out vec3 v_mid;
flat out vec3 v_lit;
flat out vec3 v_bloom;
float cloudShade = 1.0;
${tiltGlsl}
${closedSkyGlsl}
${skyNoiseGlsl}
${strawGlsl}
${patchGlsl}
${ambientGlsl}
${gustGlsl}
${petalGlsl}
${sproutGlsl}
${crownDustVertex}

void main() {
  Tree tree = placeTree();
  vec2 trunk = tree.trunk, heart, size;
  float radius = tree.radius, most = 2.0 * u_box.x; // the farthest it leans, canvas px
  float shaken = 0.0;
  bool grassy = false;
  uint more = cellHash(ivec2(tree.seed, ${BUSH.sort}u)), sort = more >> 24u;
  vec4 dice = vec4(uvec4(more, more >> 6u, more >> 12u, more >> 18u) & 63u) / 64.0;
  int kind = tree.look, way, form;
  vec4 now = treeNow(tree.kind, tree.seed);
  bool own = tree.kind >= 0, named = namesKinds() || own;
  float high = u_grow == ${Grow.mapped} ? a_tree.w : 0.0;
  // Fewer under some than under others, and few under a palm.
  if (u_shed.x > 0.0) now.w = u_shed.x * u_shed.x * now.y * (kind == ${Is.palm} ? 0.05 : 0.2 + 0.4 * dice.x);
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  v_rise = ivec2(0);
  v_parted = 0.0;
  if (u_grow == ${Grow.walls}) {
    // A row of plants along a wall that has a yard before it: the house is on its right.
    vec4 ends = recordOf();
    vec2 span = (ends.zw - ends.xy) * u_place.xy;
    float long_ = length(span);
    vec2 dir = span / max(long_, 0.001), out_ = vec2(dir.y, -dir.x);
    // The next tile has the same wall, and the same row along it.
    more = cellHash(ivec2(ends.zw - ends.xy));
    vec2 along = trunk + out_ * max(u_perMeter, 1.1 * dot(abs(out_), u_box)), mid = along + 0.5 * span;
    if (long_ < ${float(HEDGE.least)} * u_perMeter || (more & 255u) > ${HEDGE.share}u || wooded(mid + out_ * ${float(HEDGE.open)} * u_perMeter) == 0.0) return;
    v_trunk = along + dir * 0.6 * u_perMeter;
    v_turn = vec4(dir, long_ - 1.2 * u_perMeter, 0.0);
    way = ${Way.row};
    form = int(more >> 8u & 7u);
    kind = ${Is.crinkled};
    heart = (mid + u_offset) / u_box;
    size = 0.5 * abs(span) / u_box + 2.5;
  } else {
    if (radius <= 0.0) return;
    // A carpet of leaves goes leaf by leaf, to the last.
    if (u_petals > 0.0 && now.w < (u_shed.x > 0.0 ? 0.001 : 0.02)) return;
    v_trunk = floor((trunk + u_offset) / u_box);
    heart = v_trunk + 0.5;
    // The cells' crown, which was clicked, bulges a little past its circle.
    for (int i = 0; i < ${SHAKEN}; i++)
      if (distance(u_shaken[i].xy, trunk) < 1.2 * radius) shaken += u_shaken[i].z;
    float wide = radius / u_box.x;     // characters from its trunk to its rim
    size = 1.15 * radius / u_box + 2.0;
    // A crown of one character stays in it.
    if (u_grow != ${Grow.bushes}) most = wide < 0.9 ? 0.0 : 0.55 * radius;
    if (u_grow == ${Grow.bushes}) {
      // By a house it is tended, and in pots; elsewhere it comes up by itself.
      vec2 e = vec2(${BUSH.house.join()}) * u_perMeter;
      bool house = u_over[groundAt(trunk + e)] == 1 || u_over[groundAt(trunk - e)] == 1;
      int one = int(sort & 15u);
      grassy = !(house && one < ${TENDED.length}) && (${GRASSY} >> one & 1) == 1;
      way = ${Way.stamp};
      form = u_low[house && one < ${TENDED.length} ? one + ${WILD.length} : one] + u_stamp;
      size = vec2(${QUADS.low});
      kind = ${Is.crinkled};
    } else {
      // Woods are mostly round crowns: they are close enough together to be read as one.
      if (u_grow == ${Grow.woods} && kind != ${Is.palm} && (more & 3u) != 0u) kind = ${Is.dome};
      if (tree.wall) kind = ${Is.wall};
      if (kind == ${Is.dome} && sort > 110u) kind = sort < 185u ? ${Is.round} : ${Is.crinkled};
      // Some of no kind are bananas and bamboo: all that are left of a look the city has kinds of,
      // but none that the map calls a broadleaf.
      bool mapped = u_grow == ${Grow.mapped}, stray = !own && !(mapped && a_kind.y > 0.5), rest = false;
      for (int i = 0; mapped && i < ${MOST_TREE_SPECIES}; i++) rest = rest || int(u_species[i].x) == tree.look;
      if (kind == ${Is.tiered} && stray && (rest || sort < 110u) && radius < 3.6 * u_perMeter) kind = ${Is.banana};
      if (kind == ${Is.umbrella} && stray && (rest || sort < 50u)) kind = ${Is.bamboo};
      // Those have the year of the bamboo along the rivers.
      for (int i = 0; kind == ${Is.bamboo} && !own && i < ${MOST_TREE_SPECIES}; i++)
        if (int(u_species[i].x) == kind) {
          tree.kind = i;
          own = true;
          now = treeNow(i, tree.seed);
        }
      ivec4 is = u_kinds[kind];
      way = is.x;
      form = is.y + int(dice.y * float(is.z));
      bool palm = kind == ${Is.palm};
      if (way == ${Way.umbrella} && wide < 5.5) way = ${Way.leaves};
      bool cane = kind == ${Is.bamboo};
      if (cane) most = ${float(BENDS)} * radius;
      if (wide < (palm || cane ? 4.0 : way == ${Way.leaves} ? 3.4 : 0.0)) {
        // Too few characters for a form.
        int small = wide < (palm ? 1.7 : 1.5) ? 2 : wide < (palm ? 2.8 : 2.4) ? 1 : 0;
        way = ${Way.small};
        form = ${stampOf('crown0')} + small + 3 * int(cane ? 7.0 + 2.0 * dice.y : palm ? 4.0 + 3.0 * dice.y : 4.0 * dice.y);
        v_trunk.y += float(2 - small);
        size = wide < 0.9 ? vec2(0.5) : vec2[](${QUADS.small.map((half) => `vec2(${half.join()})`).join()})[small];
      }
      // Only what has a crown of leaves with a form has anything under it.
      if (u_litter && way > ${Way.umbrella}) return;
    }
    float turn = dice.z * 6.2832;
    v_turn = vec4(cos(turn), sin(turn), -sin(turn), cos(turn));
  }
  // Yellow-green in the sun and blue-green in the shade; some trees olive, some fresh, some dark.
  vec2 looks = u_hues[kind];
  float hue = clamp(looks.x + 0.7 * dice.w - 0.28, 0.0, 1.0), full = (0.82 + 0.3 * dice.x) * (kind == ${Is.dense} || kind == ${Is.wall} ? 0.72 : 1.0);
  // Under a closed sky it is dimmer; a cloud's own shadow comes over it later (clouds.ts).
  cloudShade = closedSky();
  vec3 day = daylit(vec3(0.7)) / 0.7;
  v_lit = mix(vec3(0.94, 0.95, 0.42), vec3(0.66, 0.95, 0.56), hue) * (0.5 + 0.5 * full) * day;
  v_mid = mix(vec3(0.5, 0.74, 0.2), vec3(0.24, 0.72, 0.42), hue) * full * day;
  v_deep = mix(vec3(0.16, 0.45, 0.22), vec3(0.06, 0.42, 0.42), hue) * full * day;
  v_bloom = (own ? dyeOf(u_dyes[tree.kind].x) : petals(more)) * day;
  v_turned = own ? dyeOf(u_dyes[tree.kind].y) * day : v_mid;
  v_year = now.yzw;
  uvec3 young = uvec3(min((own ? dyeOf(u_sprouts[tree.kind].z) : vec3(0.0)) * day, 1.0) * 255.0);
  v_sprout = vec3(leavesPast(tree.kind, tree.seed), float(young.r << 16u | young.g << 8u | young.b));
  v_dust = u_litter ? vec4(0.0) : dustyPlace(heart * u_box - u_offset, a_kind.y, day);
  if (grassy) {
    float dry = 0.9 * strawOn(u_meterOrigin + (trunk + u_shift) / u_cell * u_meterStep, ${float(DRIES.weeds)});
    v_lit = strawed(v_lit * (1.0 - 0.3 * dry), dry);
    v_mid = strawed(v_mid * (1.0 - 0.3 * dry), dry);
    v_deep = strawed(v_deep * (1.0 - 0.3 * dry), dry);
  }
  // Trees of a grove share their low dice.
  v_form = ivec4(way, form, u_kinds[kind].w, int(more & 4095u));
  // Flowers on bare boughs leave gaps.
  v_tree = vec3(radius, high, named ? now.x * (fluffy(tree.kind) ? ${TUFTS} : mix(0.72, ${BLAZE}, now.y)) : -looks.y);
  // From afar it leans by a character that is more ground than that.
  vec4 sway = u_sway[u_grow >= ${Grow.bushes} ? ${NAMES.length} : kind];
  float give = sway.x * max(u_perMeter, 0.9 * u_box.x);
  if (u_litter) size *= 1.35;
  if (u_petals > 0.0) {
    // Leaves lie on the side to which the wind blows.
    heart += 0.45 * radius * u_shed.zw / u_box;
    v_trunk = heart - 0.5;
    if (u_shed.x > 0.0) v_bloom = mix(vec3(0.72, 0.45, 0.2), vec3(0.88, 0.66, 0.24), dice.w) * day;
    size = max(${float(SPILL.radii)} * radius, radius + ${float(SPILL.least)} * u_box.x) / u_box + 1.0;
    most = 0.0;
  }
  // A shaken one swings by a character or more, however little it gives way to the wind.
  float swing = shaken * max(0.6 * give, 1.4 * u_box.x);
  size += min(most, 1.5 * give * (u_wind + u_stir.z) + abs(swing)) * 1.4 / u_box;
  vec2 low = heart - size, top = heart + size;
  if (u_tilt.z > 0.0 && u_grow < ${Grow.bushes} && !u_litter && u_petals <= 0.0) {
    // A tree leans whole, over its trunk. The height of those in a wood is a guess, by their crowns.
    if (high == 0.0) v_tree.y = high = clamp(2.4 * radius / u_perMeter, 4.0, 12.0);
    v_rise = liftAt(trunk, raisedTree(high * ${CROWN}));
    vec2 rise = vec2(v_rise);
    v_trunk += rise;
    heart += rise;
    low += max(rise, 0.0) * float(radius < 0.9 * u_box.x) + min(rise, 0.0);
    top += min(rise, 0.0) * float(radius < 0.9 * u_box.x) + max(rise, 0.0);
  }
  if (u_grow < ${Grow.bushes} && u_petals <= 0.0)
    for (int i = 0; i < ${PARTED.all}; i++) {
      bool wood = u_parted[i].z < 0.0;
      if (wood == (u_grow == ${Grow.woods}) && distance(u_parted[i].xy, wood ? trunk + vec2(v_rise) * u_box : trunk) < (wood ? radius : ${float(PARTED_OFF)})) v_parted = max(v_parted, abs(u_parted[i].z));
    }
  vec2 at = mix(low, top, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  // The air at each corner, so that a gust runs through a crown as it does through a park; and as it
  // was there a moment ago, when it was farther upwind.
  vec2 stands = heart * u_box - u_offset;
  vec2 ground = u_meterOrigin + (at * u_box - u_offset + u_shift) / u_cell * u_meterStep;
  vec2 press = pressAt(stands, ground);
  vec2 late = u_wind > 0.0 ? u_wind * gustOver(ground + u_windDir * u_wind * ${float(GUST.speed * 0.8)}) * u_windDir : vec2(0.0);
  vec2 lean = give * (sway.y > 0.0 ? mix(press, late, sway.y) : press + sway.y * late) * (1.0 + sway.z * sin(u_time * 4.0 + dice.x * 40.0));
  lean.x += swing;
  v_lean = lean * min(1.0, most / max(length(lean), 0.001));
  v_stir = length(press) * sway.w + 0.6 * abs(shaken);
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** Lets a shader name its characters as C does, by a letter between quotes. */
const lettered = (glsl: string) =>
  glsl.replace(/'(.)'/g, (_, character: string) => `${letter(character)}`);

export const inkTreeFragment = lettered(/* glsl */ `${drawingGlsl}
flat in vec2 v_trunk;
flat in ivec2 v_rise;
flat in float v_parted;
flat in vec3 v_tree;
flat in vec3 v_year;
flat in vec3 v_turned;
flat in vec3 v_sprout;
flat in ivec4 v_form;
flat in vec4 v_turn;
in vec2 v_lean;
in float v_stir;
flat in vec3 v_deep;
flat in vec3 v_mid;
flat in vec3 v_lit;
flat in vec3 v_bloom;
uniform sampler2D u_forms;             // drawings/foliage.ts
uniform float u_fallen;                // 0-1: how much of the ground under them lies under dry leaves
uniform int u_over[${MAX_CLASSES}];    // 1: a roof, over a crown that is no taller; 2: a sign, over it all
uniform bool u_wooded[${MAX_CLASSES}]; // the ground that what grows low keeps to
uniform sampler2D u_baseClass;         // the sub-cells without the crowns
uniform sampler2D u_baseAttr;
uniform sampler2D u_glyphs;
uniform sampler2D u_fixtures;
uniform sampler2D u_light;             // the cells' lights, and which have no power (power/mark.ts)
uniform vec3 u_sun;                    // toward it: east, south, up
uniform float u_lamps;
uniform int u_grow;
uniform bool u_litter;
uniform float u_petals;                // above 0: only their petals, which color what they lie on by so much
uniform vec4 u_shed;                   // or leaves: how thick, how many are brown, and the way the wind blew
uniform sampler2D u_picks;             // the ground's characters under those
uniform bool u_held;                   // the legend has the trees in focus
uniform float u_time;
${cellHashGlsl}
${tiltGlsl}
${leaningGlsl}
${dyeGlsl}
${crownDustFragment}
${bandGlsl}
// A form there, p in radii from the trunk: past its texels, nothing.
vec4 formAt(int form, vec2 p) {
  vec2 at = (vec2(dot(p, v_turn.xy), dot(p, v_turn.zw)) * ${float(0.5 / FORMS.reach)} + 0.5) * ${FORMS.size}.0;
  if (min(at.x, at.y) < 0.0 || max(at.x, at.y) >= ${FORMS.size}.0) return vec4(1.0, 0.5, 0.5, 0.0);
  return texelFetch(u_forms, ivec2(at) + ivec2(form % ${FORMS.columns}, form / ${FORMS.columns}) * ${FORMS.size}, 0);
}
vec2 facing(vec4 form) { vec2 n = form.gb * 2.0 - 1.0; return n.x * v_turn.xy + n.y * v_turn.zw; }
vec4 bottom(int x, int up) { return texelFetch(u_forms, ivec2(x, textureSize(u_forms, 0).y - 1 - up), 0); }
int glyphOf(vec4 texel) { return int(texel.a * 255.0 + 0.5); }

// A character's own depth across a line, px.
float thick(vec2 n) { return max(abs(n.x) * u_box.x, abs(n.y) * u_box.y); }
// The stroke of a line through this character, or -1 where the line is in the next one: n is the
// line's normal, and off how far the character's middle is past it, px. A rim bulges along n.
int stroke(vec2 n, float off, bool rim) {
  if (thick(n) * 0.5 < abs(off)) return -1;
  vec2 reach = n * u_box;
  vec2 far = abs(reach);
  bool falls = n.x * n.y < 0.0;
  if (min(far.x, far.y) > (rim || far.y > far.x ? 0.66 : 0.4) * max(far.x, far.y)) return falls ? '\\' : '/';
  if (far.x > far.y) return !rim ? '|' : n.x < 0.0 ? '(' : ')';
  float low = -off / reach.y;
  if (far.x < 0.3 * far.y) return low < 0.22 ? '-' : '_';
  return low < -0.2 ? (falls ? '\`' : ''') : low < 0.22 ? '-' : falls ? '.' : ',';
}
// The stroke that runs the way of a.
int blade(vec2 a) {
  vec2 cell = abs(a) / u_box;
  return cell.x > 1.7 * cell.y ? '-' : cell.y > 1.7 * cell.x ? '|' : a.x * a.y > 0.0 ? '\\' : '/';
}

// The lamps about a character.
vec3 lamplit(vec2 inCells, ivec2 cell) {
  int g = int(texelFetch(u_light, cell, 0).g * 255.0 + 0.5), lamp = g & 7;
  // Of the beams only a fire's reaches up into them (power/mark.ts).
  bool low = lamp == ${LampState.beam} && g != ${lightByte(LampState.beam, FIRE_LIGHT.seed)};
  if (u_lamps <= 0.0 || low || lamp == ${LampState.dead}) return vec3(1.0);
  return 1.0 + vec3(2.4, 1.7, 0.9) * textureLod(u_light, inCells / vec2(textureSize(u_light, 0)), 0.0).r * u_lamps;
}
// Which of its leaves are off when so many are on: those that rank below it (\`stays\`).
float bareTo(float leaves) { return mix(0.94, 0.12, leaves); }
// How new a leaf is that is on: 1 when it has just come out, ${float(LEAF_FADES)} when it was a month ago, and 0 once it is
// as dark as the others. Those that were off are; and of the others as many as \`dice\` says, for a tree
// that fills in changes its old leaves too.
float freshness(float stays, float dice) {
  vec3 bare = vec3(bareTo(v_year.x), bareTo(v_sprout.x), bareTo(v_sprout.y));
  // The last of all come with the last that a full crown still lacks.
  stays = max(stays, bareTo(0.99));
  vec2 most = max(bare.yz - bare.xy, 0.0) * ${float(LEAVES_CHANGE)} + 0.001;
  float age = min(stays < bare.y ? (stays - bare.x) / most.x * ${float(LEAVES_CHANGE)} : 1.0 + (stays - bare.y) / most.y * ${float(LEAVES_CHANGE)},
    dice < most.x ? dice / most.x : 1.0 + (dice - most.x) / most.y);
  return age < 1.0 ? mix(1.0, ${float(LEAF_FADES)}, age) : ${float(LEAF_FADES)} * max(2.0 - age, 0.0);
}
float patchAt(ivec2 site) { return float(cellHash(site & 1023) >> 8u & 255u) / 255.0; }
// Petals about a tree in flower: thick at its rim, thinner outward and in patches. The bright lines
// of a street stay, and take some of their color.
void petalsAt(vec2 at, vec4 seen, vec2 inCells, ivec2 cell) {
  float radius = v_tree.x, reach = max(${float(SPILL.radii)} * radius, radius + ${float(SPILL.least)} * u_box.x);
  float r = length((floor(gl_FragCoord.xy) - v_trunk) * u_box);
  ivec2 here = site();
  vec2 in_ = vec2(here) / vec2(5.0, 3.0), f = smoothstep(0.0, 1.0, fract(in_));
  ivec2 big = ivec2(in_);
  float uneven = mix(mix(patchAt(big), patchAt(big + ivec2(1, 0)), f.x), mix(patchAt(big + ivec2(0, 1)), patchAt(big + 1), f.x), f.y);
  // Close enough to tell them apart they are finer, with ground between them.
  float close_ = smoothstep(0.7, 3.0, u_perMeter / u_box.x);
  float thick_ = sqrt(v_year.z) * (1.0 - smoothstep(radius, reach, r)) * (0.9 - 0.25 * close_ + 0.8 * uneven);
  thick_ = min(thick_, 1.0 - 0.2 * close_);
  uint h = cellHash(here + ivec2(0, 9));
  vec4 dice = vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0;
  if (dice.x >= thick_) discard;
  vec4 was = texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0);
  int glyph = int(was.a * 255.0 + 0.5) & 127; // what no drawing has put there has no 128 to it
  float ground = clamp(sqrt(lightOf(seen.rgb) * 3.0), 0.0, 1.0);
  // Green leaves among the brown ones, as long as they are fresh; none looks like a wave of the flood.
  bool shed = u_shed.x > 0.0, fresh = shed && dice.w > 0.25 + 0.75 * u_shed.y;
  vec3 color = (fresh ? mix(v_mid, v_lit, dice.y) : v_bloom) * lamplit(inCells, cell) * (0.7 + 0.35 * ground) * (0.72 + 0.36 * dice.y);
  bool line = glyph == '|' || glyph == '/' || glyph == '\\' || glyph == '_' || glyph == '-' || glyph == '=' || glyph == '+' || glyph == '#' || glyph == '(' || glyph == ')';
  if (line && max(was.r, max(was.g, was.b)) > 0.45) color = mix(was.rgb, color, u_petals);
  else glyph = dice.z < (0.7 - 0.45 * close_) * thick_ ? '*' : dice.z < 0.6 - 0.2 * close_ ? (shed ? '\`' : ':') : dice.z < 0.72 ? ''' : dice.z < 0.86 ? ',' : '.';
  put(glyph, color / max(1.0, max(color.r, max(color.g, color.b))), seen);
}

// The trunk of a tree that leans, from where it stands to as far under its crown as that is dense.
bool trunkAt(vec4 seen, vec3 lamps) {
  vec2 way = vec2(v_rise) * u_box, from = (floor(gl_FragCoord.xy) - v_trunk) * u_box + way;
  float long_ = length(way), x = dot(from, way) / long_;
  if (x < -0.5 * u_box.x || x > long_ - v_tree.x * (v_form.x == ${Way.fronds} ? 0.3 : 0.8) * (1.0 - v_parted)) return false;
  way /= long_;
  int glyph = stroke(vec2(-way.y, way.x), dot(from, vec2(-way.y, way.x)), false);
  if (glyph < 0 || behindHouse(ivec2(gl_FragCoord.xy), raisedTree(v_tree.y * ${CROWN}) * x / long_)) return false;
  // As its crown is, in the legend's focus.
  if (u_grow == ${Grow.mapped}) seen.a = float(u_held);
  put(glyph, dot(v_mid, vec3(1.0)) * vec3(0.5, 0.37, 0.26) * lamps, seen);
  return true;
}

void main() {
  vec2 at = middle();
  vec4 seen = sceneAt(at, 1.0);
  if (sparked(seen)) discard;
  int above = -1;
  if (v_rise != ivec2(0)) {
    above = int(texelFetch(u_glyphs, ivec2((at + u_shift) / u_cell), 0).g * 255.0 + 0.5) & 63;
    at -= vec2(v_rise) * u_box;
    seen = sceneAt(at, 1.0);
  }
  vec2 inCells = (at + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  ivec2 sub = clamp(ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_baseClass, 0) - 1);
  int ground = int(texelFetch(u_baseClass, sub, 0).r * 255.0 + 0.5);
  vec4 under = texelFetch(u_glyphs, cell, 0);
  int sign_ = int(under.g * 255.0 + 0.5) & 63;
  // What grows low keeps to open ground; over a crown are taller roofs, signs and birds.
  if (u_petals > 0.0) {
    if (!u_wooded[ground] || (u_over[ground] == 1 && texelFetch(u_baseAttr, sub, 0).r > 0.0)) discard;
    petalsAt(at, seen, inCells, cell);
    return;
  }
  if (inBand(u_baseClass, floor(gl_FragCoord.xy) * u_box - u_offset, float(cellHash(site()) >> 24u) / 255.0)) discard;
  if (u_litter || u_grow >= ${Grow.bushes}) { if (!u_wooded[ground]) discard; }
  else {
    float roof = texelFetch(u_baseAttr, sub, 0).r * 255.0;
    if (u_over[above < 0 ? sign_ : above] == 2) discard;
    if (u_tilt.z > 0.0 ? behindHouse(ivec2(gl_FragCoord.xy), raisedOf(v_tree.y)) : u_over[ground] == 1 && roof > 0.0 && v_tree.y <= roof + 0.01) discard;
    if (v_rise != ivec2(0) && trunkAt(seen, lamplit(inCells, cell))) return;
  }

  int way = v_form.x, glyph = -1;
  ivec2 slot = ivec2(floor(gl_FragCoord.xy) - v_trunk);
  // How far what is seen here has come with the wind: a crown goes with its rim ahead, and a small
  // one with its far side; fronds and culms with their tips; and what grows low keeps its roots.
  vec2 p = vec2(slot) * u_box / v_tree.x, lean = v_lean, bent = vec2(0.0);
  if (way == ${Way.small}) {
    vec2 from = vec2(slot - ivec2(0, v_form.y % 3 - 2));
    lean *= v_form.y >= ${stampOf('palm0')} ? step(2.0, dot(from, from)) : dot(from * u_box, lean) > 0.0 ? 1.2 : 0.8;
  } else if (way == ${Way.stamp}) lean *= vec2(clamp(-0.7 * float(slot.y), 0.0, 1.0), 0.0);
  else if (way == ${Way.row}) lean = vec2(0.0);
  else if (way == ${Way.bamboo}) {
    // The farther out along its culms, the farther the wind has taken it: from where it came to here.
    bent = lean / v_tree.x;
    float with_ = dot(p, bent), still = 1.0 - dot(bent, bent);
    lean *= (sqrt(with_ * with_ + still * dot(p, p)) - with_) / still;
  } else lean *= min(way < ${Way.fronds} ? 0.5 + 0.5 * dot(p, p) : dot(p, p), 1.4);
  // The foot of its trunk, once its leaves are aside, where there is more of it to see than that.
  if (v_parted > 0.0 && !u_litter && way != ${Way.small} && slot == ivec2(0) && v_rise == ivec2(0)) {
    if (u_grow == ${Grow.mapped}) seen.a = float(u_held);
    put('o', dot(v_mid, vec3(1.0)) * vec3(0.5, 0.37, 0.26) * lamplit(inCells, cell), seen);
    return;
  }
  // Its characters go by whole ones.
  if (!u_litter) slot -= ivec2(floor(lean / u_box + 0.5));
  ivec2 own = slot;
  uint speck = cellHash(way == ${Way.row} ? site() : slot + ivec2(v_form.w, 77));
  float grain = float(speck & 255u) / 255.0, light = 0.5, bloom = 0.0, wood = 0.0, straw = 0.0;
  bool leaves = false, foliage = false, giant = false;
  // Which of its leaves go first: those at the rim, and in patches. And the bough there, if any.
  uint fate = cellHash(ivec2(int(speck >> 1u), 3)), spray = cellHash((slot + 128) / ivec2(3, 2) + v_form.w);
  float stays = 0.25 * float(fate & 255u) / 255.0 + 0.3 * float(spray & 255u) / 255.0;
  int bough = -1;
  // Which of them go aside first, for whoever looks under the tree; its outline stays.
  float ranked = float(fate >> 6u & 255u) / 256.0;
  bool outline = false;
  vec2 sun = u_sun.xy;
  vec3 shine = vec3(0.0);
  if (way == ${Way.small} || way == ${Way.stamp}) {
    slot += ivec2(4, 5);
    if (u_litter || slot.x < 0 || slot.x > 7 || slot.y < 0 || slot.y > 5) discard;
    vec4 stamp = bottom(v_form.y * 8 + slot.x, 6 - slot.y);
    glyph = glyphOf(stamp);
    if (glyph == 0) discard;
    if (way == ${Way.small}) {
      leaves = glyph == '%';
      vec2 from = vec2(slot - ivec2(4, 3 + v_form.y % 3)) * u_box;
      light = 0.52 + 0.45 * dot(from, sun) / v_tree.x + (grain - 0.5) * 0.2;
      if (glyph == '*') light = 1.0;
      foliage = v_form.y < ${stampOf('palm0')} || (v_form.y >= ${stampOf('cane0')} && glyph != '|');
      stays += 0.16 + 0.15 * (1.0 - length(from) / v_tree.x);
      if (from == vec2(0.0)) bough = '*';
      else if (fract(atan(from.y, from.x) * ${float(BOUGHS.count / (2 * Math.PI))} + float(v_form.w & 63) / 64.0) < ${float(BOUGHS.wide)}) bough = blade(from);
    } else {
      light = stamp.r;
      bloom = stamp.g;
      wood = stamp.b;
      // Blades and fine leaves lie over.
      if (v_stir > 0.3 && (glyph == '|' || glyph == '"' || glyph == ''')) glyph = v_lean.x < 0.0 ? '\\' : '/';
    }
  } else if (way == ${Way.row}) {
    // Along the wall, a character after the other, with a gap for the door.
    vec2 from = at - v_trunk, next = abs(v_turn.xy) * u_box;
    float x = dot(from, v_turn.xy), y = abs(dot(from, vec2(-v_turn.y, v_turn.x)));
    if (x < 0.0 || x > v_turn.z || abs(x - v_turn.z * (0.3 + 0.4 * fract(v_turn.z * 0.37))) < 0.9 * u_perMeter) discard;
    if (y > max(0.5 * max(abs(v_turn.y) * u_box.x, abs(v_turn.x) * u_box.y), 0.3 * u_perMeter)) discard;
    int k = int(x / max(next.x, next.y)) % 3;
    light = 0.35 + 0.6 * grain;
    if (v_form.y < 5) glyph = grain < 0.2 ? '"' : grain < 0.85 ? '%' : '&';
    else if (v_form.y < 7) { bloom = float(grain < 0.5); glyph = grain < 0.5 ? '*' : '"'; }
    else if (k == 2) discard;
    else { wood = float(k); glyph = k == 0 ? '%' : 'u'; }
  } else {
    float radius = v_tree.x;
    vec2 still = p;
    p -= lean / radius;
    bool leafy = way < ${Way.fronds};
    vec4 form = formAt(v_form.y, p);
    bool flat_ = way == ${Way.umbrella};
    giant = leafy && v_form.y >= ${firstForm('grand')};
    if (!u_litter && (flat_ ? (speck & 3u) != 0u : leafy && v_year.x < 1.0)) {
      // An umbrella's limbs show through its leaves, but not through its flowers; any other's, once
      // its leaves are gone.
      vec4 limb = formAt(flat_ ? ${firstForm('limbs')} + (v_form.y - ${firstForm('umbrella')}) % ${SORTS.limbs} : ${firstForm('bare')} + v_form.w % ${SORTS.bare}, p);
      float girth = giant ? ${GIRTH} * max(1.0 - float((glyphOf(limb) - 1) & 127) / 100.0, 0.0) : 0.0;
      if (limb.a > 0.0 && abs(limb.r - 0.5) < girth) limb.r = 0.5;
      if (limb.a > 0.0 && abs(limb.r - 0.5) * radius < 0.5 * thick(facing(limb))) {
        if (flat_ && float(speck >> 10u & 255u) / 255.0 >= v_tree.z) {
          form = limb;
          leafy = false;
          wood = 1.0;
        } else if (!flat_ && float(fate >> 16u & 255u) / 255.0 < 0.2 + 0.06 * radius / u_box.x) bough = stroke(facing(limb), (limb.r - 0.5) * radius, false);
      }
    }
    // Its rim, or the rib of its frond: which way that faces, and how far off it is, px.
    vec2 n = facing(form);
    // A culm that is bent goes another way.
    if (bent != vec2(0.0) && p != vec2(0.0)) n = normalize(n + vec2(-bent.y, bent.x) * dot(normalize(p), vec2(n.y, -n.x)));
    float off = (form.r - 0.5) * radius;
    glyph = stroke(leafy ? n / max(length(n), 0.01) : n, off, leafy);
    // Toward the sun from here: outside it, one character on; inside, as far as what stands higher
    // shades its leaves.
    bool outside = off > 0.0 && (u_litter || glyph < 0);
    vec4 sunward = formAt(v_form.y, p + (outside ? sign(sun) * step(0.38, abs(sun)) * u_box / radius : sun * max(0.13, 0.8 * u_box.x / radius)));
    bool shaded = outside && sunward.r < 0.5;
    if (u_litter) {
      // It stands off the ground in a ring of shade, and leaves have fallen about it.
      if (!leafy) discard;
      if ((off < 1.4 * u_box.x || shaded) && v_year.x > 0.6) {
        // Whoever looks under it sees the ground, not its shade.
        if (off < 0.0 && ranked < v_parted) discard;
        glyph = ' ';
      }
      else if (grain < 0.36 + 0.5 * u_fallen - 0.5 * formAt(v_form.y, still).r) {
        glyph = grain < 0.05 ? ''' : grain < 0.1 + 0.4 * max(u_fallen - 0.3, 0.0) ? ',' : '.';
        bloom = max(-v_tree.z, 0.0);
        wood = 1.0 - bloom;
        light = 0.4;
      } else discard;
    } else if (leafy) {
      if (glyph >= 0 || off < 0.0) {
        leaves = glyph < 0;
        foliage = true;
        stays += 0.15 * (1.0 - length(p)) + (flat_ ? form.a - 0.2 : 0.8 * form.a - 0.36);
        glyph = max(glyph, 0);
        light = 0.5 + 0.5 * dot(n, sun) + 0.35 * (form.a - 0.5) - clamp((sunward.a - form.a) * 5.0, 0.0, 0.55) + (grain - 0.5) * 0.22;
      } else if (shaded && v_year.x > 0.6) glyph = ' ';
    } else {
      int along = glyphOf(form);
      float t = float((along - 1) & 127) / 126.0;
      light = 1.0 - 0.4 * t;
      if (along == 0) glyph = -1;
      else if (way == ${Way.bamboo}) {
        // Culms that shine like straw, and between them fine leaves that hang from their upper halves.
        light = 0.74 + 0.2 * dot(normalize(p + 0.001), sun);
        if (glyph < 0 && along < 129 && grain < 0.93) {
          // Each leaf points outward and off its culm, but for a few that hang.
          vec2 out_ = vec2(n.y, -n.x);
          out_ *= sign(dot(out_, p) + 0.0001);
          glyph = grain < 0.6 ? blade(out_ + 0.75 * sign(off) * n) : grain < 0.72 ? ''' : grain < 0.84 ? ',' : '\`';
          light = 0.36 + 0.2 * length(p) + 0.25 * dot(p, sun) + 0.3 * (float(speck >> 8u & 255u) / 255.0 - 0.5);
          foliage = true;
          stays += 0.16 + 0.12 * length(p);
          // What shows where one is off: the dark between the culms, with litter in it.
          bough = grain < 0.2 ? '.' : grain < 0.3 ? ':' : ' ';
        } else if (glyph < 0 && dot(p, p) < 0.9) {
          // Between them it is dark down to the foot, with a few leaves in there.
          glyph = grain < 0.16 ? ':' : grain < 0.34 ? ',' : grain < 0.5 ? '.' : ' ';
          light = 0.0;
        } else straw = 0.8 * v_year.y;
      } else if (glyph < 0 && (along < 129 || (abs(off) < 1.4 * thick(n) && t < min(0.1 * radius / u_box.x, 0.85)))) {
        // Leaflets open off the rib, half a turn of the character's own box each way: as far as they
        // reach, and nearer the trunk at least a character of them.
        n *= sign(off);
        glyph = blade((normalize(vec2(n.y, -n.x) * sign(off) / u_box) + normalize(n / u_box)) * u_box);
        light = 0.52 + 0.35 * dot(n, sun);
      }
      if (way == ${Way.fronds} && slot == ivec2(0)) { glyph = '*'; light = 1.0; }
      // Its own shade, between the fronds.
      if (glyph < 0 && dot(p, p) < 0.45) glyph = ' ';
    }
    if (glyph < 0) discard;
    vec4 fixture = texelFetch(u_fixtures, cell, 0);
    int hung = int(fixture.g * 255.0 + 0.5) & 63;
    if (!u_litter && fixture.a > 0.0 && (hung == ${FixturePart.festiveLight} || hung == ${FixturePart.carnivalLight})) {
      // Its own lights hang in it. In a brownout only a carnival's burn, off its generator.
      vec2 heart = (vec2(cell) + 0.5) * u_cell - u_shift;
      float power = texelFetch(u_light, cell, 0).b;
      if ((hung == ${FixturePart.carnivalLight} || !${cutGlsl('power')}) && all(lessThanEqual(abs(at - heart), 0.5 * u_box))) shine = max(sceneAt(heart, 0.0).rgb, 0.001);
    }
  }

  if (v_parted > 0.0 && !u_litter) {
    vec2 foot = vec2(own - ivec2(0, v_form.y % 3 - 2)) * u_box;
    if (way == ${Way.small}) outline = v_form.y < ${stampOf('palm0')} ? !leaves : length(foot) > ${float(TIPS.fronds)} * v_tree.x;
    else if (way < ${Way.fronds}) outline = !leaves && wood == 0.0;
    else outline = !foliage && glyph != ' ' && length(p) > (way == ${Way.fronds} ? ${float(TIPS.fronds)} : ${float(TIPS.bamboo)});
    if (!outline && ranked < v_parted) discard;
  }

  int tone = light < 0.34 ? 0 : light < 0.68 ? 1 : 2;
  // A gust turns the leaves over one after the other, and shows their pale undersides, until it has gone.
  bool turned = (leaves || way >= ${Way.fronds}) && wood == 0.0 && 0.1 + 1.05 * float(speck >> 18u & 255u) / 255.0 < min(v_stir, 0.75);
  if (turned) tone = min(tone + 1, 2);
  float flower = float(speck >> 10u & 255u) / 255.0;
  bool gone = foliage && v_year.x < 0.99 && stays < bareTo(v_year.x);
  // On an old giant's bare boughs they hang in bunches, each a few characters with a ragged edge.
  if (giant && gone) flower = float(speck >> 10u & 3u) > 0.0 ? float(spray >> 8u & 255u) / 255.0 : 1.0;
  float fresh = foliage && !gone && min(v_sprout.x, v_sprout.y) < 0.99 ? freshness(stays, float(fate >> 8u & 255u) / 255.0) : 0.0;
  // New leaves let the light through: no deep shade between them.
  // Of an old giant's bare boughs none is hidden, and what hangs on them hangs far out.
  bool flowers = foliage && flower < v_tree.z * (giant ? 1.3 * length(vec2(slot) * u_box) / v_tree.x : 1.0) && !(giant && gone && bough >= 0);
  if (fresh > 0.4) tone = max(tone, 1);
  // A small one is all in the sun, so that its flowers and new leaves show from afar.
  if (way == ${Way.small} && (flowers || fresh > 0.4)) {
    tone = max(tone, 1) + int(grain > 0.6 && tone < 2);
    leaves = leaves || (glyph != '(' && glyph != ')' && (fate >> 18u & 3u) > 0u);
  }
  if (flowers) {
    if (leaves) glyph = glyphOf(bottom(${BLOSSOM * 12} + tone * 4 + int(speck >> 8u & 3u), 0));
    bloom = 1.0;
  } else if (gone && shine.r <= 0.0) {
    // Between the boughs of a giant a net of twigs keeps the ground dark, so that its limbs stand out.
    if (bough < 0 && !(giant && (fate >> 3u & 7u) < 5u)) discard;
    glyph = bough < 0 ? ' ' : bough;
    wood = 1.0;
    tone = 1;
    turned = false;
  } else if (leaves) {
    glyph = glyphOf(bottom(v_form.z * 12 + tone * 4 + int(speck >> 8u & 3u), 0));
    if (flower < -v_tree.z * 0.5 * float(tone)) {
      glyph = tone > 1 ? '@' : '*';
      bloom = 1.0;
    }
  }
  vec3 color = tone == 0 ? v_deep : tone == 1 ? v_mid : v_lit;
  if (turned) color = mix(color, v_lit.g * vec3(0.86, 1.0, 0.92), 0.75);
  if (foliage && float(fate >> 24u) / 255.0 < v_year.y) color = v_turned * (0.5 + 0.25 * float(tone));
  color = mix(color, v_turned * (0.6 + 0.2 * float(tone)), straw);
  color = mix(color, dyeOf(v_sprout.z) * (0.7 + 0.15 * float(tone)), fresh);
  color = mix(color, v_bloom * (0.6 + 0.2 * float(tone)), bloom);
  color = mix(color, dot(v_mid, vec3(1.0)) * (gone ? vec3(0.37, 0.32, 0.28) * (giant ? 2.1 : 1.0) : vec3(0.42, 0.31, 0.22)) * (0.6 + 0.4 * float(tone)), wood);
  // Less of the dust shows on what has a color of its own, or has just been turned over.
  if (v_dust.a > 0.0) color = dusted(color, way == ${Way.row} ? at : (v_trunk + vec2(own) + 0.5) * u_box - u_offset, way == ${Way.row} ? vec2(0.5) : vec2(own) * u_box / v_tree.x, v_form.w, tone, grain, bloom > 0.0 ? 0.35 : wood > 0.0 ? 0.6 : turned ? 0.4 : 1.0);
  color *= lamplit(inCells, cell);
  int state = int(under.b * 255.0 + 0.5) & 3;
  if (state != ${CellState.none} && (sign_ == ${classId('tree')} || sign_ == ${classId('tree_crown')})) color = mix(color, u_accent, state == ${CellState.hover} ? 0.25 : 0.5);
  if (shine.r > 0.0) {
    // One bulb after the other dims or takes the next one's color, each for a second or three.
    uint bulb = cellHash(site());
    int turn = int(u_time / (1.2 + float(bulb & 255u) / 140.0) + float(bulb >> 8u & 255u) / 256.0);
    uint now = turn == 0 ? 0u : cellHash(ivec2(int(bulb >> 16u), turn)) & 3u;
    glyph = now == 1u ? '+' : '*';
    color = (now == 2u ? shine.gbr : shine) / max(max(shine.r, max(shine.g, shine.b)), 0.2) * (now == 1u ? 0.45 : 1.0);
  }
  // The scene has no mapped crowns to say so.
  if (u_grow == ${Grow.mapped}) seen.a = float(u_held);
  // Its shade is no bare ground, which would show its grain in the flashlight.
  if (glyph == ' ') color = vec3(0.0);
  // Brighter than a character can be, it keeps its hue.
  put(glyph, color / max(1.0, max(color.r, max(color.g, color.b))), seen);
}
`);

/** How large the drifts of dry leaves on a wood's floor are: cells to the meter wrap, about 6 m each. */
const FLOOR = { drifts: 1365 } as const;
/** What grows in rows and beds, and the floor of a wood, over their own ground (`classAt`). */
export const bedFragment = lettered(/* glsl */ `${drawingGlsl}
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
${cellHashGlsl}
${skyNoiseGlsl}
${strawGlsl}
${patchGlsl}
${woodsGlsl}
uniform float u_fallen;       // 0-1: the share of a wood's floor under dry leaves
${gustGlsl}
void main() {
  vec2 at = middle();
  int cls = classAt(at);
  bool field = cls == ${classId('farmland')}, hedge = cls == ${classId('shrubs')}, bed = cls == ${classId('planting')};
  if (!field && !hedge && !bed && cls != ${classId('trees')}) discard;
  // Its light and its color over a few characters, without the scene's own glyphs.
  vec4 seen = sceneAt(at, log2(u_box.x));
  if (sparked(seen)) discard;
  ivec2 here = site();
  uint h = cellHash(here);
  float grain = float(h & 255u) / 255.0;
  float light = clamp(sqrt(lightOf(seen.rgb) * 3.0), 0.25, 1.0);
  vec3 hue = seen.rgb / max(max(seen.r, max(seen.g, seen.b)), 0.02);
  bool even = (here.y & 1) == 0;
  // How hard a gust blows over it, and which way a blade then leans.
  vec2 press = vec2(0.0), meters = u_meterOrigin + (at + u_shift) / u_cell * u_meterStep;
  if (field || hedge || bed) press = pressAt(at, meters);
  // In the shade and under the hose little of it dries; a field has a year of its own.
  float dry = field ? 0.0 : strawOn(meters, ${float(DRIES.bed)});
  float gust = length(press);
  int over = press.x < 0.0 ? '\\' : '/';
  bool turned = 0.1 + 1.05 * float(h >> 16u & 255u) / 255.0 < min(gust, 0.9);
  int glyph;
  vec3 color;
  if (cls == ${classId('trees')}) {
    // The floor of a wood: dry leaves in drifts, and what is green between them, the most of it in the
    // clearings, where the light comes down.
    float open_ = 1.0 - woodsStand(woodsAt(meters)), one = float(h >> 8u & 255u) / 255.0, own = float(h >> 16u & 255u) / 255.0;
    float drifts = skyNoise(meters, ${FLOOR.drifts}, ${utilitySeed('woods:drifts')}u);
    if (one < clamp(u_fallen * (0.4 + 1.2 * drifts), 0.0, 0.94)) {
      glyph = grain < 0.16 ? '*' : grain < 0.34 ? '~' : grain < 0.5 ? ''' : grain < 0.68 ? ',' : grain < 0.8 ? '.' : ' ';
      color = mix(vec3(0.56, 0.33, 0.15), vec3(0.93, 0.62, 0.27), own) * (1.3 + 0.4 * open_);
    } else {
      float full = 0.42 + 0.4 * open_;
      glyph = grain > full ? ' ' : grain < 0.1 * full ? '%' : grain < 0.3 * full ? 'v' : grain < 0.65 * full ? '"' : grain < 0.85 * full ? ',' : '.';
      color = strawed(mix(vec3(0.16, 0.46, 0.22), vec3(0.4, 0.82, 0.3), own) * (1.15 + 0.45 * open_), 0.8 * dry * open_);
    }
    color *= light;
  } else if (hedge) {
    glyph = grain < 0.75 ? '%' : '"';
    color = mix(vec3(0.26, 0.74, 0.3), vec3(0.5, 0.98, 0.4), float(h >> 8u & 255u) / 255.0) * light;
    color = strawed(color, 0.6 * dry);
    if (turned) {
      glyph = glyph == '%' ? '&' : over;
      color = vec3(0.86, 1.0, 0.74) * light;
    }
  } else if (bed) {
    // Rows of one flower or vegetable to a bed, and bare earth to walk on between the beds.
    uint kind = cellHash(here >> ivec2(4, 2)) & 7u;
    bool plant = ((here.x + here.y) & 1) == 0;
    if ((here.x & 15) == 15 || (here.y & 3) == 3) {
      glyph = grain < 0.5 ? '.' : grain < 0.6 ? ',' : ' ';
      color = vec3(0.6, 0.45, 0.3) * light;
    } else if (kind < 5u) {
      glyph = plant ? (grain < 0.7 ? '*' : 'o') : grain < 0.7 ? '"' : ',';
      color = (!plant ? strawed(vec3(0.34, 0.74, 0.3), 0.6 * dry) : kind < 2u ? vec3(1.0, 0.45, 0.68) : kind < 3u ? vec3(1.0, 0.84, 0.3) : kind < 4u ? vec3(1.0, 0.4, 0.28) : vec3(0.92, 0.9, 1.0)) * light;
    } else {
      glyph = kind < 6u ? (plant ? '@' : ' ') : kind < 7u ? (plant ? '|' : '/') : plant ? '%' : '.';
      color = mix(vec3(0.36, 0.9, 0.5), vec3(0.7, 1.0, 0.35), grain) * light;
    }
    // Leaves and stalks lie over; the flowers keep their colors.
    if (turned && (glyph == '"' || glyph == ',' || glyph == '|' || glyph == '%')) glyph = over;
  } else if (field) {
    // Rows, and the gusts that run over them: a band where they lean, paler, and lie flat in a hard one.
    // Thin fog leaves the even characters of the even rows, so that they show through it (fog.ts).
    float wave = gust + (grain - 0.5) * 0.12;
    bool wet = hue.b > hue.g;
    // Close enough, a tuft of three strokes to a plant; farther, a mark.
    bool tufts = u_box.x < ${FITS.crops} * u_perMeter;
    int part = (here.x + (tufts && (here.y & 2) == 0 ? 2 : 0)) & 3;
    if (!even) glyph = wet ? ((here.x + here.y / 2) % 3 == 0 ? '~' : '-') : (here.x & 1) == 1 ? '.' : ' ';
    else if (tufts) glyph = part == 3 ? ' ' : wave > 1.05 ? '~' : wave > 0.2 ? over : part == 0 ? '\\' : part == 1 ? '|' : '/';
    else glyph = (here.x & 1) == 1 ? ' ' : wave > 1.05 ? '~' : wave > 0.2 ? over : '"';
    color = (even ? mix(vec3(0.5, 0.95, 0.35), hue, wet ? 0.0 : 0.45) * (0.8 + 0.7 * min(gust, 1.0)) : hue * 0.6) * light;
    if (even && !wet) color = mix(color, vec3(0.9, 1.0, 0.7) * (0.3 + light), 0.6 * min(gust, 1.0));
  }
  // The scene's moonlight tells more here than on other ground, by the root in light: so half of it.
  put(glyph, min(mix(color, moonlit(color, lightOf(seen.rgb)), 0.5), vec3(1.0)), seen);
}
`);

/** A leaf in the wind: seconds from one that may come loose to the next, and how many a crown has. */
const LOOSE = { every: 5, leaves: 12 } as const;
/** The corners that draw them, and the wind below which none comes loose. */
export const LEAF_CORNERS = 6 * LOOSE.leaves;
export const LEAF_WIND = 0.4;

/**
 * Leaves and petals that a gust takes off a crown: each a character that tumbles downwind, whole ones
 * at a time, comes to rest and is gone. Nothing remembers them: a leaf's turn and its dice say when it
 * would come loose, and the gusts whether one was over its tree then.
 */
export const leafVertex = lettered(/* glsl */ `${treePlaceGlsl}
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_time;
uniform vec3 u_noonLift;
uniform float u_daylight;
uniform float u_moon;
flat out int v_glyph;
flat out vec3 v_color;
const float cloudShade = 1.0;
${skyNoiseGlsl}
${ambientGlsl}
${gustGlsl}
${petalGlsl}

void main() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  int leaf = gl_VertexID / 6, corner = gl_VertexID % 6;
  uint own = cellHash(ivec2(int(a_kind.x), 31 + leaf));
  float turn = u_time / ${float(LOOSE.every)} + float(own & 255u) / 256.0, age = fract(turn) * ${float(LOOSE.every)};
  uint h = cellHash(ivec2(int(own >> 8u), int(turn)));
  vec4 dice = vec4(uvec4(h, h >> 8u, h >> 16u, h >> 24u) & 255u) / 255.0;
  // How hard a gust takes it off, and whether this wind ever does.
  float holds = ${LEAF_WIND} + 0.6 * dice.x;
  if (u_wind < holds) return;
  Tree tree = placeTree();
  // The larger the crown is on the screen, the more; palms and pines keep theirs.
  if ((tree.look >= ${Is.palm} && tree.look <= ${Is.bamboo}) || float(leaf) * max(0.4 * u_perMeter, 0.5 * u_box.x) > tree.radius) return;
  // The gust that was over it then has been carried on since.
  vec2 ground = u_meterOrigin + (tree.trunk + u_shift) / u_cell * u_meterStep;
  float gust = u_wind * gustOver(ground + u_windDir * u_wind * ${float(GUST.speed)} * age);
  float life = min(20.0 * (gust - holds), 4.0);
  if (age >= life) return;
  float gone = age / life;
  vec2 side = vec2(-u_windDir.y, u_windDir.x);
  vec2 at = tree.trunk + tree.radius * (0.8 * u_windDir + 1.4 * (dice.y - 0.5) * side)
    + u_perMeter * (4.5 * gust * life * gone * (2.0 - gone) * u_windDir + sin(age * 3.0 + dice.w * 6.3) * (dice.z - 0.5) * 1.6 * side);
  vec4 now = treeNow(tree.kind, tree.seed);
  bool kin = tree.kind >= 0, petal = kin ? now.x > dice.z : tree.look == ${Is.flowering} && !namesKinds();
  // A tree without leaves or flowers has none to lose.
  if (!petal && now.y < 0.2) return;
  int tumble = int(age * 5.0 + dice.w * 4.0) & 3;
  if (gone > 0.75) v_glyph = petal ? '.' : ',';
  else if (petal) v_glyph = tumble == 0 ? ''' : tumble == 2 ? '+' : '*';
  else v_glyph = tumble == 1 ? '*' : tumble == 3 ? ''' : '~';
  vec3 color = petal ? (kin ? dyeOf(u_dyes[tree.kind].x) : petals(cellHash(ivec2(tree.seed, 5u)))) : now.z > dice.y ? dyeOf(u_dyes[tree.kind].y) : dice.z < 0.4 ? vec3(0.8, 0.95, 0.36) : dice.z < 0.75 ? vec3(1.0, 0.84, 0.3) : vec3(0.95, 0.6, 0.3);
  v_color = daylit(color) * (gone > 0.75 ? 0.6 : 1.0);
  vec2 cell = floor((at + u_offset) / u_box) + (corner < 3 ? vec2(corner == 1, corner == 2) : vec2(corner > 3, corner != 4));
  gl_Position = vec4(cell / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`);

export const leafFragment = /* glsl */ `${drawingGlsl}
flat in int v_glyph;
flat in vec3 v_color;
void main() {
  vec4 seen = sceneAt(middle(), 1.0);
  if (sparked(seen)) discard;
  put(v_glyph, v_color, seen);
}
`;
