/**
 * Trees from above, one octagon each (trees.ts). A tree is a picture of its look, painted once leaf by
 * leaf (crowns.ts), turned its own way and lit where it stands: the picture
 * says which way each leaf faces. So a crown costs two texels a pixel, however many leaves it has.
 *
 * The cells still hold each crown (they decide what it hides), in steps and as a full disc. So the
 * program runs twice: first it puts the ground back over those cells, and then it draws the trees.
 */
import { MAX_CLASSES } from '../classes';
import { SUB } from '../glyphs/select';
import { CROWN } from '../crowns';
import { CellBit } from '../life/config';
import { FixturePart } from '../life/fixtures';
import { LampState } from '../life/lights';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { CellState } from '../picking';
import { ambientGlsl, cloudGlsl, cloudUniformsGlsl } from './glyph';
import { cellHashGlsl } from './hash';
import { roadDistanceGlsl } from './roads';

/** How far past its mean radius a crown is drawn, for its lobes and its sway. */
export const TREE_REACH = CROWN.reach;
/** Its outline: an octagon as a strip, which covers less than the square around it. */
export const TREE_CORNERS = [0, 1, 7, 2, 6, 3, 5, 4] as const;

/** A leaf's color by its look, tone, light and hue, for a shader that has them. */
export const crownColorGlsl = (look: string) => /* glsl */ `
  vec3 deep = ${look} == 0 ? vec3(0.08, 0.27, 0.12) : ${look} == 1 ? vec3(0.23, 0.32, 0.11) : ${look} == 2 ? vec3(0.1, 0.33, 0.21)
    : ${look} == 3 ? vec3(0.13, 0.31, 0.11) : ${look} == 4 ? vec3(0.17, 0.36, 0.13) : vec3(0.07, 0.24, 0.2);
  vec3 fresh = ${look} == 0 ? vec3(0.32, 0.5, 0.13) : ${look} == 1 ? vec3(0.52, 0.55, 0.2) : ${look} == 2 ? vec3(0.42, 0.58, 0.24)
    : ${look} == 3 ? vec3(0.34, 0.5, 0.16) : ${look} == 4 ? vec3(0.55, 0.62, 0.22) : vec3(0.2, 0.42, 0.28);
  vec3 bloom = dice < 0.45 ? vec3(0.95, 0.25, 0.1) : dice < 0.75 ? vec3(0.98, 0.72, 0.14) : vec3(0.9, 0.42, 0.68);
  if (${look} == 2) bloom = vec3(0.72, 0.24, 0.1);
  if (${look} == 4) bloom = vec3(0.62, 0.45, 0.2);
  vec3 pigment = mix(deep, fresh, clamp(hue * 1.6 + (tint - 0.5) * 0.5, 0.0, 1.0));
  pigment = mix(pigment, bloom, smoothstep(0.55, 0.7, hue));
  // Shade is cool and sunlight warm.
  float tone = leaf.b;
  vec3 color = pigment * tone * (vec3(0.55, 0.68, 0.72) + vec3(1.75, 1.6, 1.2) * light);
  color += pigment * vec3(0.5, 0.5, 0.35) * tone * tone * light;
`;

/**
 * Where each instance's tree stands, how large it is and what it looks like: a tile's records, or
 * with none, the woods and the bushes. The painted trees and the ASCII ones (shaders/drawings/trees.ts)
 * both start from it. All its lengths are in the px of the view it is given.
 */
export const treePlaceGlsl = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_tree;   // trunk and radius, tile units; height, m
layout(location = 1) in vec2 a_kind;   // seed; mapped kind

uniform vec4 u_place;                  // tile units to device px: scale, offset
uniform float u_least;                 // the smallest radius drawn, device px
uniform float u_mix[6];                // up to which share of the dice each look goes
uniform int u_grow;                    // 0 mapped trees; with no records, 1 woods and 2 bushes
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
bool wooded(vec2 at) {
  ivec2 size = textureSize(u_baseClass, 0);
  ivec2 sub = ivec2(floor((at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0)));
  if (any(lessThan(sub, ivec2(0))) || any(greaterThanEqual(sub, size))) return false;
  return u_wooded[int(texelFetch(u_baseClass, sub, 0).r * 255.0 + 0.5)];
}
struct Tree { vec2 trunk; float radius; uint seed; int look; };
Tree placeTree() {
  vec2 trunk = a_tree.xy * u_place.xy + u_place.zw;
  float radius = max(a_tree.z * u_place.x, u_least);
  uint seed = uint(a_kind.x + 0.5);
  int kind = int(a_kind.y + 0.5);
  if (u_grow == 1) {
    // A site keeps its dice from one lattice level to the next.
    ivec2 site = u_lattice.xy + ivec2(gl_InstanceID % u_lattice.z, gl_InstanceID / u_lattice.z);
    // The meters wrap, and the sites with them.
    ivec2 same = site & (int(${SKY.wrap}.0 / u_apart + 0.5) - 1);
    int bits = same.x | same.y;
    ivec2 root = same / max(bits & -bits, 1);
    uint h = cellHash(root);
    vec2 dice = vec2(float(h & 255u), float((h >> 8u) & 255u)) / 255.0;
    // The trees already there shrink to make room for the new ones between them.
    bool fresh = (bits & 1) != 0;
    float share = fresh ? u_come : 2.0 - u_come;
    trunk = ((vec2(site) + (dice - 0.5) * 0.7 * (fresh ? 1.0 : share)) * u_apart - u_meterOrigin) / u_meterStep * u_cell - u_shift;
    radius = u_apart * u_perMeter * (0.56 + 0.34 * float((h >> 16u) & 255u) / 255.0);
    radius *= share;
    // Smaller at the wood's edge, and none where it is something else.
    vec2 e = vec2(radius * 0.6, 0.0);
    int within = int(wooded(trunk + e)) + int(wooded(trunk - e)) + int(wooded(trunk + e.yx)) + int(wooded(trunk - e.yx));
    radius *= wooded(trunk) ? 0.6 + 0.1 * float(within) : 0.0;
    seed = h & 0xffffffu;
    kind = 0;
  } else if (u_grow == 2) {
    // A low bush here and there on open ground, more of them where the noise of it is high.
    ivec2 site = u_lattice.xy + ivec2(gl_InstanceID % u_lattice.z, gl_InstanceID / u_lattice.z);
    ivec2 same = site & (int(${SKY.wrap}.0 / u_apart + 0.5) - 1);
    uint h = cellHash(same + ivec2(311, 97));
    uint patch_ = cellHash((same >> 2) + ivec2(17, 53));
    vec2 dice = vec2(float(h & 255u), float((h >> 8u) & 255u)) / 255.0;
    trunk = ((vec2(site) + 0.2 + 0.6 * dice) * u_apart - u_meterOrigin) / u_meterStep * u_cell - u_shift;
    float large = float((h >> 16u) & 255u) / 255.0;
    radius = u_perMeter * (0.55 + 0.9 * large * large) * u_come;
    vec2 e = vec2(radius * 1.3, 0.0);
    bool open_ = wooded(trunk + e) && wooded(trunk - e) && wooded(trunk + e.yx) && wooded(trunk - e.yx);
    float lush = float(patch_ & 255u) / 255.0;
    if (!open_ || float(h >> 24u) / 255.0 > 0.03 + 0.5 * lush * lush * lush) radius = 0.0;
    seed = h & 0xffffffu;
    kind = 0;
  }
  float dice = float(seed & 1023u) / 1024.0;
  int look = 0;
  for (int i = 0; i < 5; i++) if (dice >= u_mix[i]) look = i + 1;
  // Blossom and palms are rarer in the woods than in town. Where the map says what a tree is, that
  // comes first: a mapped broadleaf is any of the leafy looks.
  if (u_grow == 1 && look > 2 && (seed >> 10u & 3u) > 0u) look = int(seed >> 12u) & 1;
  if (u_grow == 2) look = int[8](0, 0, 1, 0, 2, 0, 1, 3)[int(seed >> 10u & 7u)];
  else if (kind == 1) look = 4;
  else if (kind == 2) look = 5;
  else if (kind == 3 && look > 3) look = int(seed >> 10u) & 1;
  return Tree(trunk, radius, seed, look);
}
`;

export const treeVertex = /* glsl */ `${treePlaceGlsl}
uniform vec2 u_size;
uniform bool u_clear;
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
out vec2 v_at;                         // from the trunk, in radii
flat out float v_radius;               // device px
flat out uint v_seed;
flat out int v_look;
flat out vec2 v_lean;                  // how far the wind bends its rim, in radii
flat out vec4 v_turn;                  // its picture's turn; the picture; its size

void main() {
  Tree tree = placeTree();
  vec2 trunk = tree.trunk;
  int look = tree.look;
  v_radius = tree.radius;
  v_seed = tree.seed;
  float dice = float(v_seed & 1023u) / 1024.0;
  v_look = look;
  // Its own picture of that look, turned its own way.
  float turn = float(v_seed >> 6u & 255u) * 0.0245437;
  v_turn = vec4(cos(turn), sin(turn), float(look * ${CROWN.variants} + int(v_seed >> 14u) % ${CROWN.variants}), 0.0);
  // One size or the next, with little of both: leaves of two sizes only blur each other.
  float lod = log2(${CROWN.size / 2 / CROWN.reach} / max(v_radius, 0.5));
  float under = fract(max(lod, 0.0));
  v_turn.w = max(lod, 0.0) - under + smoothstep(0.3, 0.7, under);
  // Gusts cross the city as they do in the grass, and each tree swings on its own beat.
  float gust = 0.5 + 0.5 * sin(dot(u_meterOrigin + (trunk + u_shift) / u_cell * u_meterStep, u_windDir) * 0.1 - u_time * 1.35);
  float beat = u_time * (1.1 + 0.5 * dice) + dice * 40.0;
  v_lean = u_wind * (u_windDir * (0.05 + 0.09 * gust * gust + 0.025 * sin(beat)) + vec2(-u_windDir.y, u_windDir.x) * 0.02 * sin(beat * 0.7));
  const int corners[8] = int[8](${TREE_CORNERS.join(', ')});
  float corner = (float(corners[gl_VertexID]) + 0.5) * 0.785398;
  vec2 q = vec2(cos(corner), sin(corner)) / 0.92388;
  // The cells' own crowns swing further.
  float reach = (u_clear ? 1.5 : ${TREE_REACH}) + 3.0 / max(v_radius, 0.5);
  v_at = q * reach;
  vec2 p = (trunk + v_at * v_radius) / u_size;
  gl_Position = v_radius <= 0.0 ? vec4(2.0, 2.0, 2.0, 1.0) : vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

export const treeFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 v_at;
flat in float v_radius;
flat in uint v_seed;
flat in int v_look;
flat in vec2 v_lean;
flat in vec4 v_turn;

uniform bool u_clear;          // putting the ground back, before the trees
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
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
uniform sampler2D u_light;
uniform highp sampler2DArray u_forms; // the pictures (crowns.ts): facing, tone, cover
uniform highp sampler2DArray u_hues;
uniform int u_grow;
uniform float u_height;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_dpr;
uniform vec3 u_sun;            // toward it: east, south, up
uniform vec3 u_accent;
uniform vec3 u_noonLift;
uniform float u_daylight;
uniform float u_moon;
uniform float u_lamps;
uniform float u_time;
uniform float u_wind;
uniform float u_strength;
${cloudUniformsGlsl}
out vec4 o_color;

float cloudShade = 1.0;
${cellHashGlsl}
${skyNoiseGlsl}
${cloudGlsl}
${ambientGlsl}
${roadDistanceGlsl}

float part(uint h, int by) { return float((h >> uint(by)) & 255u) / 255.0; }
int classAt(ivec2 at) {
  return int(texelFetch(u_subClass, clamp(at, ivec2(0), textureSize(u_subClass, 0) - 1), 0).r * 255.0 + 0.5);
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  vec2 inCells = (screen + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  vec2 inSubs = inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0);
  ivec2 sub = ivec2(inSubs);
  int cls = classAt(sub);
  bool crowned = cls == u_crown;
  vec4 glyphs = texelFetch(u_glyphs, cell, 0);
  int over = u_over[cls];
  bool gone = over == 1 && texelFetch(u_subAttr, sub, 0).r > 0.0;
  gone = gone || u_over[int(glyphs.g * 255.0 + 0.5) & 63] == 2;
  // A crown hides whoever walks under it, but for birds, and all hardware but its own lights.
  int agent = int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK};
  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  int hung = int(fixture.g * 255.0 + 0.5) & 63;
  bool lights = hung == ${FixturePart.festiveLight} || hung == ${FixturePart.carnivalLight};
  gone = gone || (crowned ? agent == ${CellBit.bird} : agent != 0)
    || (fixture.a > 0.0 && (crowned ? lights : hung != ${FixturePart.shadow}));
  if (gone) discard;
  vec2 shades = texture(u_shade, inCells / vec2(textureSize(u_shade, 0))).rg;
  cloudShade = cloudAt(inCells);

  if (u_clear) {
    // The cells draw a crown's edge up to a sample past it, and its characters in a whole cell.
    bool near = crowned || int(glyphs.g * 255.0 + 0.5) == u_crown;
    for (int i = 0; i < 4; i++) near = near || classAt(ivec2(inSubs + (i < 2 ? vec2(float(i) * 2.0 - 1.0, 0.0) : vec2(0.0, float(i) * 2.0 - 5.0)))) == u_crown;
    if (!near || (u_hasRoad && unpackInside(texelFetch(u_road, ivec2(gl_FragCoord.xy), 0).r) > -1.5 * u_dpr)) discard;
    int ground = crowned ? int(texelFetch(u_baseClass, clamp(sub, ivec2(0), textureSize(u_baseClass, 0) - 1), 0).r * 255.0 + 0.5) : cls;
    vec4 fill = u_ground[min(ground, ${MAX_CLASSES - 1})];
    vec3 earth = mix(u_background * cloudShade, daylit(fill.rgb), fill.a);
    o_color = vec4(earth * shades.r, u_strength);
    return;
  }

  // Branches bend more toward their tips, and leaves flutter by themselves.
  float out_ = length(v_at);
  float tint = part(v_seed, 16), dice = part(v_seed, 8);
  vec2 p = v_at - v_lean * min(out_ * out_, 1.6);
  p += 0.012 * u_wind * sin(p.yx * 23.0 + u_time * vec2(3.1, 2.3) + dice * 40.0);
  mat2 turned = mat2(v_turn.x, v_turn.y, -v_turn.y, v_turn.x);
  vec3 at = vec3(p * turned / ${2 * CROWN.reach} + 0.5, v_turn.z);
  vec4 leaf = textureLod(u_forms, at, v_turn.w);
  float cover = leaf.a;
  vec3 sun = normalize(u_sun);
  if (u_grow == 2) {
    // A bush is too low for the shadow layer: it shades the ground beside it itself.
    vec2 shaded = p + sun.xy / max(length(sun.xy), 0.01) * 0.3;
    float under = textureLod(u_forms, vec3(shaded * turned / ${2 * CROWN.reach} + 0.5, v_turn.z), v_turn.w + 2.0).a;
    cover = max(cover, 0.5 * under * u_daylight);
  }
  if (cover <= 0.004) discard;
  float hue = textureLod(u_hues, at, v_turn.w).r;
  vec3 facing = vec3(turned * (leaf.rg * 2.0 - 1.0), 0.62);
  float light = max(dot(normalize(facing), sun), 0.0) * (0.5 + 0.5 * u_daylight);
${crownColorGlsl('v_look')}
  color *= smoothstep(0.0, 0.5, leaf.a);
  color = daylit(min(color, vec3(1.0))) * mix(1.0, shades.g, crowned ? 0.75 : 0.3);
  if (u_lamps > 0.0) {
    vec4 lamp = texture(u_light, inCells / vec2(textureSize(u_light, 0)));
    int kind = int(texelFetch(u_light, cell, 0).g * 255.0 + 0.5) & 7;
    if (kind != ${LampState.beam} && kind != ${LampState.dead})
      color += (color * 1.3 + pigment * 0.12) * vec3(1.0, 0.78, 0.45) * lamp.r * u_lamps;
  }
  int state = int(glyphs.b * 255.0 + 0.5) & 3;
  if (crowned && state != ${CellState.none}) color = mix(color, u_accent, state == ${CellState.hover} ? 0.25 : 0.5);
  o_color = vec4(color, cover * u_strength);
}
`;
