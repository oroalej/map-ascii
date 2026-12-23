/**
 * Where the trees stand (trees.ts), for whatever draws them: shaders/drawings/trees.ts, and the
 * small program here that puts the ground back over the cells' own crowns before they do.
 */
import { MAX_CLASSES } from '../classes';
import { SUB } from '../glyphs/select';
import { FixturePart } from '../life/fixtures';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { ambientGlsl, cloudGlsl, cloudUniformsGlsl } from './glyph';
import { cellHashGlsl } from './hash';
import { roadDistanceGlsl } from './roads';

/** What the instances are (`u_grow`): a tile's trees, a wood's, bushes, or a tile's walls. */
export const Grow = { mapped: 0, woods: 1, bushes: 2, walls: 3 } as const;

/**
 * The dice of a bush, which the legend throws as well (in-view.ts `plantsShow`): what is added to
 * its `site` and to that of its patch (`lush`) before they are hashed, and to its own hash for its
 * `sort`; the `share` of plots with one, at least and up to how much more; where it stands on its
 * plot (`off`); its `radius`, m; and how far from it a `house` makes it a garden's, m.
 */
export const BUSH = {
  site: [311, 97],
  lush: [17, 53],
  sort: 5,
  share: [0.03, 0.5],
  off: [0.2, 0.6],
  radius: [0.55, 0.9],
  house: [2.2, 0.7],
} as const;

/**
 * Where each instance's tree stands, how large it is and what it looks like: a tile's records, or
 * with none, the woods and the bushes. All its lengths are in the px of the view it is given.
 */
export const treePlaceGlsl = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_tree;   // trunk and radius, tile units; height, m
layout(location = 1) in vec2 a_kind;   // seed; mapped kind

uniform vec4 u_place;                  // tile units to device px: scale, offset
uniform float u_least;                 // the smallest radius drawn, device px
uniform float u_mix[6];                // up to which share of the dice each look goes
uniform int u_grow;                    // what they are
uniform ivec3 u_lattice;               // its first column and row, and how many columns are drawn
uniform float u_apart;                 // between its trees, m
uniform float u_come;                  // 0-1: how far the newest ones have grown in
uniform bool u_wooded[${MAX_CLASSES}];
uniform sampler2D u_baseClass;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform float u_perMeter;              // device px
${cellHashGlsl}
// The ground's class there; off the screen, what is at its edge.
int groundAt(vec2 at) {
  vec2 sub = (at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  return int(texelFetch(u_baseClass, clamp(ivec2(sub), ivec2(0), textureSize(u_baseClass, 0) - 1), 0).r * 255.0 + 0.5);
}
float wooded(vec2 at) { return u_wooded[groundAt(at)] ? 1.0 : 0.0; }
struct Tree { vec2 trunk; float radius; uint seed; int look; };
Tree placeTree() {
  vec2 trunk = a_tree.xy * u_place.xy + u_place.zw;
  float radius = max(a_tree.z * u_place.x, u_least);
  uint seed = uint(a_kind.x + 0.5);
  int kind = int(a_kind.y + 0.5);
  if (u_grow == ${Grow.woods} || u_grow == ${Grow.bushes}) {
    bool wood = u_grow == ${Grow.woods};
    int row = gl_InstanceID / u_lattice.z;
    ivec2 site = u_lattice.xy + ivec2(gl_InstanceID - row * u_lattice.z, row);
    // The meters wrap, and the sites with them.
    ivec2 same = site & (int(${SKY.wrap}.0 / u_apart + 0.5) - 1);
    // A wood's site keeps its dice from one lattice level to the next.
    int bits = same.x | same.y;
    uint h = cellHash(wood ? ivec2(vec2(same) / float(max(bits & -bits, 1))) : same + ivec2(${BUSH.site.join()}));
    vec3 dice = vec3(uvec3(h, h >> 8u, h >> 16u) & 255u) / 255.0;
    vec2 off = ${BUSH.off[0]} + ${BUSH.off[1]} * dice.xy;
    if (wood) {
      // The trees already there shrink to make room for the new ones between them.
      bool fresh = (bits & 1) != 0;
      float share = fresh ? u_come : 2.0 - u_come;
      off = (dice.xy - 0.5) * 0.7 * (fresh ? 1.0 : share);
      radius = u_apart * u_perMeter * (0.56 + 0.34 * dice.z) * share;
    } else radius = u_perMeter * (${BUSH.radius[0]} + ${BUSH.radius[1]} * dice.z * dice.z) * u_come;
    trunk = ((vec2(site) + off) * u_apart - u_meterOrigin) / u_meterStep * u_cell - u_shift;
    vec2 e = vec2(radius * (wood ? 0.5 : 1.0));
    float within = wooded(trunk + e) + wooded(trunk - e);
    // A wood's trees are smaller at its edge. Bushes stand clear of it, here and there, and more of them
    // where the noise of it is high.
    float lush = float(cellHash((same >> 2) + ivec2(${BUSH.lush.join()})) & 255u) / 255.0;
    if (wood) radius *= 0.6 + 0.2 * within;
    else if (within < 2.0 || float(h >> 24u) / 255.0 > ${BUSH.share[0]} + ${BUSH.share[1]} * lush * lush * lush) radius = 0.0;
    radius *= wooded(trunk);
    seed = h & 0xffffffu;
    kind = 0;
  }
  float dice = float(seed & 1023u) / 1024.0;
  int look = 0;
  for (int i = 0; i < 5; i++) if (dice >= u_mix[i]) look = i + 1;
  // Blossom and palms are rarer in the woods than in town. Where the map says what a tree is, that
  // comes first: a mapped broadleaf is any of the leafy looks.
  if (u_grow == ${Grow.woods} && look > 2 && (seed >> 10u & 3u) > 0u) look = int(seed >> 12u) & 1;
  if (kind == 1) look = 4;
  else if (kind == 2) look = 5;
  else if (kind == 3 && look > 3) look = int(seed >> 10u) & 1;
  return Tree(trunk, radius, seed, look);
}
`;

export const clearVertex = /* glsl */ `#version 300 es
precision highp float;
layout(location = 0) in vec4 a_tree;   // as above
uniform vec4 u_place;
uniform float u_least;
uniform vec2 u_size;

void main() {
  // The cells' own crowns swing past their rim.
  vec2 corner = vec2(gl_VertexID & 1, gl_VertexID >> 1) * 2.0 - 1.0;
  float radius = 1.5 * max(a_tree.z * u_place.x, u_least) + 3.0;
  vec2 p = (a_tree.xy * u_place.xy + u_place.zw + corner * radius) / u_size;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

export const clearFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform int u_crown;           // the crowns' class
uniform vec4 u_ground[${MAX_CLASSES}]; // each class's fill pigment, and its share
uniform int u_over[${MAX_CLASSES}];    // what a crown goes under: 1 where it stands, 2 in its whole cell
uniform vec3 u_background;
uniform sampler2D u_road;
uniform bool u_hasRoad;
uniform float u_outside;
uniform float u_scale;
uniform sampler2D u_baseClass; // the sub-cells without the crowns
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
uniform sampler2D u_glyphs;
uniform sampler2D u_shade;
uniform sampler2D u_fixtures;
uniform float u_height;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_dpr;
uniform vec3 u_noonLift;
uniform float u_daylight;
uniform float u_moon;
${cloudUniformsGlsl}
out vec4 o_color;

float cloudShade = 1.0;
${cellHashGlsl}
${skyNoiseGlsl}
${cloudGlsl}
${ambientGlsl}
${roadDistanceGlsl}

int classAt(ivec2 at) {
  return int(texelFetch(u_subClass, clamp(at, ivec2(0), textureSize(u_subClass, 0) - 1), 0).r * 255.0 + 0.5);
}

void main() {
  vec2 inCells = (vec2(gl_FragCoord.x, u_height - gl_FragCoord.y) + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  vec2 inSubs = inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  ivec2 sub = ivec2(inSubs);
  int cls = classAt(sub);
  bool crowned = cls == u_crown;
  int sign_ = int(texelFetch(u_glyphs, cell, 0).g * 255.0 + 0.5) & 63;
  // The cells draw a crown's edge up to a sample past it, and its characters in a whole cell.
  bool near = crowned || sign_ == u_crown || classAt(sub - ivec2(1, 0)) == u_crown || classAt(sub + ivec2(1, 0)) == u_crown
    || classAt(sub - ivec2(0, 1)) == u_crown || classAt(sub + ivec2(0, 1)) == u_crown;
  if (!near || u_over[sign_] == 2 || (u_over[cls] == 1 && texelFetch(u_subAttr, sub, 0).r > 0.0)) discard;
  // A crown hides all hardware but its own lights.
  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  int hung = int(fixture.g * 255.0 + 0.5) & 63;
  bool lights = hung == ${FixturePart.festiveLight} || hung == ${FixturePart.carnivalLight};
  if (fixture.a > 0.0 && (!crowned || lights)) discard;
  if (u_hasRoad && unpackInside(texelFetch(u_road, ivec2(gl_FragCoord.xy), 0).r) > -1.5 * u_dpr) discard;
  int ground = crowned ? int(texelFetch(u_baseClass, clamp(sub, ivec2(0), textureSize(u_baseClass, 0) - 1), 0).r * 255.0 + 0.5) : cls;
  vec4 fill = u_ground[min(ground, ${MAX_CLASSES - 1})];
  cloudShade = cloudAt(inCells);
  float shade = texture(u_shade, inCells / vec2(textureSize(u_shade, 0))).r;
  o_color = vec4(mix(u_background * cloudShade, daylit(fill.rgb), fill.a) * shade, 0.0);
}
`;
