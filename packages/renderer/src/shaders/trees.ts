/**
 * Trees from above, one octagon each (trees.ts), drawn per pixel so that a crown's outline is as fine
 * as the screen. A crown is either a heap of leaf clumps, each a small ball that catches the sun,
 * or fronds around a trunk; how many, how large and of what color is its look. Letters are its
 * leaves: they turn with the tree, keep to the size of the rest, and take the light where they are.
 *
 * The cells still hold each crown (they decide what it hides), in steps and as a full disc. So the
 * program runs twice: first it puts the ground back over those cells, and then it draws the trees.
 */
import { MAX_CLASSES } from '../classes';
import { SUB } from '../glyphs/select';
import { CellBit } from '../life/config';
import { FixturePart } from '../life/fixtures';
import { LampState } from '../life/lights';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { CellState } from '../picking';
import { ambientGlsl, cloudGlsl, cloudUniformsGlsl } from './glyph';
import { cellHashGlsl } from './hash';
import { INK_COLUMNS, INK_ROWS, INK_SETS, INK_SLOT, inkStart } from './ink';
import { roadDistanceGlsl } from './roads';

/** How far past its mean radius a crown is drawn, for its lobes and its sway. */
export const TREE_REACH = 1.25;
/** Its outline: an octagon as a strip, which covers less than the square around it. */
export const TREE_CORNERS = [0, 1, 7, 2, 6, 3, 5, 4] as const;

export const treeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_tree;   // trunk and radius, tile units; height, m
layout(location = 1) in vec2 a_kind;   // seed; mapped kind

uniform vec4 u_place;                  // tile units to device px: scale, offset
uniform vec2 u_size;
uniform float u_least;                 // the smallest radius drawn, device px
uniform float u_mix[6];                // up to which share of the dice each look goes
uniform bool u_clear;
uniform bool u_woods;                  // a lattice of trees over mapped woods, with no records
uniform ivec3 u_lattice;               // its first column and row, and how many columns are drawn
uniform float u_apart;                 // between its trees, m
uniform float u_come;                  // 0-1: how far the newest ones have grown in
uniform bool u_wooded[${MAX_CLASSES}];
uniform sampler2D u_baseClass;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_time;
uniform float u_wind;
uniform vec2 u_windDir;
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
out vec2 v_at;                         // from the trunk, in radii
flat out float v_radius;               // device px
flat out uint v_seed;
flat out int v_look;
flat out vec2 v_lean;                  // how far the wind bends its rim, in radii
flat out vec2 v_trunk;                 // device px

void main() {
  vec2 trunk = a_tree.xy * u_place.xy + u_place.zw;
  v_radius = max(a_tree.z * u_place.x, u_least);
  v_seed = uint(a_kind.x + 0.5);
  int kind = int(a_kind.y + 0.5);
  if (u_woods) {
    // Like the ink's: a site keeps its dice from one lattice level to the next.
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
    v_radius = u_apart * u_perMeter * (0.56 + 0.34 * float((h >> 16u) & 255u) / 255.0);
    v_radius *= share;
    // Smaller at the wood's edge, and none where it is something else.
    vec2 e = vec2(v_radius * 0.6, 0.0);
    int within = int(wooded(trunk + e)) + int(wooded(trunk - e)) + int(wooded(trunk + e.yx)) + int(wooded(trunk - e.yx));
    v_radius *= wooded(trunk) ? 0.6 + 0.1 * float(within) : 0.0;
    v_seed = h & 0xffffffu;
    kind = 0;
  }
  float dice = float(v_seed & 1023u) / 1024.0;
  int look = 0;
  for (int i = 0; i < 5; i++) if (dice >= u_mix[i]) look = i + 1;
  // Blossom and palms are rarer in the woods than in town. Where the map says what a tree is, that
  // comes first: a mapped broadleaf is any of the leafy looks.
  if (u_woods && look > 2 && (v_seed >> 10u & 3u) > 0u) look = int(v_seed >> 12u) & 1;
  if (kind == 1) look = 4;
  else if (kind == 2) look = 5;
  else if (kind == 3 && look > 3) look = int(v_seed >> 10u) & 1;
  v_look = look;
  v_trunk = trunk;
  // Gusts cross the city as they do in the grass, and each tree swings on its own beat.
  float gust = 0.5 + 0.5 * sin(dot(u_meterOrigin + (trunk + u_shift) / u_cell * u_meterStep, u_windDir) * 0.1 - u_time * 1.35);
  float beat = u_time * (1.1 + 0.5 * dice) + dice * 40.0;
  v_lean = u_wind * (u_windDir * (0.05 + 0.09 * gust * gust + 0.025 * sin(beat)) + vec2(-u_windDir.y, u_windDir.x) * 0.02 * sin(beat * 0.7));
  const int corners[8] = int[8](${TREE_CORNERS.join(', ')});
  float turn = (float(corners[gl_VertexID]) + 0.5) * 0.785398;
  vec2 q = vec2(cos(turn), sin(turn)) / 0.92388;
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
flat in vec2 v_trunk;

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
uniform sampler2D u_overlay;
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
uniform sampler2D u_light;
uniform sampler2D u_atlas;
uniform float u_height;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_labelShift;
uniform vec2 u_labelCell;
uniform float u_char;          // a letter's width, device px
uniform float u_dpr;
uniform vec3 u_sun;            // toward it: east, south, up
uniform vec3 u_accent;
uniform vec3 u_noonLift;
uniform float u_daylight;
uniform float u_moon;
uniform float u_lamps;
uniform float u_time;
uniform float u_wind;
uniform bool u_onDark;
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
  vec4 label = texelFetch(u_overlay, ivec2((screen + u_labelShift) / u_labelCell), 0);
  // A crown hides whoever walks under it, but for birds, and all hardware but its own lights.
  int agent = int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK};
  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  int hung = int(fixture.g * 255.0 + 0.5) & 63;
  bool lights = hung == ${FixturePart.festiveLight} || hung == ${FixturePart.carnivalLight};
  gone = gone || label.r + label.g > 0.0 || (crowned ? agent == ${CellBit.bird} : agent != 0)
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

  // Branches bend more toward their tips.
  float out_ = length(v_at);
  vec2 p = v_at - v_lean * min(out_ * out_, 1.6);
  float r = length(p), a = atan(p.y, p.x);
  float px = 1.0 / v_radius;
  float near = smoothstep(7.0, 16.0, v_radius / u_dpr);
  float tone = part(v_seed, 16), dice = part(v_seed, 8);
  vec3 sun = normalize(u_sun);
  float inside = -1.0, light = 0.0, flowers = 0.0, hue = 0.5;
  vec2 leaf = p;               // where the letters stand, in radii
  float size = min(u_char * 0.95, v_radius * 1.7) * px;
  float turnBy = tone * 6.283;
  bool fronds = v_look >= 4;

  if (!fronds) {
    // Clumps to a radius: a dense dome, a wide crown of small ones, tiers of large leaves, blossom.
    float many = v_look == 0 ? 2.5 : v_look == 1 ? 3.5 : v_look == 2 ? 2.2 : 2.9;
    many = clamp(min(many, v_radius / u_dpr / 5.0), 1.2, many);
    float spin = dice * 6.283;
    mat2 turned = mat2(cos(spin), sin(spin), -sin(spin), cos(spin));
    vec2 q = turned * p * many;
    vec2 at = floor(q);
    float best = -1.0, ball = 9.0;
    vec2 mid = vec2(0.0), off = vec2(0.0);
    uint which = 0u;
    // Lobes, so no two outlines are alike.
    for (int i = 0; i < 9; i++) {
      vec2 c = at + vec2(i % 3 - 1, i / 3 - 1);
      uint h = cellHash(ivec2(c) + ivec2(v_seed & 4095u, v_seed >> 12u));
      vec2 centre = (c + 0.5 + (vec2(part(h, 0), part(h, 8)) - 0.5) * 0.85) / many;
      float far = length(centre);
      float lobe = 1.0 + 0.1 * sin(atan(centre.y, centre.x) * (2.0 + float(v_seed % 3u)) + spin);
      if (far > lobe - 0.42 / many || (v_look == 1 && far > 0.35 && part(h, 16) < 0.16)) continue;
      vec2 from = q - centre * many;
      float d = length(from) / (0.82 + 0.3 * part(h, 24));
      ball = min(ball, d);
      // Clumps nearer the top of the crown lie over the others.
      float high = 0.55 * (1.0 - far * far) + 0.62 * (1.0 - d * d) + 0.12 * part(h, 24);
      if (d < 1.0 && high > best) { best = high; mid = centre; off = from; which = h; }
    }
    inside = (1.0 - ball) / many;
    if (ball >= 1.0 && r < 0.6) { inside = 0.6 - r; off = vec2(0.0); }
    float edge = length(off) / 0.95;
    // Each clump a ball on the crown's own dome.
    vec2 slope = transpose(turned) * (mid * 0.75 + off * 0.95);
    light = max(dot(normalize(vec3(slope, 0.62)), sun), 0.0);
    light = (0.3 + 0.95 * light) * (1.0 - 0.6 * smoothstep(0.45, 1.05, edge) * near) * (0.84 + 0.32 * part(which, 16));
    light *= 1.0 - 0.3 * smoothstep(0.55, 1.15, r);
    if (best < 0.0) light = 0.16;
    hue = part(which, 8);
    if (v_look == 2) {
      // Branches in whorls: each tier's rim catches the light over the shade of the next.
      float tier = fract((1.05 - r - 0.05 * sin(a * 5.0 + spin)) * 2.7);
      light *= mix(1.0, 0.45 + 0.85 * smoothstep(0.0, 0.5, tier), near);
    }
    if (v_look == 3) flowers = smoothstep(-0.25, 0.25, hue - 0.2 - 0.45 * fract(tone * 7.0)) * smoothstep(0.1, 0.5, light);
  } else {
    // Two or three rings of fronds, the upper ones shorter and lighter.
    bool palm = v_look == 4;
    float count = palm ? 9.0 + float(v_seed % 4u) : 13.0;
    float step_ = 6.283185 / count;
    for (int i = 0; i < 3; i++) {
      if (palm && i == 2) break;
      float length_ = palm ? (i == 0 ? 1.08 : 0.78) : 1.02 - 0.29 * float(i);
      float bent = a + (palm ? (dice - 0.5) * 0.7 * r * r : 0.0) + (float(i) * 0.5 + tone) * step_;
      float k = floor(bent / step_ + 0.5);
      float own = part(cellHash(ivec2(int(mod(k, count)) + i * 31, v_seed & 65535u)), 8);
      length_ *= 0.86 + 0.18 * own;
      float along = r / length_;
      float across = (bent - k * step_ - (own - 0.5) * 0.25 * step_) * r;
      float wide = palm ? 0.15 * pow(max(sin(3.14159 * pow(clamp(along, 0.0, 1.0), 0.7)), 0.0), 0.7) + 0.012 : 0.13 * (1.0 - along) + 0.02;
      // Leaflets part toward the edges, slanting to the tip.
      float comb = abs(fract((r - abs(across) * 0.9) * (palm ? 11.0 : 8.0)) - 0.5) * 2.0;
      float in_ = min(wide - abs(across), (1.0 - along) * 0.5);
      in_ -= wide * 0.5 * comb * smoothstep(12.0, 26.0, v_radius / u_dpr);
      if (in_ < -px && !(i == 0)) continue;
      if (in_ < -px && inside > in_) continue;
      inside = i == 0 ? in_ : max(inside, in_);
      vec2 dir = p / max(r, 1e-3);
      vec3 normal = normalize(vec3(dir * along * 0.6 + vec2(-dir.y, dir.x) * sign(across) * 0.55, 0.7));
      light = (0.36 + 0.95 * max(dot(normal, sun), 0.0)) * (0.62 + (palm ? 0.36 : 0.22) * float(i)) * (0.85 + 0.3 * own);
      light *= 0.72 + 0.28 * smoothstep(0.0, 0.4, along);
      // The rib.
      light += 0.35 * near * smoothstep(1.6 * px, 0.4 * px, abs(across)) * (1.0 - along);
      hue = own;
      leaf = vec2(across, -r);
      size = max(wide * 1.7, 3.0 * px);
    }
    if (palm && r < 0.13) { inside = 0.13 - r; light = 0.55 + 0.4 * near * step(0.5, part(cellHash(ivec2(p * 26.0) + ivec2(9)), 4)); hue = 0.95; }
    turnBy = 0.0;
  }
  float cover = clamp(inside * v_radius + 0.5, 0.0, 1.0);
  if (cover <= 0.0) discard;

  vec3 pigment = v_look == 0 ? mix(vec3(0.15, 0.34, 0.14), vec3(0.23, 0.4, 0.14), tone)
    : v_look == 1 ? mix(vec3(0.3, 0.41, 0.17), vec3(0.4, 0.44, 0.19), tone)
    : v_look == 2 ? mix(vec3(0.2, 0.42, 0.28), vec3(0.3, 0.48, 0.25), tone)
    : v_look == 3 ? vec3(0.21, 0.4, 0.17)
    : v_look == 4 ? mix(vec3(0.27, 0.47, 0.17), vec3(0.4, 0.5, 0.18), tone) : vec3(0.12, 0.33, 0.27);
  pigment *= mix(vec3(0.94, 1.0, 1.02), vec3(1.14, 1.02, 0.84), hue);
  if (v_look == 4 && r < 0.13) pigment = vec3(0.42, 0.34, 0.16);
  vec3 bloom = dice < 0.45 ? vec3(0.86, 0.24, 0.1) : dice < 0.75 ? vec3(0.9, 0.7, 0.16) : vec3(0.82, 0.38, 0.62);
  pigment = mix(pigment, bloom, flowers * 0.5);

  // A letter to a place: turned its own way, stirring in the wind; a small tree is one letter.
  bool whole = v_radius < u_char * 0.8;
  if (whole && !fronds) size = 1.7;
  float c = cos(turnBy), s = sin(turnBy);
  vec2 stand = mat2(c, s, -s, c) * leaf / size + (whole ? vec2(0.5) : vec2(0.5, 0.5));
  vec2 slot = floor(stand);
  uint h = cellHash(ivec2(slot) + ivec2(v_seed & 1023u, v_seed >> 10u));
  vec2 inBox = stand - slot - 0.5;
  float swing = 0.0;
  if (!fronds && !whole) {
    swing = (part(h, 0) - 0.5) * 1.5 + sin(u_time * (2.0 + 2.5 * part(h, 8)) + part(h, 16) * 6.283) * 0.3 * u_wind;
    inBox += (vec2(part(h, 8), part(h, 24)) - 0.5) * 0.24;
  }
  inBox = mat2(cos(swing), sin(swing), -sin(swing), cos(swing)) * inBox;
  int first = v_look == 0 ? ${inkStart.dome} : v_look == 1 ? ${inkStart.spray} : v_look == 2 ? ${inkStart.broad} : v_look == 3 ? ${inkStart.bloom} : ${inkStart.frond};
  int glyph = first + int(part(h, 16) * ${INK_SETS.dome.length - 0.01});
  float ink = 0.0;
  if (!fronds || abs(stand.x) < 1.0) {
    vec2 uv = clamp(0.5 + inBox * vec2(0.92, 0.8), 0.02, 0.98);
    vec2 place = (vec2(glyph % ${INK_COLUMNS}, glyph / ${INK_COLUMNS}) + uv) / vec2(${INK_COLUMNS}.0, ${INK_ROWS}.0);
    ink = textureLod(u_atlas, place, max(log2(${INK_SLOT[0]}.0 * px / size), 0.0)).r;
  }
  if (fronds) ink *= 0.55 * smoothstep(3.5, 7.0, size * v_radius / u_dpr);
  ink *= 0.7 + 0.3 * near;

  vec3 leaves = pigment * (0.12 + 0.72 * light);
  vec3 letter = pigment * (0.45 + 1.5 * light * (0.75 + 0.5 * part(h, 24))) + 0.03 * light;
  // A tier-leaved tree always has a few leaves turning red.
  if (v_look == 2 && part(h, 8) > 0.93) letter = vec3(0.62, 0.26, 0.13) * (0.5 + light);
  if (part(h, 8) < flowers * 0.85) letter = bloom * (0.45 + 0.9 * light);
  if (!u_onDark) { leaves = leaves * 1.1 + 0.06; letter *= 0.9; }
  vec3 color = mix(leaves, letter, ink);
  color = daylit(min(color * (0.8 + 0.2 * near), vec3(1.0))) * mix(1.0, shades.g, crowned ? 0.75 : 0.3);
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
