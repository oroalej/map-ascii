/**
 * Water, drawn per pixel over the finished cells (water.ts). Three small programs, each linked on
 * its own (optional-programs.ts), so they add nothing to the select and glyph shaders' compile:
 *
 * - `waterFieldFragment` finds the water at half resolution, with the smooth line between the
 *   cells' samples for its bank, and the swells crossing it.
 * - `wakeVertex` and `wakeFragment` draw each moving boat's wake into the same texture.
 * - `waterFragment` paints the surface from it: depth, swells, the lapping edge, sky, wakes, and rows of
 *   characters over them all.
 */
import { SUB } from '../glyphs/select';
import { FixturePart } from '../life/fixtures';
import { skyNoiseGlsl } from '../life/sky';
import { LampState } from '../life/lights';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { ambientGlsl } from './glyph';
import { cellHashGlsl } from './hash';
import { INK_COLUMNS, INK_ROWS, INK_SETS, INK_SLOT, inkStart } from './ink';

/** Boats whose wakes are drawn at once. */
export const WAKES = 12;

/**
 * Half the canvas: x foam, y the wake's wave (half is still), z how much of it is water, and w how
 * near the crest of a swell it is, where two that run long from left to right are level.
 */
export const waterFieldFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_subClass;
uniform float u_height;    // of the canvas, device px
uniform float u_scale;     // canvas px to one of these
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform ivec4 u_waters;    // the water classes
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform float u_time;
out vec4 o_color;

${cellHashGlsl}
${skyNoiseGlsl}

void main() {
  vec2 screen = vec2(gl_FragCoord.x * u_scale, u_height - gl_FragCoord.y * u_scale);
  vec2 at = (screen + u_shift) * vec2(${SUB.cols}.0, ${SUB.rows}.0) / u_cell;
  ivec2 centre = ivec2(floor(at));
  ivec2 last = textureSize(u_subClass, 0) - 1;
  vec2 f = at - vec2(centre) - 0.5;
  // A quadratic B-spline over the 3 x 3 samples around it, so the bank is a line and not steps.
  float share = 0.0;
  for (int i = 0; i < 9; i++) {
    ivec2 by = ivec2(i % 3, i / 3) - 1;
    vec2 d = vec2(by);
    vec2 side = 0.5 + d * f;
    vec2 w = mix(0.5 * side * side, 0.75 - f * f, vec2(equal(by, ivec2(0))));
    int cls = int(texelFetch(u_subClass, clamp(centre + by, ivec2(0), last), 0).r * 255.0 + 0.5);
    share += any(equal(ivec4(cls), u_waters)) ? w.x * w.y : 0.0;
  }
  vec2 swells = vec2(0.0);
  if (share > 0.0) {
    vec2 meters = u_meterOrigin + (screen + u_shift) / u_cell * u_meterStep;
    for (int i = 0; i < 2; i++) {
      vec2 from = meters * (i == 0 ? vec2(0.55, 1.7) : vec2(0.8, 2.3)) + u_time * (i == 0 ? vec2(0.42, 0.13) : vec2(-0.3, 0.1));
      float swell = skyNoise(from, i == 0 ? 1000 : 1500, uint(21 + i));
      if (i == 0) swells.x = swell; else swells.y = swell;
    }
  }
  float ridge = 1.0 - abs(swells.x - swells.y) * 2.6;
  float crest = clamp(ridge * 0.6 + (swells.x + swells.y - 1.0) * 0.8, 0.0, 1.0);
  o_color = vec4(0.0, 0.5, share, crest);
}
`;

/** One quad a boat: v_at is metres behind the bow and to the side of the keel line. */
export const wakeVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

uniform vec2 u_size;                 // the canvas, device px
uniform vec4 u_boats[${WAKES}];      // bow, and one metre ahead of it, device px
uniform vec4 u_hulls[${WAKES}];      // length and beam, the wake's reach, all metres; its strength
uniform vec4 u_waves[${WAKES}];      // the bow on the ground, metres; the waves' length and age
out vec2 v_at;
out vec2 v_ground;
flat out vec4 v_hull;
flat out vec2 v_wave;

void main() {
  int boat = gl_VertexID / 6;
  int corner = gl_VertexID % 6;
  vec2 q = vec2(corner == 1 || corner == 2 || corner == 4 ? 1.0 : 0.0, corner == 2 || corner == 4 || corner == 5 ? 1.0 : 0.0);
  vec4 pose = u_boats[boat];
  v_hull = u_hulls[boat];
  v_wave = u_waves[boat].zw;
  vec2 ahead = pose.zw;
  vec2 across = vec2(-ahead.y, ahead.x);
  float total = v_hull.x + v_hull.z;
  // A little past the bow, and as wide as the arms open.
  v_at = vec2(mix(-1.5, total, q.x), mix(-1.0, 1.0, q.y) * (total * 0.42 + 2.0));
  vec2 px = pose.xy - ahead * v_at.x + across * v_at.y;
  float perMetre = max(length(ahead), 1e-4);
  v_ground = u_waves[boat].xy + (px - pose.xy) / perMetre;
  px /= u_size;
  gl_Position = vec4(px.x * 2.0 - 1.0, 1.0 - px.y * 2.0, 0.0, 1.0);
}
`;

/**
 * A ship's wave pattern as deep water makes it: every wave that keeps up with the boat, which fans
 * out to 19.5 degrees either side whatever its speed (Kelvin).
 */
export const wakeFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;

in vec2 v_at;
in vec2 v_ground;
flat in vec4 v_hull;
flat in vec2 v_wave;
uniform float u_texel;     // metres to a pixel here
out vec4 o_color;

${cellHashGlsl}
${skyNoiseGlsl}

void main() {
  float behind = v_at.x, off = abs(v_at.y);
  float astern = behind - v_hull.x;
  float left = clamp(1.0 - astern / v_hull.z, 0.0, 1.0);
  float started = smoothstep(-0.2, 0.6, behind);
  float x = max(behind, 0.05);
  float slope = off / x;
  // The waves crossing behind the boat: the direction of travel that reaches this point, as a
  // tangent. Those opening from the bow meet them on the arms, where all of them run one way.
  float turn = (1.0 - sqrt(max(1.0 - 8.0 * slope * slope, 0.0))) / max(4.0 * slope, 1e-3);
  float wavelengths = 6.2831853 / v_wave.x;
  float crossing = cos(wavelengths * sqrt(1.0 + turn * turn) * (x + off * turn) - 0.8);
  // Patches of the water's own, which the foam breaks up along.
  vec2 patches = vec2(0.0);
  for (int i = 0; i < 2; i++) {
    vec2 from = i == 0 ? v_ground * 1.3 : vec2(v_ground.x * 2.9 - v_ground.y * 2.1, v_ground.x * 2.1 + v_ground.y * 2.9);
    float n = skyNoise(from, 8192, uint(61 + i));
    if (i == 0) patches.x = n; else patches.y = n;
  }
  float rough = patches.x * 0.6 + patches.y * 0.4;
  float opening = cos(wavelengths * (1.2247 * x + 0.866 * off) - 0.8 + (patches.x - 0.5) * 1.1);

  // The arms: a crest that widens and softens as it runs out, feathered into short crests.
  float armAt = x * 0.3535;
  float soft = max(0.3 + 0.045 * x, u_texel * 1.2);
  float outside = (off - armAt) / soft;
  float arm = exp(-outside * outside * (outside > 0.0 ? 2.2 : 0.28));
  float inside = 1.0 - smoothstep(-0.4, 0.8, outside);
  // Waves finer than a few pixels only shimmer.
  float drawn = smoothstep(4.0, 9.0, v_wave.x * 0.67 / u_texel);
  float crests = arm * mix(0.62, 0.16 + 0.95 * smoothstep(-0.1, 1.0, opening), drawn) * (0.5 + 0.9 * rough);
  float wave = (crossing * inside * 0.8 * smoothstep(0.0, v_wave.x * 0.6, astern + 0.5 * v_hull.x) * (1.0 - arm)
    + opening * arm * 0.8) * drawn * left * started;

  // Churned water: white at the stern, wandering a little, and going out in patches.
  float width = max(0.42 * v_hull.y + 0.035 * max(astern, 0.0), u_texel);
  float wander = (patches.x - 0.5) * min(max(astern, 0.0) * 0.12, 1.2);
  float trail = exp(-pow(abs(v_at.y + wander) / width, 2.0) * 1.3) * smoothstep(-0.8, 0.2, astern);
  float age = clamp(astern / (v_hull.z * 0.75), 0.0, 1.0);
  float churn = trail * smoothstep(age * 0.72, age * 0.72 + 0.34, rough + 0.22) * (1.0 - age * 0.55);
  // Water folding off the bow, close along the hull.
  float hull = 0.5 * v_hull.y * smoothstep(0.0, 0.35 * v_hull.x, behind);
  float fold = exp(-pow((off - hull) / max(0.22, u_texel), 2.0)) * (1.0 - smoothstep(0.0, 1.2, astern)) * started * 0.7;

  float foam = max(max(crests * pow(left, 1.3) * started * 0.85, churn), fold) * v_hull.w;
  wave *= v_hull.w;
  float share = clamp(max(foam, inside * left * started * 0.9), 0.0, 1.0);
  // Premultiplied, so where two wakes cross the later one covers its share of the other.
  o_color = vec4(foam, (0.5 + 0.5 * clamp(wave, -1.0, 1.0)) * share, 0.0, share);
}
`;

const letter = (set: keyof typeof INK_SETS, level: string) =>
  `${inkStart[set]} + min(int(${level} * ${INK_SETS[set].length}.0), ${INK_SETS[set].length - 1})`;

/** The surface is drawn in squares this wide, canvas px, and only in those with water in them. */
export const WATER_SQUARE = 64;

export const waterVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
uniform sampler2D u_field;
uniform vec2 u_size;
uniform int u_across;      // squares to a row
void main() {
  // The field's texels averaged 8 x 8: any water in a square, or just past it, shows in one of these.
  vec2 corner = vec2(gl_InstanceID % u_across, gl_InstanceID / u_across) * ${WATER_SQUARE}.0;
  float wet = 0.0;
  for (int i = 0; i < 36; i++)
    wet += textureLod(u_field, (corner + (vec2(i % 6, i / 6) - 0.5) * ${WATER_SQUARE / 4}.0) / u_size, 3.0).b;
  vec2 p = (corner + vec2(gl_VertexID & 1, gl_VertexID >> 1) * ${WATER_SQUARE}.0) / u_size;
  gl_Position = wet > 0.0 ? vec4(p * 2.0 - 1.0, 0.0, 1.0) : vec4(2.0, 2.0, 2.0, 1.0);
}
`;

/**
 * The surface, premultiplied over the cells: what stands in the water still shows through it. Its
 * rows of characters are as high as the swells under them, and drift, each at its own pace.
 */
export const waterFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_field;
uniform sampler2D u_overlay;
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
uniform sampler2D u_atlas;
uniform sampler2D u_light;
uniform vec2 u_size;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_labelShift;
uniform vec2 u_labelCell;
uniform vec2 u_char;       // a letter's box, device px
uniform vec4 u_rows;       // between letters and between rows, and the first one's offset, device px
uniform ivec2 u_rowBase;   // which letter on the ground that is
uniform vec2 u_rowMeters;  // between letters, metres; 0-1: how far in the ones between them are
uniform float u_time;
uniform float u_daylight;
uniform float u_moon;
uniform vec3 u_noonLift;
uniform vec3 u_body;       // the water itself, its shallows, its depths, foam and glint
uniform vec3 u_shallow;
uniform vec3 u_deep;
uniform vec3 u_trough;     // the dark back of a wave
uniform vec3 u_foam;
uniform vec3 u_glint;
uniform vec3 u_disc;       // the moon or the sun in the water, device px
uniform vec2 u_sky;        // how strongly the moon's disc shows, and the glare
uniform vec2 u_reach;      // mip levels: the lapping edge's, and the bank's slope
uniform float u_lamps;     // 0-1: how far the streetlights are on
uniform float u_detail;    // 0-1: how far in close the swells show
uniform float u_strength;
out vec4 o_color;

float cloudShade = 1.0;
${cellHashGlsl}
${ambientGlsl}

vec4 painted = vec4(0.0);
void paint(vec3 color, float share) {
  painted = painted * (1.0 - share) + vec4(color, 1.0) * share;
}

void main() {
  vec4 field = textureLod(u_field, gl_FragCoord.xy / u_size, 0.0);
  if (field.b < 0.02) discard;
  vec2 screen = vec2(gl_FragCoord.x, u_size.y - gl_FragCoord.y);
  ivec2 cell = ivec2((screen + u_shift) / u_cell);
  // Names, boats and street hardware stay clear of it.
  vec4 over = texelFetch(u_overlay, ivec2((screen + u_labelShift) / u_labelCell), 0);
  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  if (over.r + over.g > 0.0 || (int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) != 0 ||
      (fixture.a > 0.0 && (int(fixture.g * 255.0 + 0.5) & 63) != ${FixturePart.shadow})) discard;

  // How far out from the bank, from the field's blurred levels: four reads half a texel apart
  // hide the coarse texels' own facets.
  vec2 texel = 1.0 / vec2(textureSize(u_field, 0));
  float near = 0.0;
  vec2 far = vec2(0.0);
  for (int i = 0; i < 8; i++) {
    float lod = i < 4 ? u_reach.x : u_reach.y;
    vec2 by = vec2(i & 1, (i >> 1) & 1) - 0.5;
    vec4 blurred = textureLod(u_field, gl_FragCoord.xy / u_size + by * texel * exp2(lod), lod) * 0.25;
    if (i < 4) near += blurred.b; else far += blurred.ba;
  }
  float depth = smoothstep(0.42, 1.0, far.x);
  // The swells' own sets: stretches of livelier and of calmer water.
  float broad = far.y / max(far.x, 0.1);
  float crest = field.a, wave = field.g * 2.0 - 1.0;

  // Muddy shallows, the water's own color, and the deep.
  float out_ = clamp(depth + (broad - 0.4) * 0.5 * depth, 0.0, 1.0);
  paint(mix(mix(u_shallow, u_body, smoothstep(0.0, 0.6, out_)), u_deep, smoothstep(0.4, 1.0, out_)), 0.6);
  // Swells: a lit face and a dark back.
  float lift = (crest - 0.42) * u_detail * (0.4 + 0.6 * depth);
  paint(lift > 0.0 ? mix(u_body, u_foam, 0.25) : u_trough, clamp(lift > 0.0 ? lift * 0.45 : -lift * 0.8, 0.0, 1.0));
  // The wake's waves catch the sky on one side and fall dark on the other.
  paint(wave > 0.0 ? mix(u_body, u_foam, 0.4) : u_trough, min(abs(wave) * 0.6, 1.0));
  // The edge laps up the bank and slides back, leaving a second, fainter line behind it.
  float lap = 0.6 + 0.1 * sin(u_time * 0.8 + crest * 6.0 + broad * 20.0);
  float lively = smoothstep(0.1, 0.75, crest * 0.7 + broad * 0.5);
  float edge = smoothstep(0.1, 0.0, abs(near - lap)) * (0.12 + 0.5 * lively) + smoothstep(0.1, 0.0, abs(near - lap - 0.2)) * 0.35 * lively * lively;
  paint(u_foam, edge * u_detail);
  paint(u_foam, min(field.r * 0.55, 0.9));

  // The sky in the water, its rows slipping past each other.
  float slip = floor((screen.y + u_rows.w) / u_rows.y * 2.0);
  vec2 inDisc = (screen - u_disc.xy + vec2((sin(slip * 1.7 + u_time * 0.9) * (0.2 + 0.5 * crest) + sin(slip * 0.6 - u_time * 0.5) * 0.3) * u_char.x, 0.0)) / u_disc.z;
  float away = length(inDisc);
  float disc = smoothstep(1.03, 0.97, away) * u_sky.x;
  float glare = exp(-away * away * 0.7) * u_sky.y;
  // The moon's seas.
  float seas = smoothstep(0.42, 0.2, length(inDisc - vec2(-0.32, -0.28))) + smoothstep(0.34, 0.12, length(inDisc - vec2(0.2, -0.42)))
    + smoothstep(0.5, 0.2, length((inDisc - vec2(-0.38, 0.22)) * vec2(1.0, 0.8))) * 0.8;
  float face = disc * (1.0 - 0.6 * min(seas, 1.0)) * (0.75 + 0.35 * crest);

  // Lamps on the bank and on the bridges trail down the water.
  float trail = 0.0;
  if (u_lamps > 0.0) {
    vec2 lights = vec2(textureSize(u_light, 0));
    vec2 from = (screen + u_shift) / u_cell + vec2(sin(slip * 2.1 + u_time * 1.6) * (0.3 + crest), 0.0);
    for (int i = 0; i < 6; i++) {
      vec2 at = max(from - vec2(0.0, float(i) * 2.0), vec2(0.5)) / lights;
      vec4 light = textureLod(u_light, at, 0.0);
      int state = int(texelFetch(u_light, ivec2(at * lights), 0).g * 255.0 + 0.5) & 7;
      if (state != ${LampState.beam} && state != ${LampState.dead}) trail = max(trail, light.r * (1.0 - float(i) / 6.5));
    }
    trail *= u_lamps * (0.45 + 0.55 * crest);
  }

  // Two sets of rows, the finer coming in as the letters of the coarser one part.
  float ink = 0.0;
  vec3 inkColor = vec3(0.0);
  float lod = max(log2(${INK_SLOT[0]}.0 / u_char.x), 0.0);
  for (int i = 0; i < 2; i++) {
    float in_ = i == 0 ? 1.0 - u_rowMeters.y : u_rowMeters.y;
    // The moon's letters are too heavy to overlap.
    in_ = face > 0.0 ? step(0.5, in_) : in_;
    vec2 gap = u_rows.xy / float(1 + i);
    vec2 at = (screen + u_rows.zw) / gap;
    int row = u_rowBase.y * (1 + i) + int(floor(at.y));
    float pace = float(cellHash(ivec2(row, 31)) & 255u) / 255.0;
    float drift = (pace * 90.0 + u_time * (0.15 + 0.4 * fract(pace * 7.0))) * float(1 + i) / u_rowMeters.x;
    vec2 slot = floor(vec2(at.x - drift, at.y));
    vec2 centre = (slot + 0.5 + vec2(drift, 0.0)) * gap - u_rows.zw;
    float die = float(cellHash(ivec2(int(slot.x) + u_rowBase.x * (1 + i), row)) & 255u) / 255.0;
    vec4 under = textureLod(u_field, vec2(centre.x, u_size.y - centre.y) / u_size, 0.5);
    float foam = min(under.r * 1.2, 1.0);
    float high = clamp((under.a - 0.12) * 1.15 + (die - 0.5) * 0.36 + abs(under.g * 2.0 - 1.0) * 0.3, 0.0, 1.0);
    float gleam = min(glare * smoothstep(0.35, 0.8, high + die * 0.25), 1.0);
    if (u_time > 0.0) gleam *= 0.7 + 0.3 * sin(u_time * (1.5 + 2.0 * fract(die * 13.0)) + die * 6.283);
    int glyph = face > 0.05 ? ${letter('roof', 'clamp(0.3 + face * 0.6 + (die - 0.5) * 0.35, 0.0, 1.0)')}
      : foam > 0.35 ? ${letter('foam', 'clamp(foam * 0.8 + (die - 0.5) * 0.5, 0.0, 1.0)')} : ${letter('water', 'high')};
    vec2 inBox = (screen - centre) / u_char + 0.5;
    vec2 place = (vec2(glyph % ${INK_COLUMNS}, glyph / ${INK_COLUMNS}) + clamp(inBox, 0.02, 0.98)) / vec2(${INK_COLUMNS}.0, ${INK_ROWS}.0);
    float mark = textureLod(u_atlas, place, lod).r * in_;
    vec3 tint = mix(mix(u_body, u_foam, 0.3 + 0.45 * high), u_foam, foam);
    tint = mix(tint, u_glint, max(gleam, min(face * 1.4, 1.0)));
    mark *= clamp(0.24 + 0.7 * high * high + foam + gleam + face, 0.0, 1.0);
    inkColor += tint * mark;
    ink += mark;
  }
  // Letters stop short of the bank.
  float clear = smoothstep(0.55, 0.9, near);
  paint(inkColor / max(ink, 1e-3), min(ink, 1.0) * clear * (1.0 - face * 0.9));
  vec3 color = daylit(painted.rgb);
  // The sky's own light, whatever the hour does to the water.
  color += u_glint * (face * (0.16 + 0.75 * min(ink, 1.0)) + glare * (0.05 + 0.1 * crest + 0.35 * min(ink, 1.0) * crest)) * clear;
  color += vec3(1.0, 0.78, 0.45) * trail * (0.55 + 0.9 * min(ink, 1.0));

  o_color = vec4(color, painted.a) * (u_strength * smoothstep(0.25, 0.75, field.b));
}
`;
