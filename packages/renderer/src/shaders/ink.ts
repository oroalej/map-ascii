/**
 * The ink layer: characters drawn over the finished cells, one quad each, free of the cell grid
 * (ink.ts). Grass is blades that lean in the wind, crowns are leaves, water is drifting dashes,
 * roofs are letters picked by how the light falls on them, and bare ground carries a little grit.
 * Each site of a lattice fixed to the ground reads the surface under it from the cell pass, so
 * nothing is uploaded per character and the layer pans and zooms with the map.
 *
 * It is a program of its own (optional-programs.ts): it adds nothing to the select and glyph
 * shaders' cold compile, and until it links the map draws without it.
 */
import { MAX_CLASSES, ROOF_PAINT_COUNT } from '../classes';
import { CROWN_LIGHT, SUB, WIND_SHIFT } from '../glyphs/select';
import { RoofCode } from '../glyphs/roofs';
import { CellState } from '../picking';
import { FixturePart } from '../life/fixtures';
import { BRAKE_GLOW } from '../life/lamps';
import { LampState } from '../life/lights';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { skyNoiseGlsl } from '../life/sky';
import { cursorWindGlsl } from '../life/cursor-wind';
import { cellHashGlsl } from './hash';
import { ambientGlsl, cloudGlsl, cloudUniformsGlsl, lampGlsl } from './glyph';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** What a class's cells grow or carry (ink.ts `inkTables`). */
export const Matter = {
  none: 0,
  /** Blades, with flowers in drifts. */
  grass: 1,
  /** A tree's crown, shaded by its leaf masses. */
  crown: 2,
  /** Woods: leaves without a crown's shape, clumped by noise. */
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
  water: ['~', '-', '~', '_', '-', ','],
  /** By light, darkest first. */
  roof: ['-', '=', '+', 'x', 'o', 's', '#', '%', '&', '$', '@'],
  grit: ['.', ',', "'", '`', ':', '.'],
  flower: ['*', 'o', '*', '+'],
} as const;
export const INK_GLYPHS: readonly string[] = Object.values(INK_SETS).flat();
/** The glyph atlas's own layout (glyphs/atlas.ts): its first slot is blank. */
export const INK_COLUMNS = 16;
export const INK_ROWS = Math.ceil((INK_GLYPHS.length + 1) / INK_COLUMNS);
const start = Object.fromEntries(
  Object.keys(INK_SETS).map((name, i) => [
    name,
    Object.values(INK_SETS)
      .slice(0, i)
      .reduce((sum, set) => sum + set.length, 1),
  ]),
) as Record<keyof typeof INK_SETS, number>;
const pick = (set: keyof typeof INK_SETS, share: string) =>
  `${start[set]} + min(int(${share} * ${float(INK_SETS[set].length)}), ${INK_SETS[set].length - 1})`;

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
uniform vec2 u_room;       // 0-1: the share of a character's size that fits between the others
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
uniform vec3 u_glint;
uniform vec3 u_foam;
uniform vec3 u_ground;
uniform bool u_onDark;
uniform bool u_cropBlades;
uniform vec3 u_crownSun;
uniform vec2 u_sunDir;
uniform float u_sunGlint;
uniform float u_strength;
uniform float u_veil;      // 0-1: mist lying over open ground and water
uniform sampler2D u_glyphs;
uniform sampler2D u_shade;
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
uniform sampler2D u_subId;
uniform vec3 u_roofs[${ROOF_PAINT_COUNT}];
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
flat out float v_glow;       // a firefly's halo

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
  if (matter == ${Matter.roof} || matter == ${Matter.water}) {
    // Letters keep to rows and columns, as type does.
    if (between) return;
    fresh.x = (site.x & 2) != 0;
    if (fresh.x) come *= u_fade.x;
    if (come <= 0.02) return;
    spot = matter == ${Matter.water} ? vec2(spot.x, base.y) : base;
    subAt = clamp(ivec2(floor((spot + u_shift) / perSub)), ivec2(0), subSize - 1);
    cls = int(texelFetch(u_subClass, subAt, 0).r * 255.0 + 0.5);
    if (u_matter[cls] != matter) matter = 0;
  }
  if (matter == 0) return;
  vec4 attr = texelFetch(u_subAttr, subAt, 0);
  vec2 inCells = (spot + u_shift) / u_cell;
  ivec2 cell = ivec2(floor(inCells));
  vec2 meters = u_meterOrigin + inCells * u_meterStep;
  vec3 shades = texture(u_shade, inCells / vec2(textureSize(u_shade, 0))).rgb;
  bool stands = matter == ${Matter.crown} || (matter == ${Matter.roof} && attr.r > 0.0);
  int raw = int(texelFetch(u_glyphs, clamp(cell, ivec2(0), textureSize(u_glyphs, 0) - 1), 0).b * 255.0 + 0.5);
  float shade = stands ? shades.g : shades.r;
  cloudShade = cloudAt(inCells);
  float night = darkness();

  // The wind crosses the ground in gusts: a wave with ragged fronts, and the pointer's own breeze.
  // Roofs and water need none of it, nor the growth below.
  bool swells = matter == ${Matter.water};
  bool roofed = matter == ${Matter.roof} && attr.r > 0.0;
  bool grows = !swells && !roofed;
  // Up to three fields of noise, by what the site carries: the ragged edge of a gust, lush patches
  // about 20 m across and finer ones of about 4 m; or water's two swells, drifting row by row; or
  // a roof's weathering. One loop, so that the noise is compiled once.
  float flow = u_time * (0.9 + part(cellHash(ivec2(root.y, 31)), 0) * 1.3);
  vec3 fields = vec3(0.0);
  for (int i = 0; i < 3; i++) {
    if (i >= (grows ? 3 : swells ? 2 : 1)) break;
    vec2 from = !swells ? meters : i == 0 ? meters * vec2(0.5, 1.6) + vec2(flow, u_time * 0.25)
      : meters * vec2(0.6, 1.4) - vec2(u_time * 0.4, 0.0);
    int size = grows ? (i == 0 ? 512 : i == 1 ? 380 : 1900) : swells ? (i == 0 ? 900 : 1700) : 2600;
    int seed = grows ? (i == 0 ? 77 : i == 1 ? 3 : 9) : swells ? 21 + i : 41;
    float field = skyNoise(from, size, uint(seed));
    if (i == 0) fields.x = field;
    else if (i == 1) fields.y = field;
    else fields.z = field;
  }
  float ragged = grows ? fields.x : 0.0;
  float along = dot(meters, u_windDir);
  float gust = smoothstep(0.15, 1.0, 0.5 + 0.5 * sin(along * 0.16 - u_time * 1.35 + ragged * 7.0));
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
  float lush = grows ? fields.y : 0.0;
  float fine = fields.z;
  float die = part(k, 0);

  bool weeds = matter == ${Matter.bare} && lush * 0.55 + fine * 0.45 > 0.36;
  bool yard = matter == ${Matter.roof} && !roofed;
  if (u_onDark && night > 0.35 && die < 0.02 && (matter == ${Matter.grass} || matter == ${Matter.woods} || matter == ${Matter.crown} || weeds)) {
    // Fireflies: slow loops, each blinking on its own beat.
    float t = u_time * 0.6 + dice.x * 40.0;
    spot += vec2(sin(t) + sin(t * 0.37 + 1.0), cos(t * 0.83) + sin(t * 0.51)) * 9.0 * px;
    float blink = u_shimmer ? smoothstep(0.1, 0.9, sin(u_time * (0.7 + dice.y) + dice.x * 6.283)) : 0.6;
    gone = blink <= 0.0;
    v_glow = 1.0;
    matter = ${Matter.none};
    glyph = ${start.flower};
    box = vec2(1.6 * u_char.x);
    color = vec3(0.95, 1.0, 0.45);
    alpha = blink * night;
  } else if (matter == ${Matter.grass} || matter == ${Matter.crop} || weeds) {
    bool crop = matter == ${Matter.crop};
    gone = crop && !u_cropBlades;
    if (weeds) color = mix(u_ground, vec3(0.36, 0.54, 0.18), 0.8);
    else if (crop) color *= u_cropTint;
    // Deep where it is lush, straw where it is dry, and no two blades quite alike.
    vec3 dry = min(color * vec3(1.3, 1.02, 0.6), 1.0);
    color = mix(dry, color * vec3(0.72, 1.0, 0.78), smoothstep(0.3, 0.68, lush + (die - 0.5) * 0.3));
    bright = 0.75 + 0.85 * part(k, 8) + 0.35 * gust * wind;
    float length_ = (crop ? 10.0 : weeds ? 9.0 : 11.0 + 7.0 * fine) * (0.7 + 0.6 * dice.x);
    turn = (part(k, 16) - 0.5) * 1.15 + windDir.x * wind * 0.95 + flutter * 0.1;
    length_ *= 1.0 - 0.25 * wind * abs(windDir.y);
    bool flower = !crop && die > 0.86 && fine > 0.48;
    if (flower) {
      glyph = ${pick('flower', 'part(k, 24)')};
      box = u_char * 0.62;
      spot += vec2(sin(turn), -cos(turn)) * length_ * 0.6 * px;
      turn *= 0.3;
      float hue = part(k, 24);
      color = hue < 0.4 ? vec3(1.0, 0.86, 0.36) : hue < 0.75 ? vec3(0.96, 0.95, 0.88) : vec3(0.98, 0.55, 0.62);
      if (!u_onDark) color *= 0.7;
      bright = 1.05;
      alpha *= 0.9;
      matter = ${Matter.none};
    } else {
      // A lone blade here and there, tufts where it is lush.
      glyph = ${start.blade} + int(min(part(k, 24) * 2.2 + lush, 2.0));
      box = vec2(0.62 * u_char.x, length_ * px);
      anchor = vec2(0.5, 1.0);
      matter = ${Matter.grass};
    }
  } else if (matter == ${Matter.crown} || matter == ${Matter.woods}) {
    float light;
    if (matter == ${Matter.crown}) {
      // The crown's own banks (glyphs/select.ts crownLight), so the leaves turn with its masses.
      vec2 local = attr.gb * 2.0 - 1.0;
      int layer = int(attr.a * 255.0 + 0.5);
      vec3 normal = normalize(vec3(local * ${float(CROWN_LIGHT.tilt)}, sqrt(max(${float(CROWN_LIGHT.minZ)}, 1.0 - dot(local, local)))));
      light = ${float(CROWN_LIGHT.base)} + ${float(CROWN_LIGHT.gain)} * dot(normal, normalize(u_crownSun));
      light *= 1.0 - 0.55 * smoothstep(0.45, 1.0, length(local));
      light *= 0.7 + 0.12 * float(layer & 3);
    } else light = 0.35 + 0.75 * smoothstep(0.3, 0.7, fine);
    bright = light * (0.9 + 1.5 * part(k, 8) * part(k, 8)) + 0.25 * gust * wind;
    color = mix(color, color * vec3(1.55, 1.18, 0.55), part(k, 16) * 0.5);
    glyph = ${pick('leaf', 'part(k, 24)')};
    box = u_char * (0.65 + 0.45 * dice.x);
    turn = (dice.y - 0.5) * 1.6 + flutter * 0.28;
    spot += windDir * (wind * 2.4 + flutter * 0.5) * px;
    if (die > 0.988 && u_shimmer && u_wind > 0.0) {
      // Now and then a leaf lets go and rides the wind down.
      float fall = fract(u_time * 0.11 + dice.x);
      spot += (windDir * 80.0 + vec2(sin(fall * 19.0) * 7.0, 26.0)) * fall * px;
      turn += fall * 11.0;
      alpha *= sin(fall * 3.1416);
      color = mix(color, vec3(0.8, 0.66, 0.24), 0.6);
      matter = ${Matter.none};
    } else matter = ${Matter.crown};
  } else if (matter == ${Matter.water}) {
    // Crests drift on, row by row, showing where two slow swells meet.
    float crest = smoothstep(0.34, 0.66, fields.x * 0.6 + fields.y * 0.4 + (die - 0.5) * 0.2);
    gone = crest <= 0.03;
    spot.x += fract(flow * 0.35 + dice.x) * u_char.x;
    glyph = ${pick('water', 'part(k, 24)')};
    box = u_char;
    color = mix(color, u_foam, 0.15 + 0.45 * crest * die);
    bright = 0.6 + 0.55 * crest;
    alpha *= 0.35 + 0.65 * crest;
    // The sun, or the moon, catches a few of them.
    float catches = max(u_sunGlint * 0.5, u_moon * night * 0.5);
    if (die > 0.9 && crest > 0.45 && catches > 0.0) {
      glyph = ${start.flower + 3};
      color = u_glint;
      bright = 0.5 + catches * (u_shimmer ? 0.6 + 0.6 * sin(u_time * 3.0 + dice.x * 6.283) : 0.8);
    }
  } else if (yard) {
    // A school's or a church's grounds: worn earth and tufts, only tinged with the class's color.
    gone = die > 0.5;
    color = mix(u_ground, color, 0.4);
    glyph = ${pick('grit', 'part(k, 24)')};
    box = u_char * 0.7;
    bright = 0.55 + 0.7 * fine;
    turn = (dice.y - 0.5) * 0.8;
  } else if (matter == ${Matter.roof}) {
    // A shop's awning hangs out over its wall (select.ts frontage): it keeps its own stripes.
    gone = ((raw >> ${WIND_SHIFT}) & 15) != 0;
    int paint = int(texelFetch(u_subId, subAt, 0).a * 255.0 + 0.5);
    if (paint > 0) color = u_roofs[min(paint, ${ROOF_PAINT_COUNT}) - 1];
    // Slopes toward the sun take the heavy letters, slopes away the light ones.
    int roof = int(attr.a * 255.0 + 0.5);
    float theta = attr.b * 3.14159265;
    vec2 normal = roof == ${RoofCode.endPos} || roof == ${RoofCode.endNeg} ? vec2(cos(theta), sin(theta)) : vec2(-sin(theta), cos(theta));
    if (roof == ${RoofCode.sideNeg} || roof == ${RoofCode.endNeg}) normal = -normal;
    float lit = roof == ${RoofCode.none} ? 0.12 : roof == ${RoofCode.ridge} ? 0.55 : dot(normal, u_sunDir);
    // Courses run along the ridge, and the odd sheet has weathered.
    float weather = fields.x * 0.6 + part(k, 8) * 0.4;
    float level = clamp(0.5 + 0.42 * lit + (weather - 0.5) * 0.6, 0.0, 1.0) * mix(0.5, 1.0, shade);
    glyph = ${pick('roof', 'level')};
    bright = 0.85 + 0.95 * level;
    color = mix(color, vec3(1.0, 0.97, 0.88), 0.12 + 0.14 * level);
    // A little over its box: the glyph fills only the middle of it.
    box = u_char * 1.15;
  } else {
    // Bare ground.
    gone = die > 0.3 + 0.35 * fine;
    color = u_ground;
    glyph = ${pick('grit', 'part(k, 24)')};
    box = u_char * 0.7;
    bright = 0.6 + 0.7 * lush + 0.4 * die;
    turn = (dice.y - 0.5) * 0.8;
  }

  if (gone) return;
  if (v_glow == 0.0) {
    color = daylit(min(color * bright, vec3(1.0))) * shade;
    // Streetlights and shop light fall on it as on the ground under it.
    if (u_lampShow > 0.0 && u_daylight < 0.75) {
      vec4 light = texelFetch(u_light, clamp(cell, ivec2(0), textureSize(u_light, 0) - 1), 0);
      int g = int(light.g * 255.0 + 0.5);
      bool brake = (g & 7) == ${LampState.beam} && (g >> 3) == ${BRAKE_GLOW.seed};
      if (light.a > 0.5 && !brake && matter != ${Matter.water}) {
        float clock = (g & 7) == ${LampState.candle} ? effectTime(cell, 1) : u_lifeTime;
        float pool = light.r * lampOn(g, clock, inCells) * switchedOn(g) * u_lampShow;
        color += (color * 1.6 + 0.12 * bright) * vec3(1.0, 0.78, 0.45) * pool * (stands && matter == ${Matter.roof} ? 0.5 : 1.0);
      }
    }
    int state = raw & 3;
    if (state == ${CellState.hover}) color = min(color * 1.3, vec3(1.0));
    else if (state != ${CellState.none}) color = u_accent * (0.5 + 0.5 * bright);
  }

  if (!stands) alpha *= 1.0 - u_veil;

  // Newcomers grow in: letters as the room between their neighbours does, plants as they appear.
  if (stands && matter == ${Matter.roof} || swells) {
    vec2 room = mix(vec2(1.0), u_room, vec2(fresh));
    box *= min(room.x, room.y);
  } else box *= mix(0.55, 1.0, come);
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
    ink = (1.0 - smoothstep(0.12, 0.3, away)) + 0.35 * (1.0 - smoothstep(0.0, 1.0, away));
  }
  if (v_matter == ${Matter.grass}) color *= 0.35 + 0.85 * v_rise;
  ink *= v_color.a;
  if (ink < 0.03) discard;
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  // Names, people, traffic and street hardware stay clear of it.
  if (any(greaterThan(texelFetch(u_overlay, ivec2((screen + u_labelShift) / u_labelCell), 0).rg, vec2(0.0)))) discard;
  vec2 inCells = (screen + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  if (v_glow == 0.0) {
    if ((int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) != 0) discard;
    vec4 fixture = texelFetch(u_fixtures, cell, 0);
    if (fixture.a > 0.0 && (int(fixture.g * 255.0 + 0.5) & 63) != ${FixturePart.shadow}) discard;
    if (v_matter == ${Matter.grass} || v_matter == ${Matter.water}) {
      // Blades reach over a road's edge, but never up a wall or into a crown.
      ivec2 subAt = ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0));
      int under = u_matter[int(texelFetch(u_subClass, subAt, 0).r * 255.0 + 0.5)];
      if (under == ${Matter.crown} || (under == ${Matter.roof} && texelFetch(u_subAttr, subAt, 0).r > 0.0)) discard;
    }
  }
  o_color = vec4(color, min(ink, 1.0));
}
`;
