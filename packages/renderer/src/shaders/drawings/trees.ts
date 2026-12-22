/**
 * Trees from above in characters (drawings/trees.ts), one quad each over the picks, from shapes that
 * are painted once (drawings/foliage.ts). A tree is drawn from its trunk's own character outward, so
 * it keeps its characters through a pan. What grows low comes from the same program: stamps, and
 * rows of plants along walls.
 */
import { classId, MAX_CLASSES } from '../../classes';
import { firstForm, FORMS, SORTS, stampOf, type Sort } from '../../drawings/foliage';
import { SUB } from '../../glyphs/select';
import { CellBit } from '../../life/config';
import { FixturePart } from '../../life/fixtures';
import { LampState } from '../../life/lights';
import { SKY, skyNoiseGlsl } from '../../life/sky';
import { LIFE_AGENT_MASK } from '../../life/turn-signals';
import { CellState } from '../../picking';
import { drawingGlsl, letter } from '../drawings';
import { ambientGlsl } from '../glyph';
import { cellHashGlsl } from '../hash';
import { Grow, treePlaceGlsl } from '../trees';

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
  bamboo: ['bamboo', 'bamboo', 5, 0, 0],
} as const satisfies Record<string, readonly [keyof typeof Way, Sort, number, number, number]>;
const NAMES = Object.keys(KINDS) as (keyof typeof KINDS)[];
const Is = Object.fromEntries(NAMES.map((kind, i) => [kind, i])) as Record<keyof typeof KINDS, number>; // prettier-ignore
/** What grows by itself on open ground, and by a house. */
const WILD = ['grass', 'tuft', 'weed', 'tuft', 'shrub', 'bush', 'shrub', 'flowers', 'daisies', 'fern', 'taro', 'bush', 'weed', 'tuft', 'grass', 'fern']; // prettier-ignore
const TENDED = ['pot', 'urn', 'pot', 'taro', 'flowers', 'pot', 'shrub', 'fern'];

/** All that as `inkTreeVertex` reads it. */
export const kindUniforms = {
  u_kinds: Object.values(KINDS).flatMap(([way, sort, leaves]) => [Way[way], firstForm(sort), SORTS[sort], leaves]), // prettier-ignore
  u_hues: Object.values(KINDS).flatMap(([, , , hue, flowers]) => [hue, flowers]),
  u_low: [...WILD, ...TENDED].map((name) => stampOf(name)),
};

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const inkTreeVertex = /* glsl */ `${treePlaceGlsl}
uniform vec2 u_box;
uniform vec2 u_offset;
uniform vec2 u_slots;
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
uniform vec3 u_noonLift;
uniform float u_daylight;
uniform float u_moon;
uniform bool u_litter;                 // what lies under the crowns, before them
uniform int u_stamp;                   // how small the stamps are: 0 to 2
uniform int u_over[${MAX_CLASSES}];
uniform ivec4 u_kinds[${NAMES.length}];           // each kind's way, first form, how many, leaves
uniform vec2 u_hues[${NAMES.length}];             // its hue, and how much of it is in flower
uniform int u_low[${WILD.length + TENDED.length}];              // the stamps of what grows wild, and by a house
uniform float u_cloudCover;
uniform uint u_cloudSeed;
uniform vec2 u_cloudOffset;
flat out vec2 v_trunk;                 // the character it stands in; where a row starts, canvas px
flat out vec3 v_tree;                  // its radius, canvas px; height, m; how much of it is in flower
flat out ivec4 v_form;                 // its way; its form or stamp; its leaves; its seed
flat out vec4 v_turn;                  // its form's turn; a row's direction, and length, canvas px
flat out vec2 v_lean;                  // how far the wind bends its rim, radii
flat out vec3 v_deep;                  // its color in the shade, between, and in the sun
flat out vec3 v_mid;
flat out vec3 v_lit;
flat out vec3 v_bloom;
float cloudShade = 1.0;
${skyNoiseGlsl}
${ambientGlsl}

void main() {
  Tree tree = placeTree();
  vec2 trunk = tree.trunk, heart, size;
  float radius = tree.radius;
  uint more = cellHash(ivec2(tree.seed, 5u)), sort = more >> 24u;
  vec4 dice = vec4(uvec4(more, more >> 6u, more >> 12u, more >> 18u) & 63u) / 64.0;
  int kind = tree.look, way, form;
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  if (u_grow == ${Grow.walls}) {
    // A row of plants along a wall that has a yard before it: the house is on its right.
    vec2 span = (a_tree.zw - a_tree.xy) * u_place.xy;
    float long_ = length(span);
    vec2 dir = span / max(long_, 0.001), out_ = vec2(dir.y, -dir.x);
    // The next tile has the same wall, and the same row along it.
    more = cellHash(ivec2(a_tree.zw - a_tree.xy));
    vec2 along = trunk + out_ * max(u_perMeter, 1.1 * dot(abs(out_), u_box)), mid = along + 0.5 * span;
    if (long_ < 4.0 * u_perMeter || (more & 255u) > 80u || wooded(mid + out_ * 1.6 * u_perMeter) == 0.0) return;
    v_trunk = along + dir * 0.6 * u_perMeter;
    v_turn = vec4(dir, long_ - 1.2 * u_perMeter, 0.0);
    way = ${Way.row};
    form = int(more >> 8u & 7u);
    kind = ${Is.crinkled};
    heart = (mid + u_offset) / u_box;
    size = 0.5 * abs(span) / u_box + 2.5;
  } else {
    if (radius <= 0.0) return;
    v_trunk = floor((trunk + u_offset) / u_box);
    heart = v_trunk + 0.5;
    float wide = radius / u_box.x;     // characters from its trunk to its rim
    size = 1.15 * radius / u_box + 2.0;
    if (u_grow == ${Grow.bushes}) {
      // By a house it is tended, and in pots; elsewhere it comes up by itself.
      vec2 e = vec2(2.2, 0.7) * u_perMeter;
      bool house = u_over[max(groundAt(trunk + e), 0)] == 1 || u_over[max(groundAt(trunk - e), 0)] == 1;
      int one = int(sort & 15u);
      way = ${Way.stamp};
      form = u_low[house && one < ${TENDED.length} ? one + ${WILD.length} : one] + u_stamp;
      size = vec2(4.5, 5.5);
      kind = ${Is.crinkled};
    } else {
      // Woods are mostly round crowns: they are close enough together to be read as one.
      if (u_grow == ${Grow.woods} && kind != ${Is.palm} && (more & 3u) != 0u) kind = ${Is.dome};
      if (kind == ${Is.dome} && sort > 110u) kind = sort < 185u ? ${Is.round} : ${Is.crinkled};
      if (kind == ${Is.tiered} && sort < 110u && radius < 3.6 * u_perMeter) kind = ${Is.banana};
      if (kind == ${Is.umbrella} && sort < 50u) kind = ${Is.bamboo};
      ivec4 is = u_kinds[kind];
      way = is.x;
      form = is.y + int(dice.y * float(is.z));
      bool palm = kind == ${Is.palm};
      if (way == ${Way.umbrella} && wide < 5.5) way = ${Way.leaves};
      if (wide < (palm ? 4.0 : way == ${Way.leaves} ? 3.4 : 0.0)) {
        // Too few characters for a form.
        int small = wide < (palm ? 1.7 : 1.5) ? 2 : wide < (palm ? 2.8 : 2.4) ? 1 : 0;
        way = ${Way.small};
        form = ${stampOf('crown0')} + small + 3 * int(palm ? 4.0 + 3.0 * dice.y : 4.0 * dice.y);
        v_trunk.y += float(2 - small);
        size = wide < 0.9 ? vec2(0.5) : vec2(4.5, 5.5);
      }
    }
    float turn = dice.z * 6.2832;
    v_turn = vec4(cos(turn), sin(turn), -sin(turn), cos(turn));
    if (kind == ${Is.bamboo}) v_turn = vec4(dice.z < 0.5 ? 1.0 : -1.0, 0.0, 0.0, 1.0);
  }
  // Yellow-green in the sun and blue-green in the shade; some trees olive, some fresh, some dark.
  vec2 looks = u_hues[kind];
  float hue = clamp(looks.x + 0.7 * dice.w - 0.28, 0.0, 1.0), full = 0.82 + 0.3 * dice.x;
  // A tree is in a cloud's shadow as a whole: its large shapes will do.
  vec2 ground = u_meterOrigin + (trunk + u_shift) / u_cell * u_meterStep;
  float clouds = skyNoise(ground - u_cloudOffset, ${SKY.coarseCells}, u_cloudSeed ^ ${SKY.coarsePurpose}u) * ${SKY.coarseWeight} + ${SKY.fineWeight / 2};
  cloudShade = 1.0 - ${SKY.shadow} * u_daylight * smoothstep(1.0 - u_cloudCover, 1.0 - u_cloudCover + ${SKY.softness}, clouds);
  vec3 day = daylit(vec3(0.7)) / 0.7;
  v_lit = mix(vec3(0.94, 0.95, 0.42), vec3(0.66, 0.95, 0.56), hue) * (0.5 + 0.5 * full) * day;
  v_mid = mix(vec3(0.5, 0.74, 0.2), vec3(0.24, 0.72, 0.42), hue) * full * day;
  v_deep = mix(vec3(0.16, 0.45, 0.22), vec3(0.06, 0.42, 0.42), hue) * full * day;
  uint petal = more >> 9u & 7u;
  v_bloom = (petal < 3u ? vec3(1.0, 0.34, 0.2) : petal < 5u ? vec3(1.0, 0.82, 0.25) : petal < 7u ? vec3(1.0, 0.42, 0.72) : vec3(0.8, 0.6, 1.0)) * day;
  v_form = ivec4(way, form, u_kinds[kind].w, int(tree.seed & 4095u));
  v_tree = vec3(radius, u_grow == ${Grow.mapped} ? a_tree.w : 0.0, looks.y);
  float gust = 0.5 + 0.5 * sin(dot(ground, u_windDir) * 0.1 - u_time * 1.35);
  v_lean = u_wind * u_windDir * (0.08 * gust * gust + 0.03 * sin(u_time * (1.1 + 0.5 * dice.x) + dice.x * 40.0));
  if (u_litter) size *= 1.35;
  vec2 at = heart + (vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0) * size;
  gl_Position = vec4(at / u_slots * 2.0 - 1.0, 0.0, 1.0);
}
`;

/** Lets a shader name its characters as C does, by a letter between quotes. */
const lettered = (glsl: string) =>
  glsl.replace(/'(.)'/g, (_, character: string) => `${letter(character)}`);

export const inkTreeFragment = lettered(/* glsl */ `${drawingGlsl}
flat in vec2 v_trunk;
flat in vec3 v_tree;
flat in ivec4 v_form;
flat in vec4 v_turn;
flat in vec2 v_lean;
flat in vec3 v_deep;
flat in vec3 v_mid;
flat in vec3 v_lit;
flat in vec3 v_bloom;
uniform sampler2D u_forms;             // drawings/foliage.ts
uniform int u_over[${MAX_CLASSES}];    // 1: a roof, over a crown that is no taller; 2: a sign, over it all
uniform bool u_wooded[${MAX_CLASSES}]; // the ground that what grows low keeps to
uniform sampler2D u_baseClass;         // the sub-cells without the crowns
uniform sampler2D u_baseAttr;
uniform sampler2D u_glyphs;
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
uniform sampler2D u_light;
uniform vec3 u_sun;                    // toward it: east, south, up
uniform float u_lamps;
uniform int u_grow;
uniform bool u_litter;
uniform bool u_held;                   // the legend has the trees in focus
${cellHashGlsl}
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

void main() {
  vec2 at = middle();
  vec4 seen = sceneAt(at, 1.0);
  if (sparked(seen)) discard;
  vec2 inCells = (at + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  ivec2 sub = clamp(ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_baseClass, 0) - 1);
  int ground = int(texelFetch(u_baseClass, sub, 0).r * 255.0 + 0.5);
  vec4 under = texelFetch(u_glyphs, cell, 0);
  int sign_ = int(under.g * 255.0 + 0.5) & 63;
  // What grows low keeps to open ground; over a crown are taller roofs, signs and birds.
  if (u_litter || u_grow >= ${Grow.bushes}) { if (!u_wooded[ground]) discard; }
  else {
    float roof = texelFetch(u_baseAttr, sub, 0).r * 255.0;
    if (u_over[sign_] == 2 || (u_over[ground] == 1 && roof > 0.0 && v_tree.y <= roof + 0.01)) discard;
    if ((int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) == ${CellBit.bird}) discard;
  }

  int way = v_form.x, glyph = -1;
  ivec2 slot = ivec2(floor(gl_FragCoord.xy) - v_trunk);
  uint speck = cellHash(way == ${Way.row} ? site() : slot + ivec2(v_form.w, 77));
  float grain = float(speck & 255u) / 255.0, light = 0.5, bloom = 0.0, wood = 0.0;
  bool leaves = false;
  vec2 sun = u_sun.xy;
  if (way == ${Way.small} || way == ${Way.stamp}) {
    slot += ivec2(4, 5);
    if (u_litter || slot.x < 0 || slot.x > 7 || slot.y < 0 || slot.y > 5) discard;
    vec4 stamp = bottom(v_form.y * 8 + slot.x, 6 - slot.y);
    glyph = glyphOf(stamp);
    if (glyph == 0) discard;
    if (way == ${Way.small}) {
      leaves = glyph == '%';
      light = 0.52 + 0.45 * dot(vec2(slot - ivec2(4, 3 + v_form.y % 3)) * u_box, sun) / v_tree.x + (grain - 0.5) * 0.2;
      if (glyph == '*') light = 1.0;
    } else {
      light = stamp.r;
      bloom = stamp.g;
      wood = stamp.b;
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
    vec2 p = vec2(slot) * u_box / radius;
    p -= v_lean * min(dot(p, p), 1.4);
    bool leafy = way < ${Way.fronds};
    vec4 form = formAt(v_form.y, p);
    if (way == ${Way.umbrella} && !u_litter && (speck & 3u) != 0u) {
      // Its limbs show through its leaves.
      vec4 limb = formAt(v_form.y + ${SORTS.umbrella}, p);
      if (limb.a > 0.0 && abs(limb.r - 0.5) * radius < 0.5 * thick(facing(limb))) {
        form = limb;
        leafy = false;
        wood = 1.0;
      }
    }
    // Its rim, or the rib of its frond: which way that faces, and how far off it is, px.
    vec2 n = facing(form);
    float off = (form.r - 0.5) * radius;
    glyph = stroke(leafy ? n / max(length(n), 0.01) : n, off, leafy);
    // Outside it, one character off on the side away from the sun.
    bool shaded = leafy && off > 0.0 && formAt(v_form.y, p + sign(sun) * step(0.38, abs(sun)) * u_box / radius).r < 0.5;
    if (u_litter) {
      // It stands off the ground in a ring of shade, and leaves have fallen about it.
      if (!leafy) discard;
      if (off < 1.4 * u_box.x || shaded) glyph = ' ';
      else if (grain < 0.26 - 0.5 * off / radius) {
        glyph = grain < 0.05 ? ''' : grain < 0.1 ? ',' : '.';
        bloom = v_tree.z;
        wood = 1.0 - bloom;
        light = 0.4;
      } else discard;
    } else if (leafy) {
      if (glyph >= 0 || off < 0.0) {
        leaves = glyph < 0;
        glyph = max(glyph, 0);
        // In the shade of what stands higher toward the sun.
        float shade = formAt(v_form.y, p + sun * max(0.13, 0.8 * u_box.x / radius)).a - form.a;
        light = 0.5 + 0.5 * dot(n, sun) + 0.35 * (form.a - 0.5) - clamp(shade * 5.0, 0.0, 0.55) + (grain - 0.5) * 0.22;
      } else if (shaded) glyph = ' ';
    } else {
      int along = glyphOf(form);
      float t = float((along - 1) & 127) / 126.0;
      light = 1.0 - 0.4 * t;
      if (along == 0) glyph = -1;
      else if (way == ${Way.bamboo}) {
        // Culms, and fine leaves about their tips that catch the light.
        light = 0.4 + 0.6 * t;
        if (glyph < 0 && along < 129 && grain < 0.75) glyph = grain < 0.3 ? ''' : grain < 0.55 ? ',' : '\`';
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
      // Its own lights hang in it.
      vec2 heart = (vec2(cell) + 0.5) * u_cell - u_shift;
      if (all(lessThanEqual(abs(at - heart), 0.5 * u_box))) {
        vec3 shine = sceneAt(heart, 0.0).rgb;
        put('*', shine / max(max(shine.r, max(shine.g, shine.b)), 0.2), seen);
        return;
      }
    }
  }

  int tone = light < 0.34 ? 0 : light < 0.68 ? 1 : 2;
  if (leaves) {
    glyph = glyphOf(bottom(v_form.z * 12 + tone * 4 + int(speck >> 8u & 3u), 0));
    if (float(speck >> 10u & 255u) / 255.0 < v_tree.z * 0.5 * float(tone)) {
      glyph = tone > 1 ? '@' : '*';
      bloom = 1.0;
    }
  }
  vec3 color = tone == 0 ? v_deep : tone == 1 ? v_mid : v_lit;
  color = mix(color, v_bloom * (0.6 + 0.2 * float(tone)), bloom);
  color = mix(color, dot(v_mid, vec3(1.0)) * vec3(0.42, 0.31, 0.22) * (0.6 + 0.4 * float(tone)), wood);
  if (u_lamps > 0.0) {
    int lamp = int(texelFetch(u_light, cell, 0).g * 255.0 + 0.5) & 7;
    if (lamp != ${LampState.beam} && lamp != ${LampState.dead})
      color *= 1.0 + vec3(2.4, 1.7, 0.9) * texture(u_light, inCells / vec2(textureSize(u_light, 0))).r * u_lamps;
  }
  int state = int(under.b * 255.0 + 0.5) & 3;
  if (state != ${CellState.none} && (sign_ == ${classId('tree')} || sign_ == ${classId('tree_crown')})) color = mix(color, u_accent, state == ${CellState.hover} ? 0.25 : 0.5);
  // The scene has no mapped crowns to say so.
  if (u_grow == ${Grow.mapped}) seen.a = float(u_held);
  // Brighter than a character can be, it keeps its hue.
  put(glyph, color / max(1.0, max(color.r, max(color.g, color.b))), seen);
}
`);

/** What grows in rows and beds, and the floor of a wood, over their own ground (`classAt`). */
export const bedFragment = lettered(/* glsl */ `${drawingGlsl}
uniform sampler2D u_life;
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
${cellHashGlsl}
void main() {
  vec2 at = middle();
  int cls = classAt(at);
  bool field = cls == ${classId('farmland')}, hedge = cls == ${classId('shrubs')}, bed = cls == ${classId('planting')};
  if (!field && !hedge && !bed && cls != ${classId('trees')}) discard;
  if ((int(texelFetch(u_life, ivec2((at + u_shift) / u_cell), 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) != 0) discard;
  // Its light and its color over a few characters, without the scene's own glyphs.
  vec4 seen = sceneAt(at, log2(u_box.x));
  if (sparked(seen)) discard;
  ivec2 here = site();
  uint h = cellHash(here);
  float grain = float(h & 255u) / 255.0;
  float light = clamp(sqrt(lightOf(seen.rgb) * 3.0), 0.25, 1.0);
  vec3 hue = seen.rgb / max(max(seen.r, max(seen.g, seen.b)), 0.02);
  bool even = (here.y & 1) == 0;
  int glyph = grain < 0.2 ? ',' : grain < 0.35 ? '.' : ' ';
  vec3 color = vec3(0.3, 0.46, 0.22) * light;
  if (hedge) {
    glyph = grain < 0.75 ? '%' : '"';
    color = mix(vec3(0.26, 0.74, 0.3), vec3(0.5, 0.98, 0.4), float(h >> 8u & 255u) / 255.0) * light;
  } else if (bed) {
    // Rows of one flower or vegetable to a bed, and bare earth to walk on between the beds.
    uint kind = cellHash(here >> ivec2(4, 2)) & 7u;
    bool plant = ((here.x + here.y) & 1) == 0;
    if ((here.x & 15) == 15 || (here.y & 3) == 3) {
      glyph = grain < 0.5 ? '.' : grain < 0.6 ? ',' : ' ';
      color = vec3(0.6, 0.45, 0.3) * light;
    } else if (kind < 5u) {
      glyph = plant ? (grain < 0.7 ? '*' : 'o') : grain < 0.7 ? '"' : ',';
      color = (!plant ? vec3(0.34, 0.74, 0.3) : kind < 2u ? vec3(1.0, 0.45, 0.68) : kind < 3u ? vec3(1.0, 0.84, 0.3) : kind < 4u ? vec3(1.0, 0.4, 0.28) : vec3(0.92, 0.9, 1.0)) * light;
    } else {
      glyph = kind < 6u ? (plant ? '@' : ' ') : kind < 7u ? (plant ? '|' : '/') : plant ? '%' : '.';
      color = mix(vec3(0.36, 0.9, 0.5), vec3(0.7, 1.0, 0.35), grain) * light;
    }
  } else if (field) {
    // Rows, and the gusts that run over them.
    float wave = sin(dot(vec2(here), u_windDir) * 0.22 - u_time * 1.6) * u_wind;
    bool wet = hue.b > hue.g;
    // Close enough, a tuft of three strokes to a plant; farther, a mark.
    bool tufts = u_box.x < 0.65 * u_perMeter;
    int part = (here.x + (tufts && (here.y & 2) == 0 ? 2 : 0)) & 3;
    if (!even) glyph = wet ? ((here.x + here.y / 2) % 3 == 0 ? '~' : '-') : (here.x & 1) == 1 ? '.' : ' ';
    else if (tufts) glyph = part == 3 ? ' ' : wave > 0.45 ? (u_windDir.x > 0.0 ? '/' : '\\') : part == 0 ? '\\' : part == 1 ? '|' : '/';
    else glyph = (here.x & 1) == 1 ? ' ' : wave > 0.35 ? ''' : '"';
    color = (even ? mix(vec3(0.5, 0.95, 0.35), hue, wet ? 0.0 : 0.45) * (0.85 + 0.25 * wave) : hue * 0.6) * light;
  }
  put(glyph, min(color, vec3(1.0)), seen);
}
`);
