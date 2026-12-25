/**
 * The low sun's light on the ground's characters (drawings/gold.ts), one fragment a character. Each
 * knows how high what it draws stands, and looks toward the sun for whatever stands in the light's way.
 * What the light reaches turns gold, all else cold and dim, character by character, each by a die of
 * its own.
 *
 * Taken from what photographers and their meters say of that hour: the light is 2000 K at 2 degrees and
 * 3500 K a little later, the shade has only the blue of the sky, shadows are long and soft at the edge,
 * and what faces the sun is far brighter than what is turned from it.
 */
import { MAX_CLASSES, PAINT_MASK } from '../../classes';
import { ROOF_HALF } from '../../glyphs/roofs';
import { SUB } from '../../glyphs/select';
import { skyNoiseGlsl } from '../../life/sky';
import { drawingGlsl, letter, letters } from '../drawings';
import { float } from '../float';
import { cellHashGlsl } from '../hash';
import { Marked } from '../../drawings/frame';
import { TILT } from '../../tilt';
import { leaningGlsl, Shown, SHOWN, tiltGlsl } from '../tilt';
import { CROWN } from './tilt';

/** What stands how high: by its own record, a roof and a crown by where in it, and a wood by a guess. */
export const Tall = { ground: 0, roof: 1, slab: 2, crown: 3, wood: 4 } as const;

const WAY = {
  /** How many looks toward the sun: the first one, m, and each so many times as far as the last. */
  steps: 30,
  first: 0.6,
  grows: 1.155,
  /** How high a roof climbs to its ridge, to a m of its half width, and at most; and how high a wood is, m. */
  pitch: 0.42,
  ridge: 3.4,
  wood: 8,
  /** What stands in the street, m. */
  stands: 2.2,
  /** How high what is past the edge of the screen may be, m. */
  beyond: 4.5,
  /** The gaps in the rest of the town, that let the light through in long bands: how uneven, m. */
  gaps: 6,
  /** How much earlier or later one house or tree has it than the next, m of height. */
  own: 1.6,
  /** How ragged the light's edge is, m of height. */
  edge: 0.45,
  /** A crown is measured toward the sun and away from it, so many looks each, m apart. */
  crown: [11, 0.8],
} as const;

/** Lit ground has a fuller character: what each becomes, and how many of them do. */
export const FULLER: readonly (readonly [string, string, number])[] = [
  [' ', '.', 0.35],
  ['.', ':', 0.6],
  [',', ';', 0.7],
  ["'", '"', 0.7],
  [';', '"', 0.4],
  ['v', 'w', 0.6],
  ['w', 'W', 0.6],
];

export const goldFragment = letters(/* glsl */ `${drawingGlsl}
uniform sampler2D u_picks;     // the characters as they are
uniform sampler2D u_baseClass; // what stands where, without the crowns
uniform sampler2D u_baseAttr;
uniform sampler2D u_baseId;
uniform sampler2D u_allClass;  // and with them
uniform sampler2D u_allAttr;
uniform sampler2D u_allId;
uniform sampler2D u_light;     // the cells' lights
uniform float u_lamps;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform int u_tall[${MAX_CLASSES}];
uniform int u_grows[${MAX_CLASSES}];
uniform int u_slabs;           // which paints are bare concrete, a bit each
uniform vec2 u_toSun;          // the way to it over the ground, east and south
uniform float u_fall;          // m of shadow to a m of height
uniform float u_rise;          // how high the light is over all that is far away, m
uniform vec3 u_gold;
uniform vec2 u_strong;         // 0-1: how strong the light is, and the shade
uniform float u_altitude;
uniform float u_across;        // m of ground a character covers
uniform float u_fog;           // 0-1: how much of the sun's color the fog has already, and between which two it is
uniform vec3 u_fogDim;
uniform vec3 u_fogGlow;
uniform int u_part;            // what is drawn here: a tree's leaves, what stands in the street, or neither
${cellHashGlsl}
${skyNoiseGlsl}${tiltGlsl}${leaningGlsl}
const vec2 SUBS = vec2(${SUB.cols}.0, ${SUB.rows}.0);
float peakOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
float unpacked(float place) { place = place * 2.0 - 1.0; return place * abs(place); }
float dieOf(uint hash) { return float(hash >> 8u & 255u) / 255.0; }
ivec2 subOf(vec2 at) {
  return clamp(ivec2((at + u_shift) / u_cell * SUBS), ivec2(0), textureSize(u_allAttr, 0) - 1);
}
int tallOf(vec4 what) { return u_tall[int(what.r * 255.0 + 0.5)]; }
// How high it stands there, m: a roof the most at its ridge, and a crown over each of its boughs.
float topOf(vec4 what, vec4 more, vec4 id) {
  int tall = tallOf(what);
  float high = more.r * 255.0;
  if (tall == ${Tall.ground}) return 0.0;
  if (tall == ${Tall.wood}) return ${float(WAY.wood)};
  if (tall == ${Tall.crown}) {
    vec2 out_ = more.gb * 2.0 - 1.0;
    return high * (0.52 + 0.1 * float(int(more.a * 255.0 + 0.5) & 3) + 0.18 * (1.0 - min(dot(out_, out_), 1.0)));
  }
  // Bare concrete is laid flat (drawings/roofs.ts slabPaints).
  bool slab = tall == ${Tall.slab} || more.a == 0.0 || (u_slabs >> (int(id.a * 255.0 + 0.5) & ${PAINT_MASK}) & 1) == 1;
  if (slab || high <= 0.0) return high;
  return high + min(${float(WAY.pitch * ROOF_HALF)} * what.b, ${float(WAY.ridge)}) * max(1.0 - abs(unpacked(what.g)) - max(unpacked(what.a), 0.0), 0.0);
}
float topAt(ivec2 sub) { return topOf(texelFetch(u_allClass, sub, 0), texelFetch(u_allAttr, sub, 0), texelFetch(u_allId, sub, 0)); }
float baseAt(vec2 at) { ivec2 sub = subOf(at); return topOf(texelFetch(u_baseClass, sub, 0), texelFetch(u_baseAttr, sub, 0), texelFetch(u_baseId, sub, 0)); }
uint idOf(vec4 id) { uvec3 part = uvec3(id.rgb * 255.0 + 0.5); return part.r | part.g << 8u | part.b << 16u; }
// Which tree has its crown there, or 0.
uint crownIn(ivec2 sub) {
  return tallOf(texelFetch(u_allClass, sub, 0)) == ${Tall.crown} ? idOf(texelFetch(u_allId, sub, 0)) : 0u;
}

int fuller(int glyph, float dice) {
${FULLER.map(([from, to, share]) => `  if (glyph == ${letter(from)}) return dice < ${share.toFixed(2)} ? ${letter(to)} : glyph;`).join('\n')}
  return glyph;
}

// How high on a building it is, m, that counts as so high: turned round from \`raisedOf\`.
float heightOf(float raised) {
  float b = ${float(TILT.relief * TILT.walls[1] + TILT.walls[0])} - raised;
  return (sqrt(b * b + ${float(4 * TILT.relief * TILT.walls[1])} * raised) - b) / ${float(2 * TILT.relief)};
}
// Where the tree stands whose leaves are seen here, by how far one of its height leans; none is known of a wood.
vec2 trunkward(vec2 mid) {
  vec2 at = mid - vec2(riseAt(mid, raisedTree(${float(WAY.wood * CROWN)}))) * u_box;
  for (float high = 18.0; high > 2.0; high *= 0.76) {
    vec2 on = mid - vec2(riseAt(mid, raisedTree(high * ${CROWN}))) * u_box;
    if (crownIn(subOf(on)) == 0u) continue;
    on = mid - vec2(riseAt(mid, raisedTree(texelFetch(u_allAttr, subOf(on), 0).r * ${float(255 * CROWN)}))) * u_box;
    if (crownIn(subOf(on)) != 0u) return on;
  }
  return at;
}

// How far m toward the sun are, canvas px, and which way.
vec2 way;
// Whether the light gets to what stands so high here, or something is in its way.
bool reaches(vec2 mid, float own, float mine, uint id, float width, bool tree, float die) {
  float edge = die * ${float(WAY.edge)};
  // Past all that is near is the rest of the town, with gaps in it for the light.
  vec2 meters = u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep;
  float gaps = -0.5;
  for (int i = 0; i < 5; i++) gaps += skyNoise(meters + u_toSun * float(i) * 14.0, 820, 71u) / 5.0;
  bool lit = own + mine - u_rise - gaps * ${float(WAY.gaps)} > -edge;
  vec2 size = vec2(textureSize(u_allAttr, 0)) / SUBS * u_cell;
  float away = ${float(WAY.first)};
  for (int i = 0; i < ${WAY.steps} && lit; i++) {
    float far = max(away, 0.7 * u_across * float(i + 1));
    vec2 at = mid + way * far, on = at + u_shift;
    ivec2 to = subOf(at);
    vec4 there = texelFetch(u_allClass, to, 0);
    float over = far / u_fall + edge;
    if (tallOf(there) != ${Tall.ground}) {
      // Of its own house only the other slope is in its way, and none of what the edge of a tile cut
      // from it, which has a ridge of its own. How its own crown shades a leaf is not asked here.
      vec4 which = texelFetch(u_allId, to, 0);
      bool same = idOf(which) == id;
      if (!same || (!tree && abs(there.b - width) < 0.003)) lit = own + (same ? 0.0 : mine) + over > topOf(there, texelFetch(u_allAttr, to, 0), which);
    }
    // Nobody knows what is past the screen: most likely some more of the town.
    if (any(lessThan(on, vec2(0.0))) || any(greaterThanEqual(on, size))) return lit && own + mine + over > ${float(WAY.beyond)};
    away *= ${float(WAY.grows)};
  }
  return lit;
}

void main() {
  vec4 pick = texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0);
  vec2 mid = middle();
  int code = int(pick.a * 255.0 + 0.5), drawn = code & 128, glyph = code - drawn;
  // A firework's sparks shine by themselves.
  if (sparked(sceneAt(mid, 1.0)) || (glyph == ' ' && drawn > 0)) discard;
  ivec2 here = site();
  Seen lean = Seen(ivec2(0), 0.0, ${Shown.ground}, 0, false);
  if (u_tilt.z > 0.0 && u_part == ${Marked.trees}) {
    vec2 at = trunkward(mid);
    here -= ivec2(round((mid - at) / u_box));
    mid = at;
  } else if (u_tilt.z > 0.0 && u_part == 0) {
    lean = seenIn(ivec2(gl_FragCoord.xy));
    here -= lean.by;
    mid -= vec2(lean.by) * u_box;
  }
  ivec2 sub = subOf(mid);
  uint hash = cellHash(here + ivec2(57, 911));
  float die = float(hash & 255u) / 255.0, peak = peakOf(pick.rgb);
  vec4 what = texelFetch(u_baseClass, sub, 0);
  int cls = int(what.r * 255.0 + 0.5), tall = u_tall[cls];
  uint id = idOf(texelFetch(u_baseId, sub, 0));
  bool tree = u_part == ${Marked.trees} || tall == ${Tall.crown}, wall = false;
  way = u_toSun * u_perMeter;

  // How high what is drawn here stands.
  float own = baseAt(mid), deep = 0.0, bough = 0.0;
  if (tree) {
    // Its outermost leaves hang over what the cells know of it.
    for (int i = 0; i < 4 && crownIn(sub) == 0u; i++) sub = subOf(mid + 1.2 * u_box * vec2(float(i & 1) * 2.0 - 1.0, float(i & 2) - 1.0));
    id = crownIn(sub);
    // Which part of its crown a leaf is in: 0 at the rim toward the sun, 1 at the one away from it.
    float pace = max(${float(WAY.crown[1])}, u_across);
    vec2 reach = vec2(0.0);
    bvec2 on = bvec2(true);
    for (int i = 1; i <= ${WAY.crown[0]}; i++) {
      on.x = on.x && crownIn(subOf(mid + way * pace * float(i))) == id;
      on.y = on.y && crownIn(subOf(mid - way * pace * float(i))) == id;
      reach += pace * vec2(on);
    }
    deep = (reach.x + 0.25 * pace) / (reach.x + reach.y + 0.5 * pace);
    vec4 leaf = texelFetch(u_allAttr, sub, 0);
    own = max(topAt(sub), leaf.r * 255.0 * (0.62 + 1.4 * deep * (1.0 - deep)));
    bough = float(int(leaf.a * 255.0 + 0.5) & 3) - 1.2;
  } else if (u_part == ${Marked.stands}) own += ${float(WAY.stands)};
  else if (lean.what == ${Shown.wall}) {
    // One that is seen from the side has it as high as it is there.
    wall = true;
    own = heightOf(lean.raised);
  } else if (drawn > 0) {
    // A wall is drawn beside its roof, the higher the more rows of it (drawings/roofs.ts).
    float along = length(u_box) / u_perMeter;
    for (int i = 1; i < 4 && !wall && u_tilt.z <= 0.0; i++) {
      float over = baseAt(mid - u_box * float(i)) - own, rows = max(floor(over * 0.16 / along + 0.5), 1.0);
      wall = over > (own > 0.0 ? 1.6 : 0.6) && float(i) <= rows;
      if (wall) own += over * (1.0 - (float(i) - 0.4) / rows);
    }
    // Its upper edge is a line of its own.
    if (!wall) own = max(own, max(baseAt(mid + 0.5 * u_box), baseAt(mid - 0.5 * u_box)));
  }
  // One house or tree has it a little before the next.
  float mine = own > 0.5 ? (dieOf(cellHash(ivec2(id & 0xffffu, id >> 16u))) - 0.5) * ${float(WAY.own)} : 0.0, facing;
  bool lit = reaches(mid, own, mine, id, what.b, tree, die);
  if (tree) {
    // The half toward the sun has it, and more the higher that is; boughs that stand out, farther in.
    float far = 0.42 + 0.95 / u_fall + 0.05 * bough;
    lit = lit && deep < far + 0.16 * (die - 0.5);
    facing = 1.0 - 1.1 * deep / far;
  } else {
    // A slope is the brighter the more it faces the sun.
    float slope = tall == ${Tall.ground} || wall ? 0.0 : own - baseAt(mid + way * 0.8);
    facing = 0.45 + clamp(1.4 * slope, -0.45, 0.55) + (wall ? 0.35 : 0.0);
    if (lean.what == ${Shown.wall}) {
      float turn = float(lean.turn) * ${float(360 / SHOWN.turns)};
      facing = 0.35 + 0.75 * dot(vec2(cos(radians(turn)), sin(radians(turn))), u_toSun);
      // A slanted sun only brushes a wall that is turned from it.
      lit = lit && facing > 0.3 + 0.1 * die;
    }
  }
  facing = clamp(facing, 0.0, 1.0);

  // What a lamp lights stays as bright as ever, and so does a window with a lamp behind it.
  bool pane = wall && glyph == '"';
  // On a wall that leans such a window is a block, and as bright as the signs are by dusk.
  if (lean.what == ${Shown.wall} && glyph != '"') pane = u_lamps > 0.0 && peak > 0.85;
  float pool = textureLod(u_light, (mid + u_shift) / u_cell / vec2(textureSize(u_light, 0)), 0.0).r * u_lamps;
  float keeps = pane && peak > 0.45 ? 1.0 : lit ? 0.0 : smoothstep(0.08, 0.4, pool);
  vec3 hue = pick.rgb / max(peak, 0.01), ink;
  // The fog has the light of its own (life/fog-light.ts): it stands over the shadows on the ground.
  if (u_fog > 0.0 && u_part == 0 && own <= 0.0 && !wall) {
    vec3 span = u_fogGlow - u_fogDim, off = hue - u_fogDim;
    if (length(off - span * clamp(dot(off, span) / dot(span, span), 0.0, 1.0)) < 0.05) keeps = max(keeps, min(1.0, 2.0 * u_fog));
  }
  // Signals and the season's lights shine by themselves, and those that hang in a tree by dusk.
  if (u_part == ${Marked.stands}) keeps = max(keeps, smoothstep(0.55, 0.8, peak));
  else if (tree && (glyph == '*' || glyph == '+') && hue.g < 0.8) keeps = max(keeps, u_lamps);
  if (lit) {
    // Gold takes over what has little color of its own. Blue with gold in it would be green: it only
    // pales.
    float cold = smoothstep(0.1, 0.5, hue.b - hue.r), full = 1.0 - min(hue.r, min(hue.g, hue.b));
    vec3 warm = hue * mix(vec3(1.0), u_gold, mix(mix(1.0, 0.45, full), 0.12, cold));
    warm = mix(warm / peakOf(warm), mix(u_gold, vec3(1.0, 0.84, 0.74), cold), tree ? 0.15 + 0.45 * facing : mix(mix(0.6, 0.3, full), 0.3, cold));
    ink = warm / peakOf(warm) * min(pow(max(peak, 0.08), 0.34) * (1.12 + 0.4 * facing), 1.0);
    ink = mix(ink, vec3(1.0, 0.92, 0.66), 0.08 + 0.32 * facing * facing);
    if (u_grows[cls] == 1 && u_part == 0 && !tree && !wall && dieOf(hash) < u_strong.x) glyph = fuller(glyph, die);
    // A pane or a sheet of tin sends the sun straight back while it stands just so: for some seconds, and
    // again some minutes on.
    float turn = fract(u_altitude * 0.8 + dieOf(cellHash(here + 77)));
    bool glints = pane ? (hash >> 16u & 3u) == 0u : (tall == ${Tall.roof} || tall == ${Tall.slab}) && !wall && (hash >> 16u & 127u) == 0u;
    if (glints && turn < 0.07 && u_strong.x > 0.5) {
      glyph = turn < 0.02 || turn > 0.05 ? '+' : '*';
      ink = mix(u_gold, vec3(1.0, 0.97, 0.86), 0.6);
    }
    ink = mix(pick.rgb, ink, u_strong.x);
  } else {
    // The sky's light is all it has: cold, and dim, but what is a line stays to be read.
    // Leaves stay green in it.
    vec3 cold = mix(hue, vec3(0.56, 0.52, 1.0), tree ? 0.28 : 0.5) * vec3(0.76, tree ? 0.92 : 0.78, 1.0);
    ink = mix(pick.rgb, cold * peak * (own > 2.0 ? 0.66 : 0.85), u_strong.y);
  }
  o_pick = vec4(mix(ink, pick.rgb, keeps), float(glyph + drawn) / 255.0);
}
`);
