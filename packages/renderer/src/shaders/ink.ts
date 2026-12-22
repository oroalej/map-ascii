/**
 * The ink layer: characters drawn over the finished cells, one quad each, free of the cell grid
 * (ink.ts). Grass is blades that lean in the wind, bushes are leaves, and bare ground carries a
 * little grit.
 * Each site of a lattice fixed to the ground reads the surface under it from the cell pass, so
 * nothing is uploaded per character and the layer pans and zooms with the map.
 *
 * It is a program of its own (optional-programs.ts): it adds nothing to the select and glyph
 * shaders' cold compile, and until it links the map draws without it.
 */
import { MAX_CLASSES } from '../classes';
import { SUB } from '../glyphs/select';
import { CellState } from '../picking';
import { FixturePart } from '../life/fixtures';
import { BRAKE_GLOW } from '../life/lamps';
import { LampState } from '../life/lights';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { cursorWindGlsl } from '../life/cursor-wind';
import { cellHashGlsl } from './hash';
import { ambientGlsl, cloudGlsl, cloudUniformsGlsl, lampGlsl } from './glyph';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** What a class's cells grow or carry (ink.ts `inkTables`). */
export const Matter = {
  none: 0,
  /** Blades, with flowers in drifts. */
  grass: 1,
  /** A tree's crown (shaders/trees.ts); also a bush's leaves, which keep to no surface. */
  crown: 2,
  /** Woods: trees in their place (shaders/trees.ts). */
  woods: 3,
  water: 4,
  /** A class with roofs: letters where it stands, thin grit on its height-less grounds. */
  roof: 5,
  /** Rows of short blades. */
  crop: 6,
  /** Unmapped ground: grit, and weeds in patches. */
  bare: 7,
} as const;

/** The layer's characters by use; ink.ts draws them into its atlas in this order. */
export const INK_SETS = {
  /** Tapered strokes, drawn as shapes (ink.ts `drawBlades`): one blade, and two tufts of them. */
  blade: ['|', 'v', 'w'],
  leaf: ['&', '%', '@', '#', '*', 'o', 'S', '8'],
  /** By how high the water stands, lowest first; drawn by the water itself (shaders/water.ts). */
  water: ['-', '-', '~', '~', '≈'],
  /** A wake's foam, thinnest first; the water's too. */
  foam: ['-', '~', ':', '≈', 'o', '*', '%'],
  /** By light, darkest first. */
  roof: ['-', '=', '+', 'x', 'o', 's', '#', '%', '&', '$', '@'],
  grit: ['.', ',', "'", '`', ':', '.'],
  flower: ['*', 'o', '*', '+'],
  /** Leaves by a tree's look (shaders/trees.ts), four to each. */
  dome: ['&', '%', '@', '&'],
  spray: ['*', '%', 'x', '8'],
  broad: ['o', '&', '6', 'O'],
  bloom: ['*', 'o', '&', '*'],
  frond: ['V', 'V', 'Y', 'V'],
  /** A street's surface, smooth to coarse (shaders/road-letters.ts). */
  road: ['.', '-', ':', '=', '+', 'x', 'o', '%', '#'],
} as const;
/** A character's slot in the atlas, device px: twice the largest one drawn from it, for the mipmaps. */
export const INK_SLOT = [20, 28] as const;
export const INK_GLYPHS: readonly string[] = Object.values(INK_SETS).flat();
/** The glyph atlas's own layout (glyphs/atlas.ts): its first slot is blank. */
export const INK_COLUMNS = 16;
export const INK_ROWS = Math.ceil((INK_GLYPHS.length + 1) / INK_COLUMNS);
export const inkStart = Object.fromEntries(
  Object.keys(INK_SETS).map((name, i) => [
    name,
    Object.values(INK_SETS)
      .slice(0, i)
      .reduce((sum, set) => sum + set.length, 1),
  ]),
) as Record<keyof typeof INK_SETS, number>;
const pick = (set: keyof typeof INK_SETS, share: string) =>
  `${inkStart[set]} + min(int(${share} * ${float(INK_SETS[set].length)}), ${INK_SETS[set].length - 1})`;

export const inkVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform ivec2 u_sites;     // lattice columns and rows drawn
uniform ivec2 u_site0;     // the lattice index of the first one
uniform vec2 u_first;      // where it is on screen, device px
uniform vec2 u_pitch;      // between sites, device px
uniform ivec2 u_step;      // the lattice's own sites from one drawn site to the next
uniform vec2 u_fade;       // 0-1: how far the newest columns and rows have come in at this zoom
uniform vec2 u_char;       // a character's box at this zoom, device px
uniform vec2 u_size;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform float u_time;
uniform float u_moon;
uniform float u_wind;
uniform vec2 u_windDir;
uniform vec3 u_colors[${MAX_CLASSES}];
uniform int u_matter[${MAX_CLASSES}];
uniform vec3 u_accent;
uniform vec3 u_cropTint;
uniform vec3 u_ground;
uniform bool u_onDark;
uniform bool u_cropBlades;
uniform vec3 u_crownSun;
uniform float u_strength;
uniform float u_veil;      // 0-1: mist lying over open ground and water
uniform sampler2D u_glyphs;
uniform sampler2D u_shade;
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
uniform sampler2D u_light;
uniform float u_daylight;
uniform vec3 u_noonLift;
uniform float u_lampShow;
uniform float u_lifeTime;
uniform bool u_shimmer;
uniform sampler2D u_effectClocks;
uniform bool u_hasEffectClocks;
uniform vec3 u_haunts[8];
uniform int u_hauntCount;
uniform vec2 u_hauntOrigin;
uniform vec2 u_hauntCell;
${cloudUniformsGlsl}

out vec2 v_uv;
out float v_rise;            // 0 at a blade's root, 1 at its tip
flat out int v_glyph;
flat out int v_matter;
flat out vec4 v_color;
flat out float v_glow;       // 1 a firefly's halo, 2 a soft wash, 3 a bush

float cloudShade = 1.0;
${cellHashGlsl}
${skyNoiseGlsl}
${cloudGlsl}
${lampGlsl}
${ambientGlsl}
${cursorWindGlsl}

float part(uint h, int by) { return float((h >> uint(by)) & 255u) / 255.0; }

void hide() {
  gl_Position = vec4(2.0, 2.0, 2.0, 1.0);
  v_uv = vec2(0.0);
  v_rise = 0.0;
  v_glyph = 0;
  v_matter = 0;
  v_color = vec4(0.0);
  v_glow = 0.0;
}

// A site with no character: its quad lands outside the view. One exit, which only a site with
// nothing at all takes early; the rest just mark themselves gone, since ANGLE D3D11's compiler
// flattens every return.
void main() {
  hide();
  bool gone = false;
  int index = gl_VertexID >> 2;
  vec2 q = vec2(gl_VertexID & 1, (gl_VertexID >> 1) & 1);
  ivec2 at = ivec2(index % u_sites.x, index / u_sites.x);
  ivec2 site = u_site0 + at * u_step;
  // Characters stand on every other column. The newest rows and columns lie between the ones
  // already there and come in as the zoom opens room for them; the odd columns are for plants,
  // which stand twice as close and come in the same way.
  bool between = (site.x & 1) != 0;
  bvec2 fresh = bvec2(between, (site.y & 1) != 0);
  vec2 ins = mix(vec2(1.0), u_fade, vec2(fresh));
  float come = ins.x * ins.y;
  if (come <= 0.02) return;
  // A site keeps its dice from one lattice level to the next: the index without its factors of two.
  ivec2 root = site / max(site & -site, ivec2(1));
  uint h = cellHash(root);
  uint k = cellHash(root + ivec2(7919, 104729));
  vec2 dice = vec2(part(h, 0), part(h, 8));
  vec2 base = u_first + vec2(at) * u_pitch;
  vec2 spot = base + (dice - 0.5) * u_char * vec2(0.7, 1.1);
  ivec2 subSize = textureSize(u_subClass, 0);
  vec2 perSub = u_cell / vec2(${SUB.cols}.0, ${SUB.rows}.0);
  ivec2 subAt = clamp(ivec2(floor((spot + u_shift) / perSub)), ivec2(0), subSize - 1);
  int cls = int(texelFetch(u_subClass, subAt, 0).r * 255.0 + 0.5);
  int matter = cls < ${MAX_CLASSES} ? u_matter[cls] : 0;
  vec4 attr = texelFetch(u_subAttr, subAt, 0);
  // Trees, water and roofs draw their own (shaders/trees.ts, shaders/water.ts,
  // shaders/roof-letters.ts); a school's or a church's grounds are in a class with roofs, but have
  // no height.
  if (matter == 0 || matter == ${Matter.crown} || matter == ${Matter.woods} || matter == ${Matter.water} || (matter == ${Matter.roof} && attr.r > 0.0)) return;
  vec2 inCells = (spot + u_shift) / u_cell;
  ivec2 cell = ivec2(floor(inCells));
  vec2 meters = u_meterOrigin + inCells * u_meterStep;
  int raw = int(texelFetch(u_glyphs, clamp(cell, ivec2(0), textureSize(u_glyphs, 0) - 1), 0).b * 255.0 + 0.5);
  float shade = texture(u_shade, inCells / vec2(textureSize(u_shade, 0))).r;
  cloudShade = cloudAt(inCells);
  float night = darkness();

  // The wind crosses the ground in gusts: a wave with ragged fronts, and the pointer's own breeze.
  // Three fields of noise: broad ground about 90 m across, patches in it of about 20 m, and tufts
  // of about 4 m. One loop, so that the noise is compiled once.
  vec3 fields = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    float field = skyNoise(meters, i == 0 ? 90 : i == 1 ? 380 : 1900, uint(i == 0 ? 77 : i == 1 ? 3 : 9));
    if (i == 0) fields.x = field;
    else if (i == 1) fields.y = field;
    else fields.z = field;
  }
  float along = dot(meters, u_windDir);
  float gust = smoothstep(0.15, 1.0, 0.5 + 0.5 * sin(along * 0.16 - u_time * 1.35 + fields.y * 5.0));
  vec2 windDir;
  float wind = combineWind(u_wind * (0.18 + 0.82 * gust), u_windDir, inCells, windDir);
  float flutter = sin(u_time * (3.0 + 3.0 * dice.x) + dice.y * 6.283) * (0.25 + wind);

  float px = u_char.x / 13.0;               // a plant's own pixel, which grows with the characters
  vec3 color = u_colors[cls];
  float alpha = u_strength;
  float turn = 0.0;                        // radians, clockwise
  vec2 box = u_char;                       // the quad, device px
  vec2 anchor = vec2(0.5, 0.5);            // where the spot sits in it
  float bright = 1.0;
  int glyph = 0;
  float lush = fields.y;
  float fine = fields.z;
  float die = part(k, 0);
  // A character's width on the ground, m. Tufts finer than that only speckle, so they even out.
  float wide = u_char.x / u_cell.x * u_meterStep.x;
  float close = smoothstep(6.0, 2.0, wide);
  // 0-1: how well things grow here, in soft-edged patches; and how green the patch is.
  float growth = fields.x * 0.5 + lush * 0.5 + (fine - 0.5) * 0.3 * close;
  float green = smoothstep(0.34, 0.66, growth);
  bool ground = matter == ${Matter.bare} || matter == ${Matter.roof};
  float cover = ground ? smoothstep(0.42, 0.62, growth) : 1.0;
  bool weeds = matter == ${Matter.bare} && part(h, 16) < cover * 0.95;
  // A low bush here and there where it is lush: a clump of leaves, one at most to 8 m of ground,
  // which also picks the color of the flowers there.
  ivec2 plot = ivec2(floor(meters / 8.0));
  uint seed = cellHash((plot & ${SKY.wrap / 8 - 1}) + ivec2(311, 97));
  vec2 inBush = meters - (vec2(plot) + 0.25 + 0.5 * vec2(part(seed, 0), part(seed, 8))) * 8.0;
  float bushReach = 0.8 + 0.9 * part(seed, 16);
  inBush /= bushReach;
  float fromBush = length(inBush);
  bool bush = (matter == ${Matter.bare} || matter == ${Matter.grass}) && close > 0.5 && fromBush < 0.8 + 0.25 * dice.y &&
    part(seed, 24) < (matter == ${Matter.bare} ? cover : 0.2);
  if (u_onDark && night > 0.35 && die < 0.02 && (matter == ${Matter.grass} || weeds)) {
    // Fireflies: slow loops, each blinking on its own beat.
    float t = u_time * 0.6 + dice.x * 40.0;
    spot += vec2(sin(t) + sin(t * 0.37 + 1.0), cos(t * 0.83) + sin(t * 0.51)) * 9.0 * px;
    float blink = u_shimmer ? smoothstep(0.1, 0.9, sin(u_time * (0.7 + dice.y) + dice.x * 6.283)) : 0.6;
    gone = blink <= 0.0;
    v_glow = 1.0;
    matter = ${Matter.none};
    glyph = ${inkStart.flower};
    box = vec2(1.6 * u_char.x);
    color = vec3(0.95, 1.0, 0.45);
    alpha = blink * night;
  } else if (bush && inBush.y < -0.4) {
    // The clump's own body, from the sites at its top so that the leaves come after it.
    v_glow = 3.0;
    glyph = ${inkStart.flower};
    spot -= inBush * bushReach * u_cell / u_meterStep;
    box = vec2(2.3 * bushReach * u_cell.x / u_meterStep.x);
    color = mix(vec3(0.07, 0.18, 0.08), vec3(0.13, 0.2, 0.07), part(seed, 8));
    alpha *= 0.85;
  } else if (part(h, 24) < 0.06 && (matter == ${Matter.grass} || ground)) {
    // A soft wash under the blades: a patch is an area of its own tone before it is any strokes.
    gone = ground && cover < 0.05;
    v_glow = 2.0;
    glyph = ${inkStart.flower};
    box = vec2(6.5 * u_char.x);
    color = ground ? vec3(0.17, 0.25, 0.1) : color * mix(vec3(0.34, 0.42, 0.3), vec3(0.62, 0.78, 0.42), green);
    alpha *= ground ? 0.42 * cover : 0.3;
  } else if (bush) {
    // Round from above: lit on the side toward the sun, dark where it meets the ground.
    float lift = dot(inBush, normalize(u_crownSun.xy + 1e-4));
    bright = (1.15 - 0.5 * fromBush * fromBush) * (0.9 + 0.5 * lift) * (0.85 + 0.6 * part(k, 8));
    color = mix(vec3(0.24, 0.52, 0.2), vec3(0.42, 0.56, 0.2), part(seed, 8));
    glyph = ${pick('leaf', 'part(k, 24)')};
    box = u_char * (0.62 + 0.25 * dice.x);
    turn = (dice.y - 0.5) * 1.4 + flutter * 0.15;
    matter = ${Matter.crown};
  } else if (matter == ${Matter.grass} || matter == ${Matter.crop} || weeds) {
    bool crop = matter == ${Matter.crop};
    gone = crop && !u_cropBlades;
    if (weeds) color = mix(vec3(0.33, 0.4, 0.17), vec3(0.27, 0.45, 0.17), green);
    else if (crop) color *= u_cropTint;
    // A patch has one tone, from dry to deep, and its blades differ only a little.
    if (!weeds) color *= mix(vec3(1.12, 1.0, 0.72), vec3(0.74, 1.0, 0.72), smoothstep(0.32, 0.6, growth + (die - 0.5) * 0.1));
    bright = 0.72 + 0.5 * green + 0.35 * part(k, 8) + 0.35 * gust * wind;
    if (weeds) bright *= 0.7 + 0.3 * cover;
    float length_ = (crop ? 10.0 : weeds ? 6.0 + 5.0 * cover : 10.0 + 7.0 * fine) * (0.75 + 0.5 * dice.x);
    // A tuft leans one way, its blades a little apart.
    turn = (fine - 0.5) * 1.3 + (part(k, 16) - 0.5) * 0.7 + windDir.x * wind * 0.95 + flutter * 0.1;
    length_ *= 1.0 - 0.25 * wind * abs(windDir.y);
    // Flowers stand in drifts, each of one color.
    bool flower = !crop && close > 0.0 && die > 0.8 && fine > 0.66 && part(seed, 16) < 0.6;
    if (flower) {
      glyph = ${pick('flower', 'part(k, 24)')};
      box = u_char * 0.55;
      spot += vec2(sin(turn), -cos(turn)) * length_ * 0.6 * px;
      turn *= 0.3;
      float hue = part(seed, 0);
      color = hue < 0.4 ? vec3(1.0, 0.86, 0.36) : hue < 0.75 ? vec3(0.96, 0.95, 0.88) : vec3(0.98, 0.55, 0.62);
      if (!u_onDark) color *= 0.7;
      bright = 0.95;
      alpha *= 0.85 * close;
      matter = ${Matter.none};
    } else {
      // Tufts mostly, thicker where it is lush.
      glyph = ${inkStart.blade} + int(min(part(k, 24) * 1.6 + 1.3 * green, 2.0));
      box = vec2(0.62 * u_char.x, length_ * px);
      anchor = vec2(0.5, 1.0);
      alpha *= weeds ? 0.45 + 0.4 * close : 0.7 + 0.3 * close;
      matter = ${Matter.grass};
    }
  } else {
    // Bare earth, or a school's or a church's grounds, tinged with the class's color: faint grit.
    gone = die > 0.1 + 0.25 * fine;
    color = matter == ${Matter.roof} ? mix(u_ground, color, 0.4) : u_ground;
    glyph = ${pick('grit', 'part(k, 24)')};
    box = u_char * 0.7;
    bright = 0.55 + 0.35 * fields.x + 0.3 * die;
    turn = (dice.y - 0.5) * 0.8;
    alpha *= 0.4 + 0.4 * close;
  }

  if (gone) return;
  if (v_glow != 1.0) {
    color = daylit(min(color * bright, vec3(1.0))) * shade;
    // Streetlights and shop light fall on it as on the ground under it.
    if (u_lampShow > 0.0 && u_daylight < 0.75) {
      vec4 light = texelFetch(u_light, clamp(cell, ivec2(0), textureSize(u_light, 0) - 1), 0);
      int g = int(light.g * 255.0 + 0.5);
      bool brake = (g & 7) == ${LampState.beam} && (g >> 3) == ${BRAKE_GLOW.seed};
      if (light.a > 0.5 && !brake) {
        float clock = (g & 7) == ${LampState.candle} ? effectTime(cell, 1) : u_lifeTime;
        float pool = light.r * lampOn(g, clock, inCells) * switchedOn(g) * u_lampShow;
        color += (color * 1.6 + 0.12 * bright) * vec3(1.0, 0.78, 0.45) * pool;
      }
    }
    int state = raw & 3;
    if (state == ${CellState.hover}) color = min(color * 1.3, vec3(1.0));
    else if (state != ${CellState.none}) color = u_accent * (0.5 + 0.5 * bright);
  }

  alpha *= 1.0 - u_veil;

  // Plants grow in as they appear.
  box *= mix(0.55, 1.0, come);
  vec2 local = (q - anchor) * box;
  float c = cos(turn), s = sin(turn);
  vec2 p = (spot + vec2(local.x * c - local.y * s, local.x * s + local.y * c)) / u_size;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
  v_uv = q;
  v_rise = 1.0 - q.y;
  v_glyph = glyph;
  v_matter = matter;
  v_color = vec4(color, alpha * come);
}
`;

export const inkFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

in vec2 v_uv;
in float v_rise;
flat in int v_glyph;
flat in int v_matter;
flat in vec4 v_color;
flat in float v_glow;
uniform sampler2D u_atlas;
uniform float u_height;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_labelShift;
uniform vec2 u_labelCell;
uniform int u_matter[${MAX_CLASSES}];
uniform sampler2D u_overlay;
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
out vec4 o_color;

void main() {
  vec2 slot = vec2(v_glyph % ${INK_COLUMNS}, v_glyph / ${INK_COLUMNS});
  float ink = texture(u_atlas, (slot + v_uv) / vec2(${INK_COLUMNS}.0, ${INK_ROWS}.0)).r;
  vec3 color = v_color.rgb;
  if (v_glow > 0.0) {
    float away = length(v_uv - 0.5) * 2.0;
    if (v_glow > 2.0) {
      // Lumpy, not a ball.
      away *= 1.0 + 0.16 * sin(v_uv.x * 17.0) * sin(v_uv.y * 15.0 + 1.0);
      color *= 1.4 - 0.7 * v_uv.y - 0.3 * away * away;
    }
    ink = v_glow > 2.0 ? 1.0 - smoothstep(0.7, 1.0, away) : v_glow > 1.0 ? 1.0 - smoothstep(0.0, 1.0, away) : (1.0 - smoothstep(0.12, 0.3, away)) + 0.35 * (1.0 - smoothstep(0.0, 1.0, away));
  }
  if (v_matter == ${Matter.grass} && v_glow == 0.0) color *= 0.35 + 0.85 * v_rise;
  ink *= v_color.a;
  if (ink < 0.01) discard;
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  // Names, people, traffic and street hardware stay clear of it.
  if (any(greaterThan(texelFetch(u_overlay, ivec2((screen + u_labelShift) / u_labelCell), 0).rg, vec2(0.0)))) discard;
  vec2 inCells = (screen + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  if (v_glow != 1.0) {
    if ((int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) != 0) discard;
    vec4 fixture = texelFetch(u_fixtures, cell, 0);
    if (fixture.a > 0.0 && (int(fixture.g * 255.0 + 0.5) & 63) != ${FixturePart.shadow}) discard;
    if (v_glow > 1.0) {
      // A wash and a bush stay on the ground they are on.
      ivec2 on = ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0));
      if (u_matter[int(texelFetch(u_subClass, on, 0).r * 255.0 + 0.5)] != v_matter) discard;
      if (v_matter == ${Matter.roof} && texelFetch(u_subAttr, on, 0).r > 0.0) discard;
    } else if (v_matter == ${Matter.grass}) {
      // Blades reach over a road's edge, but never up a wall or into a crown.
      ivec2 subAt = ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0));
      int under = u_matter[int(texelFetch(u_subClass, subAt, 0).r * 255.0 + 0.5)];
      if (under == ${Matter.crown} || (under == ${Matter.roof} && texelFetch(u_subAttr, subAt, 0).r > 0.0)) discard;
    }
  }
  o_color = vec4(color, min(ink, 1.0));
}
`;
