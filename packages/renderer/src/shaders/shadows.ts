/**
 * The shadow layer (shadows.ts): what buildings and trees cast by day, in their own shapes and at the
 * screen's own resolution, over the finished ground and under the crowns. Two small programs, each
 * submitted on its own (optional-programs.ts):
 *
 * - The casts draw every wall (raster/wall-records.ts) and tree (raster/tree-records.ts) as a quad
 *   into a screen-size target, blended by MAX, so whatever overlaps joins without darkening twice.
 *   Red is a building's shadow, paler toward its tip; green the height that shadow still has over the
 *   ground there (`packHigh`), which says which roofs it climbs; blue a tree's; alpha the foot of a wall.
 * - The composite multiplies the frame by it once: cool shade with rows of characters in it, sun
 *   where the leaves let it through, and a dark foot to every wall.
 */
import { MAX_CLASSES } from '../classes';
import { SUB } from '../glyphs/select';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { CellBit } from '../life/config';
import { cloudGlsl, cloudUniformsGlsl } from './glyph';
import { cellHashGlsl } from './hash';
import { INK_COLUMNS, INK_ROWS, INK_SETS, inkStart } from './ink';
import { RoadCover } from './roads';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const CAST = {
  /** A shadow's edge: how wide where it leaves the wall, and how much wider for each m from it, m. */
  soft: [0.1, 0.055],
  /** How much paler its tip is than its foot. */
  tip: 0.35,
  /** How far a wall darkens the ground at its foot, by its height, m. */
  foot: [0.22, 0.5, 1.7],
  /** Leaves: crown middle by the tree's height, half a crown's depth, and a palm's middle. */
  crown: [0.68, 0.24, 0.88],
  /** A leaf's blur where the shadow starts, and for each m from it, m. */
  blur: [0.05, 0.012],
  /** How much of a shadow a cloud leaves. */
  cloud: 0.6,
  /** The shadow heights' scale, m: finest near the ground. */
  high: 16,
} as const;

/** The stamps a crown's shadow is cut from (shadows.ts `leafStamps`). */
export const LEAF = { size: 256, columns: 4, rows: 2, leafy: 5, palms: 2, reach: 0.86 } as const;

export const castVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
layout(location = 0) in vec4 a_who;    // a wall's ends, or a tree's trunk, radius (tile units) and height (m)
layout(location = 1) in vec2 a_more;   // the wall's height (m); the tree's seed and mapped kind

uniform int u_cast;                    // 0 walls, 1 trees, 2 a lattice of trees over mapped woods
uniform vec4 u_place;                  // tile units to device px: scale, offset
uniform vec2 u_size;
uniform float u_perMeter;              // device px
uniform vec3 u_fall;                   // the way shadows fall (east, south), and m of it to a m of height
uniform float u_reach;                 // the longest, m
uniform float u_least;                 // a tree's smallest radius, m
uniform float u_mix[6];                // as the crowns' own (shaders/trees.ts)
uniform ivec3 u_lattice;
uniform float u_apart;
uniform float u_come;
uniform bool u_wooded[${MAX_CLASSES}];
uniform sampler2D u_baseClass;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
out vec2 v_at;                         // m along the fall and across it, from the wall's start or the trunk
flat out vec2 v_wall;                  // its other end
flat out vec4 v_long;                  // a wall's shadow, height, foot; a crown's middle, half length, radius
flat out vec2 v_turn;
flat out vec3 v_leaf;                  // the stamp's slot; its texels to a m; 1 for a palm
${cellHashGlsl}
bool wooded(vec2 at) {
  ivec2 size = textureSize(u_baseClass, 0);
  ivec2 sub = ivec2(floor((at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0)));
  if (any(lessThan(sub, ivec2(0))) || any(greaterThanEqual(sub, size))) return false;
  return u_wooded[int(texelFetch(u_baseClass, sub, 0).r * 255.0 + 0.5)];
}

void main() {
  vec2 from = a_who.xy * u_place.xy + u_place.zw;
  vec2 dir = u_fall.xy;
  vec4 box;
  if (u_cast == 0) {
    vec2 span = ((a_who.zw - a_who.xy) * u_place.xy) / u_perMeter;
    vec2 across = vec2(-dir.y, dir.x);
    float foot = clamp(a_more.x * ${float(CAST.foot[0])}, ${float(CAST.foot[1])}, ${float(CAST.foot[2])});
    float long_ = min(a_more.x * u_fall.z, u_reach);
    // Only the walls turned from the sun cast: whatever the others would shade lies in their shadow
    // or under the roof. Those darken the ground at their foot alone.
    v_wall = vec2(dot(span, dir), dot(span, across));
    if (v_wall.y <= 0.0 || long_ <= 0.0) {
      dir = normalize(span);
      v_wall = vec2(length(span), 0.0);
      long_ = 0.0;
    }
    v_long = vec4(long_, a_more.x, foot, 0.0);
    float edge = max(foot, ${float(CAST.soft[0])} + ${float(CAST.soft[1])} * long_ + 1.0 / u_perMeter);
    box = vec4(min(0.0, v_wall.x) - edge, -edge, max(0.0, v_wall.x) + long_ + edge, v_wall.y + edge);
    v_turn = vec2(1.0, 0.0);
    v_leaf = vec3(0.0);
  } else {
    float radius = max(a_who.z * u_place.x / u_perMeter, u_least);
    float high = a_who.w;
    uint seed = uint(a_more.x + 0.5);
    int kind = int(a_more.y + 0.5);
    if (u_cast == 2) {
      // The same trees as the crowns' (shaders/trees.ts).
      ivec2 site = u_lattice.xy + ivec2(gl_InstanceID % u_lattice.z, gl_InstanceID / u_lattice.z);
      ivec2 same = site & (int(${SKY.wrap}.0 / u_apart + 0.5) - 1);
      int bits = same.x | same.y;
      uint h = cellHash(same / max(bits & -bits, 1));
      vec2 dice = vec2(float(h & 255u), float((h >> 8u) & 255u)) / 255.0;
      bool fresh = (bits & 1) != 0;
      float share = fresh ? u_come : 2.0 - u_come;
      from = ((vec2(site) + (dice - 0.5) * 0.7 * (fresh ? 1.0 : share)) * u_apart - u_meterOrigin) / u_meterStep * u_cell - u_shift;
      radius = wooded(from) ? u_apart * (0.56 + 0.34 * float((h >> 16u) & 255u) / 255.0) * share * 0.85 : 0.0;
      high = 9.0 + 3.0 * dice.x;
      seed = h & 0xffffffu;
      kind = 0;
    }
    float dice = float(seed & 1023u) / 1024.0;
    int look = 0;
    for (int i = 0; i < 5; i++) if (dice >= u_mix[i]) look = i + 1;
    if (kind == 1) look = 4;
    else if (kind == 2) look = 5;
    else if ((kind == 3 && look > 3) || (u_cast == 2 && look > 2)) look = 0;
    bool palm = look == 4;
    float ratio = min(u_fall.z, u_reach / high);
    float mid = high * (palm ? ${float(CAST.crown[2])} : ${float(CAST.crown[0])}) * ratio;
    // A round crown's shadow is as much longer as the sun is low; a palm's fronds lie flat.
    float half_ = length(vec2(radius, (palm ? 0.06 : ${float(CAST.crown[1])}) * high * ratio));
    v_long = vec4(mid, half_, radius, high);
    float turn = float(seed >> 10u & 255u) * 0.0245437;
    v_turn = vec2(cos(turn), sin(turn));
    int slot = look < 4 ? int(seed >> 18u) % ${LEAF.leafy} : palm ? ${LEAF.leafy} + int(seed >> 18u) % ${LEAF.palms} : ${LEAF.leafy + LEAF.palms};
    v_leaf = vec3(float(slot), ${float((LEAF.size * LEAF.reach) / 2)} / max(radius, 0.01), palm ? 1.0 : 0.0);
    float edge = 1.0 / ${float(LEAF.reach)};
    box = vec4(min(-0.3, mid - half_ * edge), -radius * edge, mid + half_ * edge, radius * edge);
    if (radius <= 0.0) box = vec4(0.0);
    v_wall = vec2(0.0);
  }
  v_at = mix(box.xy, box.zw, vec2(gl_VertexID & 1, gl_VertexID >> 1));
  vec2 p = (from + (dir * v_at.x + vec2(-dir.y, dir.x) * v_at.y) * u_perMeter) / u_size;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

export const castFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 v_at;
flat in vec2 v_wall;
flat in vec4 v_long;
flat in vec2 v_turn;
flat in vec3 v_leaf;
uniform int u_cast;
uniform float u_perMeter;
uniform float u_back;          // how far under its own roof a shadow starts, m: the cells' edges are coarse
uniform sampler2D u_leaves;
out vec4 o_cast;

float packHigh(float m) { return m / (m + ${float(CAST.high)}); }

void main() {
  float px = 1.0 / u_perMeter;
  if (u_cast == 0) {
    vec2 b = v_wall;
    float wide = length(b);
    float away = length(v_at - b * clamp(dot(v_at, b) / (wide * wide), 0.0, 1.0));
    float side = dot(v_at, vec2(b.y, -b.x)) / wide;
    float foot = side > -u_back ? max(0.0, 1.0 - max(away, 0.0) / v_long.z) : 0.0;
    float shade = 0.0, high = 0.0;
    if (b.y > 0.0) {
      // The wall swept along the fall. Its edge is soft outward only, so that two walls' meet whole.
      float y = clamp(v_at.y, 0.0, b.y);
      float x = v_at.x - b.x * y / b.y;
      float slant = max(b.y / wide, 0.25);
      float from = clamp(x, 0.0, v_long.x);
      float off = length(vec2(max(x - v_long.x, 0.0) * slant, v_at.y - y));
      float soft = max(${float(CAST.soft[0])} + ${float(CAST.soft[1])} * from, px);
      shade = x * wide < -u_back * b.y ? 0.0 : 1.0 - smoothstep(0.0, soft, off);
      float t = from / v_long.x;
      high = shade > 0.0 ? packHigh(v_long.y * (1.0 - t)) : 0.0;
      shade *= 1.0 - ${float(CAST.tip)} * t;
    }
    if (shade + foot <= 0.0) discard;
    o_cast = vec4(shade, high, 0.0, foot * foot);
    return;
  }
  vec2 q = vec2((v_at.x - v_long.x) / v_long.y, v_at.y / v_long.z);
  q = vec2(q.x * v_turn.x - q.y * v_turn.y, q.x * v_turn.y + q.y * v_turn.x) * ${float(LEAF.reach)};
  float far = max(v_at.x, 0.0);
  float blur = max(${float(CAST.blur[0])} + ${float(CAST.blur[1])} * far, px);
  vec2 slot = vec2(mod(v_leaf.x, ${LEAF.columns}.0), floor(v_leaf.x / ${LEAF.columns}.0));
  vec2 uv = (slot + 0.5 + 0.5 * q) / vec2(${LEAF.columns}.0, ${LEAF.rows}.0);
  bool on = all(lessThan(abs(q), vec2(1.0)));
  float leaves = on ? textureLod(u_leaves, uv, clamp(log2(blur * v_leaf.y), 0.0, 5.0)).r : 0.0;
  // The crown without its gaps: the ground there still has a height of shade, for the sun's flecks.
  bool within = on && textureLod(u_leaves, uv, 5.0).r > 0.62;
  // The trunk's, from its foot to the leaves.
  float thick = (v_leaf.z > 0.5 ? 0.16 : 0.1 + 0.03 * v_long.z) * (1.0 - 0.4 * far / max(v_long.x, 0.1));
  float soft = max(0.5 * blur, 0.5 * px);
  float trunk = v_at.x < v_long.x && v_at.x > 0.0 ? 0.85 * smoothstep(thick + soft, thick - soft, abs(v_at.y)) : 0.0;
  float shade = max(leaves, trunk);
  if (shade < 0.01 && !within) discard;
  o_cast = vec4(0.0, within || shade > 0.15 ? packHigh(v_long.w * ${float(CAST.crown[0])}) : 0.0, shade, 0.0);
}
`;

export const shadowFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_casts;     // what the first program drew
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
uniform sampler2D u_glyphs;
uniform sampler2D u_overlay;
uniform sampler2D u_life;
uniform int u_covers[${MAX_CLASSES}];
uniform float u_height;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_labelShift;
uniform vec2 u_labelCell;
uniform float u_perMeter;
uniform float u_daylight;
uniform float u_rain;
uniform float u_sunny;         // 0-1: how high the sun stands
uniform float u_strength;
uniform vec3 u_tint;           // what full shade leaves of the frame
uniform vec3 u_sunlit;         // and none of it
uniform vec3 u_letter;         // and of its characters
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
uniform ivec4 u_road;          // the streets' classes, which have characters of their own
uniform sampler2D u_atlas;
uniform vec2 u_row;            // the way the shade's rows of characters run
uniform vec3 u_wide;           // their width at the two sizes on screen, m; 0-1: the second's share
uniform vec2 u_lod;
${cloudUniformsGlsl}
out vec4 o_color;              // the frame times twice this
${cellHashGlsl}
${skyNoiseGlsl}
${cloudGlsl}

void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  vec2 inCells = (screen + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  vec4 cast_ = texelFetch(u_casts, at, 0);
  // Leaves stir: their shadow is read a little to the side.
  vec2 m = u_meterOrigin + inCells * u_meterStep;
  vec2 sway = u_wind * (u_windDir * sin(dot(m, u_windDir) * 0.35 - u_time * 1.5) + vec2(-u_windDir.y, u_windDir.x) * 0.6 * sin(m.x * 1.3 + m.y * 0.9 + u_time * 2.3));
  vec2 size = vec2(textureSize(u_casts, 0));
  float leaves = textureLod(u_casts, (gl_FragCoord.xy + vec2(sway.x, -sway.y) * 0.07 * u_perMeter) / size, 0.0).b;
  ivec2 sub = ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0));
  int cls = int(texelFetch(u_subClass, sub, 0).r * 255.0 + 0.5) & 63;
  int cover = u_covers[cls];
  float roof = cover == ${RoadCover.standing} ? texelFetch(u_subAttr, sub, 0).r * 255.0 : 0.0;
  bool gone = cover == ${RoadCover.over} || u_covers[int(texelFetch(u_glyphs, cell, 0).g * 255.0 + 0.5) & 63] == ${RoadCover.cell}
    || (int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) == ${CellBit.bird};
  gone = gone || any(greaterThan(texelFetch(u_overlay, ivec2((screen + u_labelShift) / u_labelCell), 0).rg, vec2(0.0)));
  if (gone) discard;
  float shade = max(cast_.r, leaves * 0.92), foot = cast_.a;
  if (roof > 0.0) {
    // It climbs the roofs that stand lower than it does there.
    float over = 0.0;
    vec2 step_ = vec2(0.22 * u_perMeter + 0.5, 0.0) / size;
    for (int i = 0; i < 4; i++) {
      vec2 to = float(i & 2) * step_ - step_;
      float g = textureLod(u_casts, gl_FragCoord.xy / size + ((i & 1) == 0 ? to.xy : to.yx * size.x / size.y), 0.0).g;
      over += 0.25 * smoothstep(roof + 0.3, roof + 0.9, ${float(CAST.high)} * g / (1.0 - min(g, 0.95)));
    }
    shade *= over;
    foot = 0.0;
  }
  // What the sun itself gives here: some of it under a cloud, less in rain, none at night.
  float open_ = u_daylight > 0.0 ? clamp((cloudAt(inCells) - 1.0) / ${float(SKY.shadow)} / u_daylight + 1.0, 0.0, 1.0) : 0.0;
  float sun = u_sunny * u_daylight * mix(${float(CAST.cloud)}, 1.0, open_) * (1.0 - 0.7 * u_rain);
  // Characters in it, heavier toward what casts it: the ASCII map's own hatching.
  float ink = 0.0;
  if (shade > 0.05 && roof <= 0.0 && all(notEqual(u_road, ivec4(cls)))) {
    for (int i = 0; i < 2; i++) {
      float share = i == 0 ? 1.0 - u_wide.z : u_wide.z;
      if (share <= 0.0) continue;
      vec2 gap = (i == 0 ? u_wide.x : u_wide.y) * vec2(1.0, 1.25);
      vec2 stand = vec2(dot(m, u_row), dot(m, vec2(-u_row.y, u_row.x))) / gap;
      vec2 slot = floor(stand);
      float die = float(cellHash(ivec2(slot)) & 255u) / 255.0;
      int glyph = ${inkStart.roof} + int(clamp(shade * 0.9 - 0.25 + 0.25 * die, 0.0, 0.99) * ${INK_SETS.roof.length}.0);
      vec2 uv = clamp(0.5 + (stand - slot - 0.5) * vec2(0.9, 0.88), 0.02, 0.98);
      ink += share * textureLod(u_atlas, (vec2(glyph % ${INK_COLUMNS}, glyph / ${INK_COLUMNS}) + uv) / vec2(${INK_COLUMNS}.0, ${INK_ROWS}.0), i == 0 ? u_lod.x : u_lod.y).r;
    }
  }
  // Under trees the leaves' own shapes say it already.
  ink *= cast_.r >= leaves ? 1.0 : 0.35;
  shade *= sun;
  float fleck = roof <= 0.0 && cast_.g > 0.0 ? 1.0 - smoothstep(0.0, 0.6 * sun, shade) : 0.0;
  vec3 light = mix(roof > 0.0 ? vec3(1.0) : mix(vec3(1.0), u_sunlit, sun), u_tint, shade);
  // The sun's flecks through the leaves, and the lit side of an edge.
  light *= 1.0 + vec3(0.6, 0.46, 0.18) * fleck * sun;
  light = mix(light, u_letter, ink * min(shade * 1.3, 0.65));
  light *= 1.0 - foot * mix(0.38, 0.3, shade);
  o_color = vec4(0.5 * mix(vec3(1.0), light, u_strength), 1.0);
}
`;
