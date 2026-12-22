/**
 * Glyph pass: full-resolution draw. Each pixel finds its cell (the grid is shifted by the
 * sub-cell pan offset, so panning scrolls smoothly), reads the cell's glyph and class, samples
 * the glyph atlas, and tints it with the class color over the cell's background (the faint fill
 * of the class the select pass names, SPEC.md §4 "Two colors per cell"). Hovered cells are
 * brighter; highlighted and selected ones take the accent color, the selection with a slow
 * shimmer (SPEC.md §4 "Hover and selection").
 *
 * The life layer (SPEC.md §4 "Life layer") draws on top of the map: an agent shows where the
 * map class under it allows (life/config.ts `cellBits`). The time of day tints everything:
 * night dims the map toward blue, lights some building cells as windows,
 * and turns on vehicles' head- and taillights; dusk warms it. From dusk, streetlights along major
 * and secondary roads cast pools of light (life/lights.ts); some are out and some flicker. Zoomed
 * out, those roads read as a lit corridor instead.
 * Vehicles take their colors from their paint and the part each cell shows. The life texture
 * stores glyph, class, kind bits, and paint/part bytes; the overlay stores 16-bit label codes
 * (0 absent, 1 blank). The light texture stores pool strength, lamp state and seed, head, and
 * ownership. Uniform names below describe these inputs; documentation stays outside the
 * GLSL string so it does not add to the shipped shader payload.
 */
import { WINDOW_GROUPS } from '@atlas/shared';
import { classId, Flags, MAX_CLASSES, ROOF_PAINT_COUNT } from '../classes';
import { BIRD_ACCENT_BIT, BIRD_SILHOUETTE_BIT, BIRD_SPECIES_ORDER } from '../life/birds';
import {
  BIRD_SHADOW,
  CellBit,
  EVENT_PERSON_BITS,
  GROUND_SHADOW,
  INK_KEEP_SHIFT,
  LIFE_GROUND_SHADOW,
  LIFE_SHADOW,
  LIFE_WAKE,
  WINDOW_GROUP_OF,
} from '../life/config';
import { FOCUS_DIM, LIFE_FOCUS_BIT } from '../focus';
import { HELD_CLOCK_BASE, ORDINARY_CLOCK } from '../life/effect-clocks';
import { CANDLE_BIT, FIGURE_HAIR_SPLIT, HAIR_COLORS, PersonPart } from '../life/people';
import { LampState } from '../life/lights';
import { PALAY_COVER_PAINT, PALAY_PAINT } from '../life/config';
import { FixturePart, SIGNAL_LIGHT } from '../life/fixtures';
import { PAINT_COUNT, VehiclePart, WHEEL_PART } from '../life/vehicles';
import { LIFE_AGENT_MASK, TURN_SIGNAL_BIT, TURN_SIGNAL_COLOR } from '../life/turn-signals';
import { BEACON_BIT, BEACON_COLORS } from '../life/emergency';
import { BRAKE_COLOR, BRAKE_LAMP, BRAKE_GLOW } from '../life/lamps';
import { PartsFlag, SHADE_NIBBLE } from '../life/parts-layer';
import { PUFF_COLOR, PUFF_AGE_MASK, PUFF_KIND_BIT } from '../life/puff-style';
import {
  BODY_LIGHT,
  CROWN_LIGHT,
  CROP_STAGE,
  EDGE_INK,
  EDGE_STATE,
  STANDING_STATE,
  SUB,
  Tone,
  TONE,
  TONE_SHIFT,
  GLINT,
  WATER_DEPTH,
  WIND_LIGHT,
  WIND_SHIFT,
} from '../glyphs/select';
import { CellState } from '../picking';
import { GROUND_TEXTURE, ROOF_TEXTURE, RoofCode } from '../glyphs/roofs';
import { LABEL_BOX } from '../labels';
import { RAIN } from '../life/wind';
import { MIST, SKY, skyNoiseGlsl } from '../life/sky';
import { cellHashGlsl } from './hash';
import { waterEffectGlsl } from '../life/water';
import { buntingMotionGlsl } from '../life/bunting-motion';
import { cursorWindGlsl } from '../life/cursor-wind';
import { festivePulseGlsl } from '../life/seasonal-installations';
import { carnivalMotionGlsl } from '../life/carnival-motion';
import { candleFlareGlsl } from '../life/candle-flare';
import { hauntLampGlsl } from '../life/folklore-lighting';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** Flat light levels on the fine cell steps; the glyph pass stipples between them. */
export const DITHER_LEVELS = 4;

/**
 * The cloud field's inputs (life/sky.ts), and its shade at a point `at` cells into the grid:
 * ambient, 1 clear – 1 - SKY.shadow overcast, scaled by daylight. Shared by the select pass (grass
 * ink, at cell centres) and the glyph pass (per pixel). Needs `skyNoiseGlsl` and `u_daylight`.
 */
export const cloudUniformsGlsl = /* glsl */ `
uniform float u_cloudCover;
uniform uint u_cloudSeed;
uniform bool u_cloudDetail;
uniform vec2 u_meterOrigin;
uniform vec2 u_meterStep;
uniform vec2 u_cloudOffset;
`;
export const cloudGlsl = /* glsl */ `
float cloudAt(vec2 at) {
  if (u_daylight <= 0.0) return 1.0;
  if (u_cloudCover >= 1.0) return 1.0 - ${SKY.shadow} * u_daylight;
  if (!u_cloudDetail) return 1.0 - 0.5 * ${SKY.shadow} * u_cloudCover * u_daylight;
  if (u_cloudCover < ${SKY.detailMin}) return 1.0;
  vec2 world_m = u_meterOrigin + at * u_meterStep - u_cloudOffset;
  return 1.0 - ${SKY.shadow} * u_daylight * cloudShadow(world_m, u_cloudCover, u_cloudSeed);
}
`;

/**
 * The part of `lampGlsl` a streetlight needs, for the passes that care for no other lamp
 * (shaders/roads.ts): `lamps`, `switchedOn` and a faulty lamp's stutter. Needs `cellHashGlsl`,
 * u_daylight and u_time.
 */
export const lampSwitchGlsl = /* glsl */ `float lamps() {
  return smoothstep(0.25, 0.8, 1.0 - u_daylight);
}

// A faulty lamp: humming, then off and on.
float lampStutter(int seed) {
  float slow = u_time * 0.8 + float(seed) * 0.37;
  uint spell = cellHash(ivec2(int(floor(slow)), seed + 101));
  // Humming: a faint waver.
  if ((spell & 3u) != 0u) return 0.9 + 0.1 * sin(u_time * 23.0 + float(seed));
  // Stuttering: off and on in quick, uneven snaps.
  uint tick = cellHash(ivec2(int(floor(u_time * 13.0)), seed + 202));
  return (tick & 255u) < 120u ? 0.06 : 1.0;
}

float switchedOn(int g) {
  int state = g & 7;
  // Headlight beams and candles shine with the vehicles' own lamps; floodlights come on early.
  // Shops and carts, open while their lights are needed, light up with the dusk.
  if (
    state == ${LampState.beam} ||
    state == ${LampState.candle} ||
    state == ${LampState.shop} ||
    state == ${LampState.bulb}
  ) {
    return lamps();
  }
  if (state == ${LampState.flood}) return smoothstep(0.2, 0.3, 1.0 - u_daylight);
  float at = 0.3 + 0.3 * float(g >> 3) / 31.0;
  return smoothstep(at, at + 0.04, 1.0 - u_daylight);
}
`;

/**
 * Lamps over the grid (life/lights.ts), shared by the select pass (grass ink under a pool) and
 * the glyph pass (colour): `lamps` fades streetlights in through dusk, `effectTime` reads a
 * candle's own clock, `lampOn` is a lamp's flicker, haunting or candle flare, and `switchedOn`
 * whether its kind is on yet. Needs `cellHashGlsl` and the uniforms they read (u_daylight,
 * u_time, u_lifeTime, u_shimmer, u_effectClocks, u_hasEffectClocks and the haunts).
 */
export const lampGlsl = /* glsl */ `
${lampSwitchGlsl}
float effectTime(ivec2 cell, int channel) {
  if (!u_hasEffectClocks) return u_lifeTime;
  float token = texelFetch(u_effectClocks, cell, 0)[channel];
  if (token == ${float(ORDINARY_CLOCK)}) return u_lifeTime;
  return token <= ${float(HELD_CLOCK_BASE)} ? ${float(HELD_CLOCK_BASE)} - token : u_lifeTime - token;
}

${hauntLampGlsl}
${candleFlareGlsl}
float lampOn(int g, float time, vec2 sampleCell) {
  int state = g & 7;
  if (state == ${LampState.dead}) return 0.0;
  if(u_shimmer && u_hauntCount>0 && (state==${LampState.working} || state==${LampState.flicker} || state==${LampState.candle})) {
    vec2 world=u_hauntOrigin+sampleCell*u_hauntCell;
    for(int i=0;i<8;i++) {
      if(i>=u_hauntCount)break;
      if(distance(world,u_haunts[i].xy)<u_haunts[i].z) {
        return hauntLamp(time, g);
      }
    }
  }
  if (state == ${LampState.candle}) {
    float beat = 5.0 + float(g >> 3) * 0.23;
    float flicker = u_shimmer ? 0.8 + 0.2 * sin(time * beat + float(g >> 3)) : 1.0;
    float flare = candleFlareAt(g,sampleCell);
    return flare>0.0 ? flicker*(1.0+flare) : flicker;
  }
  if (state != ${LampState.flicker} || !u_shimmer) return 1.0; // working, a beam, a flood, or still
  return lampStutter(g >> 3);
}`;

/**
 * Lighting helpers: darkness starts after twilight, daylit warms dusk and cools moonlit nights,
 * toned brightens foliage only by day, and fillOf tints each class's background. Lamps fade in
 * through dusk; dead lamps stay off and each flickering lamp has a seeded stutter, while candle
 * light wavers gently. Reduced motion holds these steady. switchedOn staggers streetlights by
 * their seed and brings floodlights on early. lampLevels also traces rippled, fading streaks below
 * bank lamps, excluding vehicle beams. Wet roads strengthen their pools; roofs and water take
 * a fainter wash than open ground.
 */
/**
 * How dark it is, and a colour under the hour's light: shared by the glyph pass and the ink layer
 * (shaders/ink.ts), so both dim and warm together. By day the sun lifts every colour by u_noonLift, so
 * noon is not merely the absence of night. Needs u_daylight, u_moon, u_noonLift and `cloudShade`.
 */
export const ambientGlsl = /* glsl */ `
float darkness() {
  return smoothstep(0.3, 1.0, 1.0 - u_daylight);
}

vec3 daylit(vec3 color) {
  float dusk = 1.0 - abs(u_daylight - 0.5) * 2.0;
  color = mix(color, color * vec3(1.2, 0.88, 0.68), dusk * 0.45);
  color = min(color * (1.0 + u_noonLift * smoothstep(0.35, 0.9, u_daylight)), vec3(1.0));
  vec3 tint = mix(vec3(0.4, 0.48, 0.78), vec3(0.6, 0.64, 0.76), u_moon);
  return mix(color, color * tint, darkness() * (0.85 - 0.2 * u_moon)) * cloudShade;
}
`;

/** Compile inactive features away instead of branching through them at every pixel. */
export function glyphFragmentFor({
  focus = true,
  effectClocks = true,
  seasonal = true,
  field = true,
} = {}) {
  // Software renderers run both sides of a branch, so what isn't on screen stays out of the source.
  const misted = (color: string) => (field ? `mistOver(${color}, cell, grid, cls)` : color);
  return /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

uniform sampler2D u_glyphs;
uniform sampler2D u_shade;
uniform uvec2 u_standing;
uniform sampler2D u_atlas;
uniform vec2 u_cell;
uniform vec2 u_shift;
uniform float u_height;
uniform int u_columns;
uniform vec3 u_colors[${MAX_CLASSES}];
uniform int u_cropStage;
uniform int u_farmlandClass;
uniform vec3 u_cropTint;
uniform vec3 u_cropWaterTint;
uniform vec3 u_fillColors[${MAX_CLASSES}];
uniform float u_fills[${MAX_CLASSES}];
uniform vec3 u_background;
uniform float u_time;
uniform vec3 u_ripples[4];
uniform int u_rippleCount;
uniform float u_lifeTime;
uniform vec3 u_haunts[8];
uniform int u_hauntCount;
uniform vec2 u_hauntOrigin;
uniform vec2 u_hauntCell;
uniform ivec2 u_pulse;
uniform sampler2D u_overlay;
uniform sampler2D u_labelAtlas;
uniform vec2 u_labelCell;
uniform vec2 u_labelShift;
uniform int u_labelColumns;
uniform vec3 u_labelColor;
uniform vec3 u_accent;
uniform bool u_shimmer;
uniform float u_buntingWind;
uniform vec2 u_buntingWindDir;
${cursorWindGlsl}
${focus ? 'uniform bool u_focus;\nuniform bool u_focusLife;' : 'const bool u_focus = false;\nconst bool u_focusLife = false;'}
uniform uvec2 u_focusClasses;
uniform sampler2D u_life;
uniform highp usampler2D u_crowdMask;
uniform bool u_hasCrowdMask;
uniform sampler2D u_lifeParts;
uniform bool u_hasLifeParts;
uniform ivec3 u_sextantSplit;
uniform sampler2D u_effectClocks;
${effectClocks ? 'uniform bool u_hasEffectClocks;' : 'const bool u_hasEffectClocks = false;'}
uniform sampler2D u_subClass; // visible surfaces at the canopy's 2 x 3 edge samples
uniform sampler2D u_subAttr;
uniform sampler2D u_subId;
uniform vec3 u_roofs[${ROOF_PAINT_COUNT}];
uniform int u_cellBits[${MAX_CLASSES}];
uniform float u_windowShare[${WINDOW_GROUPS.length}]; // life/config.ts windowShareUniform
uniform ivec2 u_origin;
uniform sampler2D u_attr;
uniform int u_crownClass;
uniform vec3 u_crownSun;
uniform float u_daylight;
uniform vec3 u_noonLift;
uniform int u_vehicle;
uniform ivec3 u_vehicleOccluders; // trunks, crowns, and woods cover all non-bird Life
uniform int u_boat;
uniform int u_train;
uniform int u_person;
uniform int u_bird;
uniform vec3 u_birdPaints[${BIRD_SPECIES_ORDER.length * 2}];
uniform vec3 u_paints[${PAINT_COUNT}];
uniform vec3 u_awningPaints[8];
uniform float u_rain;
uniform float u_rainSlant;
uniform int u_rainGlyph;
uniform vec3 u_rainColor;
${
  field
    ? `uniform float u_mist;
uniform vec2 u_mistOffset;
uniform bool u_mistDetail;
uniform vec3 u_mistCool;
uniform vec3 u_mistWarm;`
    : ''
}
uniform bool u_waterDetail;
uniform bool u_waterDepth;
uniform vec3 u_waterBank;
uniform vec3 u_waterDeep;
uniform vec3 u_waterGlint;
uniform vec3 u_waterFoam;
uniform float u_sunGlint;
uniform bool u_fish;
uniform ivec2 u_fishWater;
uniform int u_waterGlyphs[4];
uniform sampler2D u_light;
uniform float u_lampShow;
uniform sampler2D u_fixtures;
uniform vec3 u_fixturePaints[11];
uniform bool u_signalGlow;
uniform sampler2D u_signalLight;
uniform float u_dpr;
// Device px per dither dot on the fine cell steps (density.ts), else 0: there every pixel is
// either ink or background, and partial coverage becomes an ordered pattern of dots.
uniform float u_dither;
// The ink layer (shaders/ink.ts) draws over these cells: each class keeps this share of its own
// glyphs under it, and light falls smoothly, since the characters above give the texture.
uniform float u_inked;
// This pixel's threshold (mapMain): 4x4 ordered dither, a hex digit per dot.
float ditherAt = 0.0;
float ditherThreshold(vec2 at) {
  uvec2 p = uvec2(ivec2(floor(at / max(u_dither, 1.0))) & 3);
  uint row = p.y == 0u ? 0xa280u : p.y == 1u ? 0x6e4cu : p.y == 2u ? 0x91b3u : 0x5d7fu;
  return (float((row >> (p.x * 4u)) & 15u) + 0.5) / 16.0;
}
// Light on the fine steps: a few flat levels, stippled between, so a shadow's edge and a lamp's
// falloff are textures of dots, not smooth gradients.
float stippled(float light) {
  if (u_dither <= 0.0 || u_inked > 0.0) return light;
  return min(1.0, floor(light * ${float(DITHER_LEVELS)} + ditherAt) / ${float(DITHER_LEVELS)});
}
uniform float u_moon;
${cloudUniformsGlsl}

out vec4 o_color;

${cellHashGlsl}
${waterEffectGlsl}
${skyNoiseGlsl}

// A glyph's ink at a pixel of its cell. Unsigned, so one division gives both its column and row.
ivec2 atlasSlot(int glyph) {
  uint at = uint(glyph), columns = uint(u_columns);
  return ivec2(at % columns, at / columns) * ivec2(u_cell);
}
float atlasInk(int glyph, ivec2 inCell) {
  return texelFetch(u_atlas, atlasSlot(glyph) + inCell, 0).r;
}

// Ambient material only: light emission is composed afterwards, as before.
float cloudShade = 1.0;
${cloudGlsl}
float cloudFactor(vec2 grid) {
  return cloudAt(grid / u_cell);
}

${ambientGlsl}

// Whether a farmland cell of this tone is standing water at this crop stage.
bool paddyWater(int tone) {
  return u_cropStage == ${CROP_STAGE.flooded}
    || (u_cropStage == ${CROP_STAGE.transplanted} && tone == ${Tone.light});
}

vec3 cropPigment(int cls, int tone) {
  vec3 color = u_colors[cls];
  if (cls != u_farmlandClass || u_cropStage < 0) return color;
  bool water = paddyWater(tone);
  return color * (water ? u_cropWaterTint : u_cropTint);
}

vec3 toned(vec3 color, int tone, float night) {
  if (tone == ${Tone.shade}) return color * ${float(TONE.shade)};
  if (tone == ${Tone.light}) return mix(color, vec3(cloudShade), ${float(TONE.light)} * (1.0 - night));
  if (tone == ${Tone.dry}) return min(color * vec3(${TONE.dry.map(float).join(', ')}), 1.0);
  return color;
}

// Water moved toward its bank or its deep by depth, none at 0.5 (glyphs/select.ts waterTone).
vec3 waterToned(vec3 color, vec3 bank, vec3 deep, float depth, float amount) {
  color = mix(color, bank, clamp(1.0 - 2.0 * depth, 0.0, 1.0) * ${float(WATER_DEPTH.bank)} * amount);
  return mix(color, deep, clamp(2.0 * depth - 1.0, 0.0, 1.0) * ${float(WATER_DEPTH.deep)} * amount);
}

// The share of this class's cells lit as windows at full night (life/config.ts WINDOW_GROUP_OF).
float windowShare(int cls) {
${Object.entries(WINDOW_GROUP_OF)
  .map(
    ([lit, group]) =>
      `  if (cls == ${classId(lit)}) return u_windowShare[${WINDOW_GROUPS.indexOf(group)}];`,
  )
  .join(' ')}
  return 0.0;
}

vec3 fillOf(int cls, vec3 color) {
  vec3 pigment = color * u_fillColors[cls] / max(u_colors[cls], vec3(1.0 / 255.0));
  return mix(u_background * cloudShade, pigment, u_fills[cls]);
}

const vec3 LAMP = vec3(1.0, 0.78, 0.45);

const vec3 LAMP_WHITE = vec3(1.0, 0.9, 0.7);
// A shop's warm interior light, spilling out of its door.
const vec3 SHOP_LIGHT = vec3(1.0, 0.74, 0.42);

${lampGlsl}

float poolGlow() {
  return 0.6 * (1.0 + 0.6 * u_rain);
}

// The streetlight pool over the cell being drawn, for rain falling through it (rainOver).
float rainLight = 0.0;

// Whether a lamp near enough above a water cell leaves a streak on it. Most water has none: look
// at every third cell up the streak before tracing it (the smallest pool, with its claimed rim,
// is four cells across).
bool reflects(ivec2 cell) {
  ivec2 last = textureSize(u_light, 0) - 1;
  float claimed = 0.0;
  for (int k = 0; k <= 9; k += 3) {
    claimed += texelFetch(u_light, clamp(cell - ivec2(0, k), ivec2(0), last), 0).a;
  }
  return claimed >= 0.5;
}

// How bright each lamp this pixel needs is: x the one drawn in its cell (own) at ownClock, y the
// one whose pool covers the cell (poolLamp), and z the strongest reflection on water, traced up
// the streak from at. Lamps are bytes, -1 for none. One loop, so that lampOn is compiled once.
vec3 lampLevels(int own, float ownClock, int poolLamp, bool streak, vec2 at, ivec2 cell) {
  ivec2 size = textureSize(u_light, 0);
  float row = float(u_origin.y + cell.y);
  if (u_shimmer) at.x += sin(u_time * 1.7 + row * 0.9) * 0.35;
  vec3 levels = vec3(0.0);
  for (int k = -2; k <= 10; k++) {
    int g = k == -2 ? own : poolLamp;
    vec2 p = vec2(cell) + 0.5;
    ivec2 c = cell;
    if (k >= 0) {
      p = at - vec2(0.0, float(k));
      if (!streak || p.y < 0.0) break;
      c = clamp(ivec2(floor(p)), ivec2(0), size - 1);
      vec4 t = texelFetch(u_light, c, 0);
      g = int(t.g * 255.0 + 0.5);
      // Beams don't reach across the water; lamps, floods, and candles do.
      if (t.a < 0.5 || (g & 7) == ${LampState.beam}) g = -1;
    }
    if (g < 0) continue;
    float clock = k == -2 ? ownClock : (g & 7) == ${LampState.candle} ? effectTime(c, 1) : u_lifeTime;
    float lit = lampOn(g, clock, p) * switchedOn(g);
    if (k == -2) levels.x = lit;
    else if (k == -1) levels.y = lit;
    else levels.z = max(levels.z, textureLod(u_light, p / vec2(size), 0.0).r * lit * (1.0 - float(k) / 12.0));
  }
  float ripple = u_shimmer ? 0.55 + 0.45 * sin(row * 2.1 + u_time * 2.3) : 0.8;
  levels.z *= ripple * u_lampShow;
  return levels;
}

// The color of the light over the cell being drawn: warm sodium, whiter for a floodlight.
vec3 poolColor = LAMP;

// A color warmed by a streetlight's pool (0–1).
vec3 lampLit(vec3 color, float pool) {
  return mix(color, max(color, poolColor), pool * 0.75);
}

float groundAt(ivec2 c) {
  c = clamp(c, ivec2(0), textureSize(u_glyphs, 0) - 1);
  int k = int(texelFetch(u_glyphs, c, 0).g * 255.0 + 0.5) & 63;
  return (u_cellBits[k] & ${CellBit.person}) != 0 ? 1.0 : 0.3;
}

// How much of the ground around a pixel (at, in cells) takes the light: the four nearest
// cells blended by where the pixel sits among them, so light fades across the edge of an area
// instead of stopping at a cell's edge.
float groundMask(vec2 at) {
  vec2 p = at - 0.5;
  ivec2 c = ivec2(floor(p));
  vec2 f = p - floor(p);
  float top = mix(groundAt(c), groundAt(c + ivec2(1, 0)), f.x);
  float bottom = mix(groundAt(c + ivec2(0, 1)), groundAt(c + ivec2(1, 1)), f.x);
  return mix(top, bottom, f.y);
}

// A vehicle or boat cell's color: its paint, shaded by the part it shows (life/vehicles.ts). At
// night, head- and taillights shine, and a one-glyph vehicle glows whole, unless it is parked.
vec3 beaconColor(int code) {
  return code == 0 ? vec3(${BEACON_COLORS[0].map(float).join(', ')})
    : code == 1 ? vec3(${BEACON_COLORS[1].map(float).join(', ')})
    : vec3(${BEACON_COLORS[2].map(float).join(', ')});
}

// How much direct sun reaches the ground: none at night, nor under cloud, nor in rain.
float directSun() {
  return u_daylight * clamp((cloudShade - 1.0) / ${float(SKY.shadow)} + 1.0, 0.0, 1.0) * (1.0 - u_rain);
}

// What a cell's color is made of: a paint under the hour's light, and the share of it that shines
// on its own instead. Each kind of agent picks these; mapMain lights the paint, once for them all.
vec3 pigment = vec3(0.0);
vec3 shine = vec3(0.0);
float shineShare = 0.0;
// A one-glyph vehicle's lamps, over the rest.
float miniGlow = 0.0;

void vehiclePigment(int byte, bool brake, float light) {
  int index = byte & 15;
  int part = (byte >> 4) & 7;
  // How much its lamps shine: at night, unless it is parked.
  float lit = (byte & 128) != 0 ? 0.0 : lamps();
  bool accent = part == ${VehiclePart.accent};
  vec3 paint = u_paints[accent ? (index + 7) % ${PAINT_COUNT} : min(index, ${PAINT_COUNT - 1})];
  if (part == ${VehiclePart.roof}) paint *= 0.8 * light;
  else if (part == ${VehiclePart.glass}) paint = mix(paint, vec3(0.14, 0.2, 0.28), 0.75);
  else if (part == ${VehiclePart.trim}) paint = mix(paint, vec3(0.12), 0.7);
  else if (accent || part == ${VehiclePart.body}) paint *= light;
  // Streetlights and their own lamps keep moving vehicles from sinking into the night.
  pigment = paint;
  shine = paint * 0.7;
  shineShare = lit * 0.5;
  if (part == ${VehiclePart.headlight}) {
    pigment = mix(paint, vec3(1.0, 0.97, 0.86), 0.6);
    shine = vec3(1.0, 0.93, 0.7);
    shineShare = lit;
  } else if (part == ${VehiclePart.taillight}) {
    bool braking = brake && (byte & 128) == 0;
    pigment = braking ? vec3(${BRAKE_COLOR.day.map(float).join(', ')}) : vec3(0.78, 0.14, 0.1);
    shine = braking ? vec3(${BRAKE_COLOR.night.map(float).join(', ')}) * ${float(BRAKE_COLOR.glow)} : vec3(1.0, 0.22, 0.14);
    shineShare = lit;
  } else if (part == ${VehiclePart.mini}) miniGlow = lit * 0.7;
}

// A person's hair: their paint picks it from a small palette of real colors, so it stays theirs.
vec3 hairColor(int index) {
  int k = index % ${HAIR_COLORS.length};
  ${HAIR_COLORS.slice(0, -1)
    .map((c, i) => `if (k == ${i}) return vec3(${c.map(float).join(', ')});`)
    .join('\n  ')}
  return vec3(${HAIR_COLORS.at(-1)!.map(float).join(', ')});
}

// A person's color (life/people.ts): full ink is their paint (a shirt, an umbrella's canopy); the
// tone ink is their skin (the theme's person color) or a canopy's ribs. No paint, the person color.
void personPigment(int byte, float coverage) {
  int index = byte & 15;
  vec3 skin = u_colors[u_person];
  vec3 paint = index < ${PAINT_COUNT} ? u_paints[min(index, ${PAINT_COUNT - 1})] : skin;
  int part = (byte >> 4) & 7;
  bool tone = coverage < 0.7;
  // A stamped figure's cells say which ink they show (life/draw.ts stampFigure).
  bool canopy = part == ${PersonPart.canopy};
  if (part == ${PersonPart.puff}) {
    pigment = (index & ${PUFF_KIND_BIT}) == 0 ? vec3(${PUFF_COLOR.diesel.map(float).join(', ')}) : vec3(${PUFF_COLOR.twoStroke.map(float).join(', ')});
    shine = pigment * 0.65;
    shineShare = lamps() * 0.7;
  } else if (part == ${PersonPart.skin}) pigment = skin;
  else if (part == ${PersonPart.rib} || (canopy && tone)) pigment = paint * 0.6;
  else if (canopy) pigment = paint;
  else if (part == ${PersonPart.hair} || coverage < ${float(FIGURE_HAIR_SPLIT)}) pigment = hairColor(index);
  else pigment = tone ? skin : paint;
}

// A bird's color (life/birds.ts): its species' body, or its accent where a stamped cell says so
// or a silhouette's tone ink is. A bird without a species (byte 255), the theme's bird color.
void birdPigment(int byte, float coverage) {
  int species = min(byte & 15, ${BIRD_SPECIES_ORDER.length - 1});
  bool accent = (byte & ${BIRD_ACCENT_BIT}) != 0 ||
    ((byte & ${BIRD_SILHOUETTE_BIT}) != 0 && coverage < 0.7);
  pigment = byte == 255 ? u_colors[u_bird] : u_birdPaints[species * 2 + (accent ? 1 : 0)];
}

int imodRain(int a, int n) {
  return ((a % n) + n) % n;
}

// Rain over the map (life/wind.ts rainDrop): the map dims, and drops fall down the screen,
// drifting with the wind. Drops falling through a streetlight's pool glint warm.
vec3 rainOver(vec3 color, ivec2 cell, ivec2 inCell) {
  if (u_rain <= 0.0) return color;
  color = mix(color, color * 0.75 + vec3(0.01, 0.02, 0.04), u_rain * ${float(RAIN.dim)} / 0.25);
  ivec2 w = u_origin + cell;
  int row = imodRain(w.y, ${RAIN.wrap});
  int column = w.x - int(floor(float(row) * u_rainSlant * 0.5 + 0.5));
  uint h = cellHash(ivec2(column, 7919));
  if (float((h >> 8u) & 255u) >= ${float(RAIN.density)} * u_rain * 256.0) return color;
  float along = float(row) - u_time * ${float(RAIN.speed)} + float(h & 1023u);
  if (mod(along, ${float(RAIN.spacing)}) >= ${float(RAIN.length)}) return color;
  float ink = atlasInk(u_rainGlyph, inCell);
  vec3 drop = mix(u_rainColor, vec3(1.0, 0.9, 0.7), min(1.0, rainLight * 1.5));
  return mix(color, drop, min(1.0, ink * ${float(RAIN.ink)} * u_rain * (1.0 + rainLight)));
}

${
  field
    ? `bool mistLies(int cls) {
  return cls == u_farmlandClass || cls == ${classId('water_river')} || cls == ${classId('water_area')} || cls == ${classId('water_stream')};
}

// Dawn mist (life/sky.ts): over paddies and water, softened onto the ground around them. Never
// on a roof or a crown.
vec3 mistOver(vec3 color, ivec2 cell, vec2 grid, int cls) {
  if (u_mist <= 0.0) return color;
  if (u_focus || cls == u_crownClass || (u_cellBits[cls] & ${CellBit.window}) != 0) return color;
  float weight = mistLies(cls) ? 1.0 : 0.0;
  if (weight == 0.0) {
    ivec2 last = textureSize(u_glyphs, 0) - 1;
    for (int i = 0; i < 4; i++) {
      ivec2 by = i < 2 ? ivec2(i == 0 ? ${MIST.edgeCells} : -${MIST.edgeCells}, 0) : ivec2(0, i == 2 ? ${MIST.edgeCells} : -${MIST.edgeCells});
      int near = int(texelFetch(u_glyphs, clamp(cell + by, ivec2(0), last), 0).g * 255.0 + 0.5) & 63;
      if (mistLies(near)) {
        weight = ${float(MIST.edgeWeight)};
        break;
      }
    }
    if (weight == 0.0) return color;
  }
  float patches = 0.5;
  if (u_mistDetail) {
    vec2 world_m = u_meterOrigin + grid / u_cell * u_meterStep - u_mistOffset;
    patches = skyNoise(world_m, ${MIST.coarseCells}, u_cloudSeed ^ ${MIST.coarsePurpose}u) * ${float(MIST.coarseWeight)} +
      skyNoise(world_m, ${MIST.fineCells}, u_cloudSeed ^ ${MIST.finePurpose}u) * ${float(MIST.fineWeight)};
  }
  float amount = u_mist * weight * smoothstep(0.25, 0.75, patches);
  return mix(color, mix(u_mistCool, u_mistWarm, u_daylight), ${float(MIST.alpha)} * amount);
}`
    : ''
}

bool fixtureSurface(int cls, float height) {
  if (cls == u_vehicleOccluders.x || cls == u_vehicleOccluders.y || cls == u_vehicleOccluders.z) return false;
  return (u_cellBits[cls] & ${CellBit.person}) != 0 ||
    ((u_cellBits[cls] & ${CellBit.grounds}) != 0 && height == 0.0);
}

// A short colored approach ray and nighttime halo. The cached lookup names one source;
// CSS-pixel distances keep the light compact at every zoom and device pixel ratio.
vec3 signalGlow(vec2 grid, ivec2 cell, float night, bool allowed) {
  if (!u_signalGlow || !allowed) return vec3(0.0);
  vec4 lookup = texelFetch(u_signalLight, cell, 0);
  if (lookup.a == 0.0) return vec3(0.0);
  ivec2 source = cell + ivec2(floor(lookup.rg * 255.0 + 0.5)) - 128;
  ivec2 size = textureSize(u_fixtures, 0);
  if (any(lessThan(source, ivec2(0))) || any(greaterThanEqual(source, size))) return vec3(0.0);
  vec4 fixture = texelFetch(u_fixtures, source, 0);
  if (fixture.a == 0.0) return vec3(0.0);
  int part = int(fixture.g * 255.0 + 0.5) & 63;
  int phase = int(fixture.b * 255.0 + 0.5);
  bool emitting = part == ${FixturePart.signal} ||
    (part >= ${FixturePart.red} && part <= ${FixturePart.green} && part - ${FixturePart.red} == phase);
  if (!emitting) return vec3(0.0);
  int cls = int(texelFetch(u_glyphs, source, 0).g * 255.0 + 0.5) & 63;
  if (!fixtureSurface(cls, texelFetch(u_attr, source, 0).r)) return vec3(0.0);
  float angle = floor(lookup.b * 255.0 + 0.5) * 6.28318530718 / 256.0;
  vec2 direction = vec2(cos(angle), sin(angle));
  vec2 delta = (grid - (vec2(source) + 0.5) * u_cell) / u_dpr;
  float forward = dot(delta, direction);
  float across = abs(dot(delta, vec2(-direction.y, direction.x)));
  float reach = mix(${float(SIGNAL_LIGHT.dayLength)}, ${float(SIGNAL_LIGHT.nightLength)}, night);
  float width = ${float(SIGNAL_LIGHT.halfWidth)} + max(0.0, forward) * ${float(SIGNAL_LIGHT.spread)};
  float beam = 0.0;
  if (forward >= 0.0 && forward < reach) {
    beam = (1.0 - smoothstep(0.0, reach, forward)) * (1.0 - smoothstep(0.0, width, across)) *
      mix(${float(SIGNAL_LIGHT.dayStrength)}, ${float(SIGNAL_LIGHT.nightStrength)}, night);
  }
  float falloff = 1.0 - smoothstep(0.0, ${float(SIGNAL_LIGHT.haloRadius)}, length(delta));
  float halo = falloff * falloff * ${float(SIGNAL_LIGHT.haloStrength)} * night;
  return u_fixturePaints[3 + min(phase, 2)] * (beam + halo) * fixture.a;
}

${seasonal ? buntingMotionGlsl : ''}
${seasonal ? festivePulseGlsl : ''}
${seasonal ? carnivalMotionGlsl : ''}

// Ground shadows fall on open ground and water, never over a roof or foliage. Same sampled
// surface as an agent standing here (lifeAllowedAt).
bool shadowFalls(int cls, int surface, float height) {
  if (cls == u_vehicleOccluders.x || surface == u_vehicleOccluders.y || surface == u_vehicleOccluders.z) return false;
  int bits = u_cellBits[surface];
  return (bits & ${CellBit.person | CellBit.vehicle | CellBit.boat | CellBit.train}) != 0 ||
    ((bits & ${CellBit.grounds}) != 0 && height == 0.0);
}

// A class's color where this pixel is: a plain building's own roof paint (raster/geometry.ts
// paintedId), and earth, only tinged with the class, on grounds without a building. The sample
// under the pixel: its class, its height and its paint.
vec3 pigmentAt(int cls, int tone, int sampled, float height, int paint) {
  vec3 color = cropPigment(cls, tone);
  // A wall's glyph spreads past its footprint; there, it keeps the wall's color.
  if ((u_cellBits[cls] & ${CellBit.grounds}) == 0 || sampled != cls) return color;
  if (height == 0.0) return mix(u_colors[0], color, 0.28);
  return paint > 0 ? u_roofs[min(paint, ${ROOF_PAINT_COUNT}) - 1] : color;
}

float groundShadow() {
  return 1.0 - ${float(GROUND_SHADOW.dark)} * directSun();
}

// A paint on street hardware: under the hour's light, in the pool over it if it takes one, and
// never darker than its own glow.
vec3 fixtureLit(vec3 paint, bool pooled, vec3 least) {
  vec3 color = daylit(paint);
  if (pooled) color = lampLit(color, rainLight);
  return max(color, least);
}

// Fixtures compose over agents and map ink, leaving the underlying glyph visible around them.
// Each part only picks its paints: the last lines light and draw them, once. open is whether a
// shadow falls here, height the cell's, and lamp how bright the part's own lamp is (lampLevels).
vec3 fixtureOver(vec3 under, vec4 fixture, ivec2 inCell, ivec2 cell, int cls, float height, bool allowed, bool open, float lamp) {
  if (fixture.a == 0.0) return under;
  int packed = int(fixture.g * 255.0 + 0.5);
  int part = packed & 63;
  int glyph = int(fixture.r * 255.0 + 0.5) + 256 * (packed >> 6);
  int info = int(fixture.b * 255.0 + 0.5);
  ${
    seasonal
      ? /* glsl */ `if (part == ${FixturePart.buildingLight} || part == ${FixturePart.buildingWire}) {
    // Only explicitly mounted strings may draw above a standing building.
    allowed = (u_cellBits[cls] & ${CellBit.window}) != 0 && height != 0.0;
  } else if (!allowed) {
    // Crown-mounted bulbs sit on the foliage; ordinary hardware stays beneath it.
    bool foliage = cls == u_vehicleOccluders.x || cls == u_vehicleOccluders.y || cls == u_vehicleOccluders.z;
    bool burialCandle = part == ${FixturePart.candle} && cls == ${classId('building_part')};
    allowed = burialCandle || (foliage && (part == ${FixturePart.festiveLight} || part == ${FixturePart.carnivalLight}));
  }
  bool rideMotion = part >= ${FixturePart.carouselMotion} && part <= ${FixturePart.bumperMotion};
  float buntingFold = 1.0;
  float ink = part == ${FixturePart.bunting} ? buntingInk(atlasSlot(glyph), inCell, cell, info >> 3, buntingFold) :
    rideMotion ? 1.0 : atlasInk(glyph, inCell);`
      : 'float ink = atlasInk(glyph, inCell);'
  }
  float share = allowed ? fixture.a : 0.0;
  if (part == ${FixturePart.shadow}) {
    // Hardware's shadow (life/fixtures.ts): it darkens what's there, and draws no ink.
    if (ink > 0.0 && open) under *= groundShadow();
    share = 0.0;
  }
  // The part's paint, whether a streetlight's pool falls on it, and how much of it shines.
  vec3 paint = u_fixturePaints[0];
  bool pooled = true;
  vec3 least = vec3(0.0);
  vec3 glow = vec3(0.0);
  float glowShare = 0.0;
  // A wash over the ground behind the ink, of a paint of its own.
  vec3 wash = vec3(0.0);
  bool washPooled = false;
  vec3 washLeast = vec3(0.0);
  float washLight = 1.0;
  float washShare = 0.0;
  if (part >= ${FixturePart.flagBlue} && part <= ${FixturePart.flagGold}) {
    float fold = 0.68 + 0.32 * float(info) / 255.0;
    if (u_shimmer) fold *= 0.97 + 0.03 * sin(u_time * 1.6 + float(info) * 0.045);
    paint = (part == ${FixturePart.flagBlue} ? vec3(0.04, 0.22, 0.70) :
      part == ${FixturePart.flagRed} ? vec3(0.82, 0.08, 0.16) :
      part == ${FixturePart.flagGold} ? vec3(1.0, 0.78, 0.12) : vec3(0.96, 0.96, 0.93)) * fold;
    if (part == ${FixturePart.flagGold}) {
      wash = vec3(0.96, 0.96, 0.93) * fold;
      washShare = 1.0;
    }
  }
  if (part >= ${FixturePart.flagMast} && part <= ${FixturePart.flagFoot}) {
    paint = part == ${FixturePart.flagMast} ? vec3(0.92, 0.94, 0.96) :
      part == ${FixturePart.flagPlinth} ? vec3(0.70, 0.73, 0.75) : vec3(0.43, 0.39, 0.33);
    pooled = false;
  }
  if (part == ${FixturePart.casing}) {
    paint = u_fixturePaints[1];
    pooled = false;
  }
  if (part == ${FixturePart.lamp}) {
    glow = u_fixturePaints[2];
    glowShare = lamp;
  }
  bool walk = part == ${FixturePart.pedestrianStop} || part == ${FixturePart.pedestrianWalk};
  bool lens = part >= ${FixturePart.red} && part <= ${FixturePart.green};
  if (walk || lens || part == ${FixturePart.signal}) {
    bool stop = part == ${FixturePart.pedestrianStop};
    int color = walk ? (stop ? 0 : 2) : lens ? part - ${FixturePart.red} : min(info, 2);
    bool lensActive = walk ? (stop ? info == 0 : info == 1 || info == 2) : !lens || info == color;
    glow = u_fixturePaints[3 + color] * (lensActive ? 1.0 : 0.35);
    glowShare = 1.0;
    if (walk || lens) {
      wash = u_fixturePaints[1];
      washShare = 0.85;
    }
  }
  if (part >= ${FixturePart.utilityCap} && part <= ${FixturePart.transformer}) paint = u_fixturePaints[6];
  if (part == ${FixturePart.cable} || part == ${FixturePart.tangle}) {
    paint = u_fixturePaints[7];
    pooled = false;
    least = paint * 0.5;
  }
  ${
    seasonal
      ? /* glsl */ `if (part == ${FixturePart.lantern}) {
    paint = u_fixturePaints[9];
    glow = u_fixturePaints[2];
    glowShare = lamp;
  }
  if (part == ${FixturePart.candle}) {
    bool flame = float(inCell.y) / u_cell.y < 0.4;
    vec3 amber = vec3(1.0, 0.64, 0.16);
    paint = vec3(0.95, 0.88, 0.69);
    glow = amber * 0.7 * lamp;
    glowShare = darkness();
    if (flame) {
      glow = amber * mix(1.0, lamp, darkness()) * (1.0 + candleFlareAt(info, vec2(cell) + 0.5) * (1.0 - darkness()));
      glowShare = 1.0;
    }
  }
  if (part == ${FixturePart.bunting}) paint = u_fixturePaints[8 + min(info & 7, 2)] * buntingFold;
  if (part == ${FixturePart.festiveTree}) paint = vec3(0.08, 0.42, 0.22) * (0.65 + 0.35 * float(info) / 255.0);
  if (part == ${FixturePart.carnivalRoof}) {
    paint = carnivalPaint(info & 7);
    // Local ride illumination keeps saturated paint readable at night.
    least = paint * 0.84;
  }
  if (part == ${FixturePart.carnivalGround}) {
    paint = info == 1 ? vec3(0.64, 0.44, 0.24) : info == 2 ? vec3(0.07, 0.38, 0.43) :
      info == 3 ? vec3(0.26, 0.12, 0.42) : vec3(0.16, 0.23, 0.24);
    least = paint * 0.75;
  }
  if (part == ${FixturePart.carnivalFrame}) {
    paint = vec3(0.61, 0.76, 0.78);
    least = vec3(0.43, 0.54, 0.55);
  }
  bool rideFloor = false;
  if (rideMotion) {
    int local = (glyph << 8) | info;
    vec2 uv = vec2(float(local & 511), float((local >> 9) & 511)) / 255.5 - 1.0;
    vec4 surface = carnivalSurface(part, uv, u_shimmer ? carnivalTime(part, vec2(cell)+0.5, u_time) : 0.0);
    paint = surface.rgb;
    least = paint * 0.84;
    rideFloor = surface.a < 0.5;
    if (rideFloor) ink = (inCell.x + inCell.y) % 4 == 0 ? 1.0 : 0.0;
  }
  if (part == ${FixturePart.carnivalGround} || rideFloor) {
    // A faint continuous floor connects the ASCII texture and delineates the aisle.
    wash = paint;
    washLeast = least;
    washPooled = true;
    washLight = 0.34;
    washShare = 1.0;
  }
  if (part == ${FixturePart.accessSurface}) {
    int role = info >> 2;
    paint = (info & 3) == 0 ? vec3(0.38, 0.36, 0.31) : vec3(0.14, 0.16, 0.18);
    wash = paint;
    washLeast = paint * 0.28;
    washPooled = true;
    washLight = 0.22;
    washShare = 1.0;
    if (role == 1) paint = vec3(0.49, 0.48, 0.43);
    if (role == 2) paint = vec3(0.24, 0.23, 0.20);
    if (role == 3) paint = vec3(0.78, 0.80, 0.77);
    least = paint * (role == 3 ? 0.65 : 0.35);
  }
  if (part == ${FixturePart.festiveWire} || part == ${FixturePart.buildingWire}) {
    paint = u_fixturePaints[7];
    pooled = false;
  }
  if (part == ${FixturePart.festiveLight} || part == ${FixturePart.festiveOrnament} || part == ${FixturePart.buildingLight} || part == ${FixturePart.carnivalLight}) {
    int tint = info & 7;
    vec3 bulb = tint == 1 ? vec3(1.0, 0.22, 0.17) : tint == 2 ? vec3(0.26, 0.95, 0.42) :
      tint == 3 ? vec3(1.0, 0.28, 0.63) : tint == 4 ? vec3(0.70, 0.38, 1.0) :
      tint == 5 ? vec3(1.0, 0.97, 0.86) : vec3(1.0, 0.77, 0.32);
    paint = bulb * 0.78;
    glow = bulb * festivePulse(info >> 3);
    glowShare = darkness();
    if (part == ${FixturePart.carnivalLight} && allowed) {
      vec2 local = (vec2(inCell) + 0.5) / u_cell - 0.5;
      float halo = (1.0 - smoothstep(0.0, 0.65, length(local))) * darkness();
      under = max(under, vec3(0.04, 0.055, 0.06)) + bulb * halo * 0.16;
    }
  }
  `
      : ''
  }
  ${
    field
      ? `if (part == ${FixturePart.palay} || part == ${FixturePart.palayCover}) {
    // Golden grain, or the blue tarp over its heap, with a wash so it reads from far out.
    paint = (part == ${FixturePart.palay} ? vec3(${PALAY_PAINT.map(float).join(', ')}) : vec3(${PALAY_COVER_PAINT.map(float).join(', ')})) *
      (0.82 + 0.18 * float(info) / 255.0);
    wash = paint;
    washPooled = true;
    washLight = 0.55;
    washShare = 1.0;
  }`
      : ''
  }
  vec3 color = mix(fixtureLit(paint, pooled, least), glow, glowShare);
  under = mix(under, fixtureLit(wash, washPooled, washLeast) * washLight, share * washShare);
  if (u_focus && !lens && part != ${FixturePart.signal}) color *= ${float(FOCUS_DIM)};
  return mix(under, color, ink * share);
}

${
  field
    ? `// Palay is ground: under an agent, not over it as other hardware is.
bool groundFixture(vec4 fixture) {
  int part = int(fixture.g * 255.0 + 0.5) & 63;
  return fixture.a != 0.0 && (part == ${FixturePart.palay} || part == ${FixturePart.palayCover});
}`
    : ''
}

int maskBit(int mask, int cls) { return cls < 32 ? ((mask >> cls) & 1) : 0; }

bool focusedClass(int cls) {
  return cls > 0 && cls < 64 && (u_focusClasses[cls >> 5] & (1u << uint(cls & 31))) != 0u;
}
float focusPulse() { return u_shimmer ? 0.75 + 0.25 * sin(u_time * 3.0) : 1.0; }

// Shared by agent compositing and halo sampling, including canopy edge surfaces.
bool lifeAllowedAt(vec4 life, int cls, int sampled, float coarseHeight, float sampledHeight) {
  int bits = int(life.b * 255.0 + 0.5) & ${LIFE_AGENT_MASK};
  if (bits == 0) return false;
  int lifeClass = int(life.g * 255.0 + 0.5) & 63;
  bool nonBird = lifeClass != u_bird;
  bool sampleSurface = nonBird && cls != u_vehicleOccluders.x;
  int surface = sampleSurface ? sampled : cls;
  if (nonBird && (surface == u_vehicleOccluders.x || surface == u_vehicleOccluders.y || surface == u_vehicleOccluders.z)) return false;
  bool grounds = (bits == ${CellBit.person} || bits == ${EVENT_PERSON_BITS}) && (u_cellBits[surface] & ${CellBit.grounds}) != 0 &&
    (sampleSurface ? sampledHeight : coarseHeight) == 0.0;
  return (u_cellBits[surface] & bits) != 0 || grounds;
}

// The glow around what is in focus: from each of the eight neighbors that is a member, or that
// holds a focused agent both cells let show. sampled and the heights are this pixel's own surface.
vec3 focusHalo(vec2 grid, ivec2 cell, int cls, int sampled, float height, float sampledHeight) {
  if (!u_focus) return vec3(0.0);
  float halo = 0.0;
  ivec2 size = textureSize(u_glyphs, 0);
  for (int i = 0; i < 9; i++) {
    ivec2 neighbor = cell + ivec2(i % 3, i / 3) - 1;
    if (i == 4 || any(lessThan(neighbor, ivec2(0))) || any(greaterThanEqual(neighbor, size))) continue;
    int k = int(texelFetch(u_glyphs, neighbor, 0).g * 255.0 + 0.5) & 63;
    bool match = focusedClass(k);
    if (u_focusLife && !match) {
      vec4 life = texelFetch(u_life, neighbor, 0);
      if ((int(life.b * 255.0 + 0.5) & ${LIFE_FOCUS_BIT}) != 0) {
        vec2 local = clamp(grid - vec2(neighbor) * u_cell, vec2(0.0), u_cell - 0.001);
        ivec2 sub = ivec2(${SUB.cols}, ${SUB.rows});
        ivec2 sampleAt = neighbor * sub + clamp(ivec2(local / u_cell * vec2(sub)), ivec2(0), sub - 1);
        match = lifeAllowedAt(life, cls, sampled, height, sampledHeight) && lifeAllowedAt(life, k,
          int(texelFetch(u_subClass, sampleAt, 0).r * 255.0 + 0.5), texelFetch(u_attr, neighbor, 0).r, texelFetch(u_subAttr, sampleAt, 0).r);
      }
    }
    if (!match) continue;
    vec2 delta = max(max(vec2(neighbor) * u_cell - grid, grid - vec2(neighbor + 1) * u_cell), vec2(0.0));
    halo = max(halo, 1.0 - smoothstep(0.0, 1.0, length(delta / u_cell)));
  }
  return u_accent * halo * 0.18 * focusPulse();
}

// A label's ink at a pixel of its own coarser grid (density.ts): x the ink, y 1 inside a label's
// box (its text cells and their one-cell margin).
vec2 labelInk(vec2 labelGrid) {
  ivec2 labelCell = ivec2(floor(labelGrid / u_labelCell));
  vec4 over = texelFetch(u_overlay, labelCell, 0);
  int code = int(over.r * 255.0 + 0.5) + 256 * int(over.g * 255.0 + 0.5);
  if (code == 0) return vec2(0.0);
  uint index = uint(code - 1), columns = uint(u_labelColumns);
  ivec2 at = ivec2(index % columns, index / columns) * ivec2(u_labelCell);
  ivec2 inLabel = ivec2(labelGrid - vec2(labelCell) * u_labelCell);
  return vec2(texelFetch(u_labelAtlas, at + inLabel, 0).r, 1.0);
}

// A surface's texture on the fine steps: the share of its light a pixel keeps. A roof's (attr r
// height, b ridge angle, a roof code; glyphs/roofs.ts ROOF_TEXTURE, onSeam), or open ground's,
// paving or carriageway (GROUND_TEXTURE).
float surfaceTexture(int cls, bool roofed, vec4 attr, ivec2 cell, vec2 grid) {
  bool paving = cls == ${classId('paving')};
  bool carriageway = cls == ${classId('road_major')} || cls == ${classId('road_mid')} || cls == ${classId('road_minor')};
  if (u_meterStep.x <= 0.0 || !(roofed ? attr.r > 0.0 : paving || carriageway)) return 1.0;
  vec2 dotM = max(u_dither, 1.0) / u_cell * u_meterStep;
  vec2 m = u_meterOrigin + grid / u_cell * u_meterStep;
  int roof = roofed ? int(attr.a * 255.0 + 0.5) : ${RoofCode.none};
  bool side = roof == ${RoofCode.sidePos} || roof == ${RoofCode.sideNeg};
  bool end = roof == ${RoofCode.endPos} || roof == ${RoofCode.endNeg};
  if (side || end) {
    // Seams run down the slope: across the ridge on its sides, along it on a hip's ends.
    float theta = attr.b * ${float(Math.PI)};
    vec2 ridge = vec2(cos(theta), sin(theta));
    float along = dot(m, side ? ridge : vec2(-ridge.y, ridge.x));
    float pitch = max(${float(ROOF_TEXTURE.seam)}, ${float(ROOF_TEXTURE.minDots)} * dotM.x);
    return along - floor(along / pitch) * pitch < dotM.x ? ${float(ROOF_TEXTURE.seamLight)} : 1.0;
  }
  if (roof != ${RoofCode.none}) return 1.0;
  if (!roofed && paving) {
    vec2 slab = max(vec2(${float(GROUND_TEXTURE.slab)}), ${float(GROUND_TEXTURE.minDots)} * dotM);
    vec2 inSlab = m - floor(m / slab) * slab;
    return inSlab.x < dotM.x || inSlab.y < dotM.y ? ${float(GROUND_TEXTURE.jointLight)} : 1.0;
  }
  if (roofed) {
    // A flat roof: a parapet where the next cell is another height, and a concrete speckle.
    bool parapet = false;
    for (int i = 0; i < 4; i++) {
      ivec2 d = i == 0 ? ivec2(1, 0) : i == 1 ? ivec2(-1, 0) : i == 2 ? ivec2(0, 1) : ivec2(0, -1);
      parapet = parapet || texelFetch(u_attr, cell + d, 0).r != attr.r;
    }
    if (parapet) return ${float(ROOF_TEXTURE.parapetLight)};
  }
  float grain = float(cellHash(ivec2(floor(m / dotM))) & 1023u) / 1024.0;
  return grain < (roofed ? ${float(ROOF_TEXTURE.speckle)} : ${float(GROUND_TEXTURE.grain)})
    ? (roofed ? ${float(ROOF_TEXTURE.speckleLight)} : ${float(GROUND_TEXTURE.grainLight)}) : 1.0;
}

void mapMain();

// Labels sit on top of the finished map. Their box dims the map instead of hiding it, and only
// a rim around each stroke is solid background, so the ground stays readable under a name.
void main() {
  mapMain();
  vec2 labelGrid = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y) + u_labelShift;
  vec2 label = vec2(0.0);
  float rim = 0.0;
  float reach = ${float(LABEL_BOX.rim)} * u_dpr;
  // The pixel itself, then the ring around it.
  for (int i = -1; i < 8; i++) {
    float angle = float(i) * ${float(Math.PI / 4)};
    vec2 ink = labelInk(i < 0 ? labelGrid : labelGrid + reach * vec2(cos(angle), sin(angle)));
    if (i < 0) label = ink;
    else rim = max(rim, ink.x);
    if (label.y == 0.0) break;
  }
  if (label.y == 0.0) return;
  vec3 under = mix(o_color.rgb * ${float(LABEL_BOX.dim)}, u_background, rim);
  o_color = vec4(mix(under, u_labelColor, label.x), 1.0);
}

// Where an area's edge runs through a cell, its samples are only a sixth of a cell each. This draws
// the smooth line between them instead of their steps: every pixel weighs the 3 x 3 samples around
// it (a quadratic B-spline), and the area is where those of its class win. Returns how much of the
// pixel it covers, and the best samples of the area (nearest.xy) and of what lies beside it (.zw).
float smoothEdge(vec2 grid, int cls, out ivec4 nearest) {
  vec2 sub = vec2(${SUB.cols}.0, ${SUB.rows}.0) / u_cell;
  vec2 at = grid * sub;
  ivec2 centre = ivec2(at);
  vec2 f = at - vec2(centre);
  ivec2 last = textureSize(u_subClass, 0) - 1;
  vec2 before = 0.5 * (1.0 - f) * (1.0 - f), after = 0.5 * f * f, middle = 1.0 - before - after;
  float inside = 0.0;
  vec2 best = vec2(-1.0);
  nearest = ivec4(centre, centre);
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    ivec2 q = clamp(centre + ivec2(x, y), ivec2(0), last);
    float weight = (x < 0 ? before.x : x > 0 ? after.x : middle.x) * (y < 0 ? before.y : y > 0 ? after.y : middle.y);
    vec2 ours = int(texelFetch(u_subClass, q, 0).r * 255.0 + 0.5) == cls ? vec2(weight, -2.0) : vec2(-2.0, weight);
    inside += max(ours.x, 0.0);
    if (ours.x > best.x) nearest.xy = q;
    if (ours.y > best.y) nearest.zw = q;
    best = max(best, ours);
  }
  // Across a straight edge the vote climbs by about 0.7 a sample, so this is one pixel wide.
  return clamp((inside - 0.5) / (0.35 * (sub.x + sub.y)) + 0.5, 0.0, 1.0);
}

void mapMain() {
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  vec2 grid = screen + u_shift;
  ivec2 cell = ivec2(floor(grid / u_cell));
  ivec2 inCell = ivec2(grid - vec2(cell) * u_cell);
  ivec2 sub = ivec2(${SUB.cols}, ${SUB.rows});
  ivec2 subAt = cell * sub + clamp(ivec2(vec2(inCell) / u_cell * vec2(sub)), ivec2(0), sub - 1);

  ditherAt = ditherThreshold(grid);
  cloudShade = cloudFactor(grid);
  vec4 g = texelFetch(u_glyphs, cell, 0);
  int cls = int(g.g * 255.0 + 0.5) & 63;
  int rawState = int(g.b * 255.0 + 0.5);
  bool edge = (rawState & ${EDGE_STATE}) != 0;
  int windLevel = (rawState >> ${WIND_SHIFT}) & 3;
  int tone = (rawState >> ${TONE_SHIFT}) & 3;
  int awning = (u_cellBits[cls] & ${CellBit.frontage}) != 0 ? (rawState >> ${WIND_SHIFT}) & 15 : 0;
  int state = rawState & ${EDGE_STATE - 1};
  int bgClass = int(g.a * 255.0 + 0.5);
  float night = darkness();
  // What this cell and this pixel's sample of it hold, read once for everything below.
  int bits = u_cellBits[cls];
  vec4 attr = texelFetch(u_attr, cell, 0);
  int sampled = int(texelFetch(u_subClass, subAt, 0).r * 255.0 + 0.5);
  vec4 subAttr = texelFetch(u_subAttr, subAt, 0);
  // An edge's own samples for its ink and for its paper: beside the smooth line, they need not be
  // the one under the pixel. A line between two features of one class keeps its sextants.
  int inkClass = sampled, paperClass = sampled;
  vec4 inkAttr = subAttr;
  float paperHeight = subAttr.r;
  ivec4 nearest = ivec4(subAt, subAt);
  bool smoothed = edge && bgClass != cls;
  float contour = 0.0;
  if (smoothed) {
    contour = smoothEdge(grid, cls, nearest);
    inkClass = int(texelFetch(u_subClass, nearest.xy, 0).r * 255.0 + 0.5);
    paperClass = int(texelFetch(u_subClass, nearest.zw, 0).r * 255.0 + 0.5);
    inkAttr = texelFetch(u_subAttr, nearest.xy, 0);
    paperHeight = texelFetch(u_subAttr, nearest.zw, 0).r;
  }
  int inkPaint = (u_cellBits[inkClass] & ${CellBit.grounds}) != 0 ? int(texelFetch(u_subId, nearest.xy, 0).a * 255.0 + 0.5) : 0;
  int paperPaint = (u_cellBits[paperClass] & ${CellBit.grounds}) != 0 ? int(texelFetch(u_subId, nearest.zw, 0).a * 255.0 + 0.5) : 0;
  bool open = shadowFalls(cls, sampled, subAttr.r);
  uint worldHash = cellHash(u_origin + cell);
  bool own = bgClass == cls;
  // The cell's background: its fill class's color, faint (theme.ts ClassStyle.fill).
  vec3 fill = fillOf(bgClass, daylit(pigmentAt(bgClass, own ? tone : ${Tone.light}, paperClass, paperHeight, paperPaint)));
  vec3 back = fill;
  // Shadows and contact shade (glyphs/select.ts shadeTexel, pixelStands, pixelLight), one sample:
  // standing things read their own light at their cell's centre, crisp; the ground reads the
  // ground's light filtered at the pixel. On a sub-cell edge only the standing samples stand.
  bool standing = (rawState & ${STANDING_STATE}) != 0;
  if (standing && edge) {
    int here = smoothed && contour < 0.5 ? paperClass : inkClass;
    standing = here == u_crownClass || (here > 0 && here < 64 &&
      (u_standing[here >> 5] & (1u << uint(here & 31))) != 0u && (smoothed && contour < 0.5 ? paperHeight : inkAttr.r) > 0.0);
  }
  vec2 shadeAt = standing ? vec2(cell) + 0.5 : grid / u_cell;
  vec3 shadeTexel = textureLod(u_shade, shadeAt / vec2(textureSize(u_shade, 0)), 0.0).rgb;
  float shade = stippled(standing ? shadeTexel.g : shadeTexel.r);
  // Highlights keep their own color, as the feature's fill does below.
  bool waterTones = u_waterDepth && state == ${CellState.none};
  vec3 bank = daylit(u_waterBank), deep = daylit(u_waterDeep);
  if (waterTones && (u_cellBits[bgClass] & ${CellBit.boat}) != 0) back = waterToned(back, bank, deep, shadeTexel.b, 1.0);
  back *= shade;

  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  int fixturePart = fixture.a == 0.0 ? 0 : int(fixture.g * 255.0 + 0.5) & 63;

  // Streetlights (life/lights.ts): a pool of light on the ground around each lamp, once it has
  // switched on. The pool is read filtered, so it fades smoothly across cells; which lamp it
  // belongs to (its state and seed) and its head are per cell.
  // With no lamps on nothing below uses the light, so daylight skips both of its reads.
  float lampsNow = lamps() * u_lampShow;
  vec4 light = vec4(0.0);
  if (lampsNow > 0.0) light = texelFetch(u_light, cell, 0);
  int lampG = int(light.g * 255.0 + 0.5);
  bool brakeGlow = (lampG & 7) == ${LampState.beam} && (lampG >> 3) == ${BRAKE_GLOW.seed};
  bool water = (bits & ${CellBit.boat}) != 0;
  // On water, the lamps along the bank reflect. A fixture's own lamp keeps the life clock; paper
  // lanterns and candles, the map's.
  ${
    seasonal
      ? /* glsl */ `bool ownLamp = fixturePart == ${FixturePart.lamp} || fixturePart == ${FixturePart.lantern} || fixturePart == ${FixturePart.candle};
  float ownClock = fixturePart == ${FixturePart.lamp} ? u_lifeTime : u_time;`
      : /* glsl */ `bool ownLamp = fixturePart == ${FixturePart.lamp};
  float ownClock = u_lifeTime;`
  }
  vec3 levels = lampLevels(ownLamp ? int(fixture.b * 255.0 + 0.5) : -1, ownClock, lampsNow > 0.0 ? lampG : -1,
    water && lampsNow > 0.0 && reflects(cell), grid / u_cell, cell);
  float lampLight = levels.y * u_lampShow;
  float refl = levels.z;
  bool flood = (lampG & 7) == ${LampState.flood};
  // Floodlights and candles light wherever they are; streetlights light the ground.
  bool shop = (lampG & 7) == ${LampState.shop};
  // Floods, candles, and open shops light their own place, whatever it is.
  bool everywhere = flood || shop || (lampG & 7) == ${LampState.candle};
  poolColor = flood ? LAMP_WHITE : shop ? SHOP_LIGHT : LAMP;
  vec3 brakeColor = vec3(${BRAKE_COLOR.night.map(float).join(', ')});
  // Streetlights light the ground, fading across its edges.
  float pool = 0.0;
  if (light.a > 0.5 && lampLight > 0.0) {
    // Brake falloff belongs to its own cone; filtering must not borrow neighboring light strength.
    float poolR = brakeGlow ? light.r : textureLod(u_light, grid / u_cell / vec2(textureSize(u_light, 0)), 0.0).r;
    if (poolR > 0.01) {
      if (brakeGlow) {
        // Like ground agents, the glow uses the visible subcell surface beneath canopy edges;
        // trunks remain occluders. Only road pixels receive the red spill.
        int surface = cls == u_vehicleOccluders.x ? cls : sampled;
        if ((u_cellBits[surface] & ${CellBit.vehicle}) != 0) pool = poolR * lampLight;
      } else {
        pool = poolR * lampLight * (everywhere ? 1.0 : groundMask(grid / u_cell));
      }
    }
  }
  // Road spill never recolors fixture ink or rain streaks.
  pool = stippled(pool);
  rainLight = brakeGlow ? 0.0 : pool;
  vec3 glow = (brakeGlow ? vec3(0.0) : poolColor * pool * poolGlow()) + LAMP * refl * 0.9;
  // Glints on water. Each cell re-rolls its own on a staggered 2 s beat, so they linger and don't
  // all jump at once; with reduced motion they hold still.
  float sunGlitter = 0.0;
  bool paddy = cls == u_farmlandClass && u_cropStage >= 0 && paddyWater(tone);
  if (water || paddy) {
    ivec2 world = u_origin + cell;
    float stagger = float(worldHash & 255u) / 256.0;
    int beat = u_shimmer ? int(floor(u_time * 0.5 + stagger)) : 0;
    float roll = float(cellHash(world + ivec2(beat * 7919, beat * 104729)) & 1023u) / 1024.0;
    // Under the ink layer, whose characters glint too, the moon's stay faint.
    if (water && u_moon > 0.0 && night > 0.0 && roll < 0.04 * u_moon * night) glow += vec3(0.55, 0.6, 0.72) * 0.6 * (1.0 - u_inked);
    // By day the sun glitters in patches; a patch re-rolls every 8 s. A wash, so it also reads on paper.
    if (u_waterDepth && u_sunGlint > 0.0) {
      ivec2 block = ivec2(floor(vec2(world) / vec2(${GLINT.block[0]}.0, ${GLINT.block[1]}.0)));
      float blockStagger = float(cellHash(block) & 255u) / 256.0;
      int blockBeat = u_shimmer ? int(floor(u_time * 0.125 + blockStagger)) : 0;
      uint patchHash = cellHash(block + ivec2(blockBeat * 7919, blockBeat * 104729));
      float inPatch = smoothstep(0.45, 0.85, float(patchHash & 255u) / 255.0) * ${float(GLINT.patchGain)};
      float share = (water ? ${float(GLINT.water)} : ${float(GLINT.paddy)}) * u_sunGlint * directSun() * inPatch;
      if (roll < share) sunGlitter = ${float(GLINT.wash)};
    }
  }
  // A colour wash also reads on the light theme's paper, where additive red would clip white.
  back = (brakeGlow ? mix(back, brakeColor, pool * poolGlow()) : back) + glow;
  // The ink layer draws its own glints, as characters.
  if (water) sunGlitter *= 1.0 - u_inked;
  vec3 glint = daylit(u_waterGlint);
  back = mix(back, glint, sunGlitter);
  vec3 focusGlow = focusHalo(grid, cell, cls, sampled, attr.r, subAttr.r);
  if (u_focus) back = focusedClass(bgClass) ? mix(back, u_accent, 0.25 * focusPulse()) : back * ${float(FOCUS_DIM)};
  back += focusGlow;
  // Only a fixture's ink or a signal's glow asks for the surface under them.
  bool fixtureAllowed = (fixture.a != 0.0 || u_signalGlow) && fixtureSurface(cls, attr.r);
  vec3 signalHalo = signalGlow(grid, cell, night, fixtureAllowed);

  // Agents stand on top where the cell under them allows; people also on grounds (a church's
  // or a school's) where no building stands (height 0).
  vec4 life = texelFetch(u_life, cell, 0);
  int lifeFlags = int(life.b * 255.0 + 0.5);
  int lifeBit = lifeFlags & ${LIFE_AGENT_MASK};
  int lifeByte = int(life.a * 255.0 + 0.5);
  int lifeCode = int(life.g * 255.0 + 0.5);
  int lifeClass = lifeCode & 63;
  int lifeGlyph = int(life.r * 255.0 + 0.5) + 256 * (lifeCode >> 6);
  // A flying bird's shadow, or a ground shadow, as much of the cell as its sextants cover (a
  // bird's shadow in one cell has no glyph, and covers it whole). Ground shadows reach the map's
  // ink too, or the dark theme's faint fills wouldn't show them (life/ground-shadows.ts).
  int shadowByte = lifeBit == 0 ? lifeByte : 0;
  float darkened = groundShadow();
  bool birdShadow = shadowByte == ${LIFE_SHADOW};
  if ((birdShadow || (shadowByte == ${LIFE_GROUND_SHADOW} && open)) &&
      (lifeGlyph == 0 || atlasInk(lifeGlyph, inCell) > 0.0)) {
    back *= birdShadow ? ${(1 - BIRD_SHADOW.dark).toFixed(3)} : darkened;
    if (!birdShadow) shade *= darkened;
  }
  // A boat's wake, on water only (life/wakes.ts); any other cell ignores the texel.
  bool wakeCell = u_waterDepth && water && shadowByte == ${LIFE_WAKE};
  // A wake texel has no class: those bits hold its foam strength.
  float wakeFoam = wakeCell ? float(lifeClass) / 63.0 : 0.0;
  bool crowdCell=false,crowdInk=false;
  if(u_hasCrowdMask) {
    uvec4 a=texelFetch(u_crowdMask,ivec2(cell.x*2,cell.y),0),b=texelFetch(u_crowdMask,ivec2(cell.x*2+1,cell.y),0);
    crowdCell=any(notEqual(a|b,uvec4(0u)));
    ivec2 sampleAt=clamp(ivec2(vec2(inCell)/u_cell*16.0),ivec2(0),ivec2(15));
    int bit=sampleAt.y*16+sampleAt.x,word=bit>>5;
    uint value=(word<4?a:b)[word&3];crowdInk=(value&(1u<<uint(bit&31)))!=0u;
  }
  // Each kind of cell only picks its glyph, its ink and its paper; the last lines compose them
  // once. Windows' shader compiler inlines every call, so a copy per kind would triple its work.
  bool agent = crowdCell ? crowdInk : lifeAllowedAt(life, cls, sampled, attr.r, subAttr.r);
  bool drawn = agent || cls != 0;
  int glyph = agent ? lifeGlyph : int(g.r * 255.0 + 0.5) + 256 * (int(g.g * 255.0 + 0.5) >> 6);
  bool whole = awning > 0, windowLit = false;
  if (water && !agent) {
    // Fish only in rivers and ponds; rain splashes on any water, below boats and labels.
    int effect = waterEffect(cell, cls == u_fishWater.x || cls == u_fishWater.y);
    if (effect >= 0) glyph = u_waterGlyphs[effect];
    // Weak foam has no glyph of its own: it tints the water and keeps the water's glyph.
    int wakeGlyph = wakeCell ? lifeGlyph : 0;
    if (wakeGlyph != 0) glyph = wakeGlyph;
    whole = effect >= 0 || wakeGlyph != 0;
  }
  float coverage = !drawn ? 0.0 : smoothed && !agent ? contour : atlasInk(glyph, inCell);

  // The sextant under this pixel names its own part (life/parts-layer.ts).
  bool painted = lifeClass == u_vehicle || lifeClass == u_boat || lifeClass == u_train;
  bool person = lifeClass == u_person;
  bool puff = person && ((lifeByte >> 4) & 7) == ${PersonPart.puff};
  bool bird = lifeClass == u_bird;
  if (agent) {
    int colorByte = lifeByte;
    bool brake = (lifeByte & ${BRAKE_LAMP}) != 0;
    float bodyLight = 1.0;
    bool wheel = false;
    if (u_hasLifeParts) {
      vec4 parts = texelFetch(u_lifeParts, cell, 0);
      int partFlags = int(parts.a * 255.0 + 0.5);
      // The water drawn over the cells hides a boat's shadow, so its own cells go without.
      if ((partFlags & ${PartsFlag.shadowUnder}) != 0 && open) back *= water ? mix(darkened, 1.0, u_inked) : darkened;
      if ((partFlags & ${PartsFlag.valid}) != 0) {
        float pair = inCell.y < u_sextantSplit.y ? parts.r : inCell.y < u_sextantSplit.z ? parts.g : parts.b;
        int value = (int(pair * 255.0 + 0.5) >> (inCell.x < u_sextantSplit.x ? 0 : 4)) & 15;
        if (bird) {
          colorByte = (lifeByte & ~${BIRD_ACCENT_BIT}) | ((value & 1) != 0 ? ${BIRD_ACCENT_BIT} : 0);
        } else {
          colorByte = (lifeByte & 143) | ((value & 7) << 4);
          wheel = painted && (value & 7) == ${WHEEL_PART};
          brake = (partFlags & ${PartsFlag.brake}) != 0;
          bodyLight = mix(1.0, (value & ${SHADE_NIBBLE}) != 0 ? ${float(BODY_LIGHT.shaded)} : ${float(BODY_LIGHT.lit)}, directSun());
        }
      }
    }
    if (wheel) pigment = vec3(0.09, 0.09, 0.1);
    else if (painted) vehiclePigment(colorByte, brake, bodyLight);
    else if (person) personPigment(colorByte, coverage);
    else if (bird) birdPigment(colorByte, coverage);
    else pigment = u_colors[lifeClass];
  } else {
    pigment = awning > 0 ? u_awningPaints[min(awning - 1, 7)] : pigmentAt(cls, tone, inkClass, inkAttr.r, inkPaint);
  }
  vec3 color = mix(daylit(pigment), shine, shineShare);

  if (agent) {
    color = mix(color, vec3(1.0, 0.95, 0.8), miniGlow);
    bool turning = lifeClass == u_vehicle && (lifeFlags & ${TURN_SIGNAL_BIT}) != 0 && (lifeByte & 128) == 0;
    vec3 turnColor = vec3(${TURN_SIGNAL_COLOR.map(float).join(', ')});
    if (turning) color = turnColor;
    // A figure's two inks are both solid (glyphs/atlas.ts drawFigure), and a bird's.
    if ((person && !puff) || (bird && (lifeByte & ${BIRD_SILHOUETTE_BIT}) != 0)) {
      coverage = coverage > 0.0 ? 1.0 : 0.0;
    }
    if (person && (lifeByte & ${CANDLE_BIT}) != 0) {
      // A candle, from dusk: warm, each flickering on its own beat.
      float beat = float(worldHash & 7u) + 3.0;
      float flicker = u_shimmer ? 0.85 + 0.15 * sin(effectTime(cell, 0) * beat) : 1.0;
      color = mix(color, vec3(1.0, 0.78, 0.4) * flicker, lamps());
    }
    color = lampLit(color, rainLight);
    if (puff) color = mix(back, color, 1.0 - float(lifeByte & ${PUFF_AGE_MASK}) / ${float(PUFF_AGE_MASK)});
    if (u_focus) {
      color = (lifeFlags & ${LIFE_FOCUS_BIT}) != 0 ? u_accent * focusPulse() : color * ${float(FOCUS_DIM)};
      if (turning) color = turnColor;
    }
    if (lifeClass == u_vehicle && (lifeFlags & ${BEACON_BIT}) != 0) color = beaconColor(lifeByte & 3);
  } else if (cls != 0) {
    if (awning == 0) color = toned(color, tone, night);
    if (cls == u_crownClass) {
      // Each mass is its own rounded bank, dark at the rim it overlaps (glyphs/select.ts crownLight).
      vec4 surface = edge ? inkAttr : attr;
      vec2 local = surface.gb * 2.0 - 1.0;
      int layer = int(surface.a * 255.0 + 0.5);
      vec3 normal = normalize(vec3(local * ${float(CROWN_LIGHT.tilt)},
        sqrt(max(${float(CROWN_LIGHT.minZ)}, 1.0 - dot(local, local)))));
      float light = clamp(
        ${float(CROWN_LIGHT.base)} + ${float(CROWN_LIGHT.gain)} * dot(normal, normalize(u_crownSun)),
        ${float(CROWN_LIGHT.min)}, ${float(CROWN_LIGHT.max)});
      light *= 1.0 - ${float(CROWN_LIGHT.rim)} * smoothstep(${float(CROWN_LIGHT.rimFrom)}, 1.0, length(local));
      light *= ${CROWN_LIGHT.tiers
        .slice(0, -1)
        .map((value, tier) => `(layer & 3) == ${tier} ? ${float(value)} : `)
        .join('')}${float(CROWN_LIGHT.tiers.at(-1)!)};
      light *= ${CROWN_LIGHT.tints
        .slice(0, -1)
        .map((value, tint) => `(layer >> 2) == ${tint} ? ${float(value)} : `)
        .join('')}${float(CROWN_LIGHT.tints.at(-1)!)};
      light = min(light, ${float(CROWN_LIGHT.max)});
      color *= light;
      back *= light;
    }
    if (cls == u_pulse.x || cls == u_pulse.y) color *= 0.7 + 0.3 * sin(u_time * 3.0);
    // Zoomed out, major and secondary roads glow as a lit corridor; it hands over to the streetlights.
    if ((bits & ${CellBit.streetlight}) != 0) {
      color = mix(color, LAMP, lamps() * 0.4 * (1.0 - u_lampShow));
    }
    color = lampLit(color, pool + refl);
    // A floodlit landmark glows itself, from early dusk (life/lights.ts floods).
    float floodOn = smoothstep(0.2, 0.3, 1.0 - u_daylight) * u_lampShow;
    if (floodOn > 0.0 && cls != u_crownClass && (int(attr.g * 255.0 + 0.5) & ${Flags.landmark}) != 0)
      color = mix(color, LAMP_WHITE, 0.3 * floodOn);
    if ((bits & ${CellBit.window}) != 0 && night > 0.0) {
      // More windows light up as the night deepens; each flickers a little on its own beat. The
      // world cell's hash picks them, so they stay put as the map pans.
      if (float((worldHash >> 4u) & 255u) / 255.0 < night * windowShare(cls)) {
        windowLit = true;
        float beat = float((worldHash >> 12u) & 7u) + 1.0;
        float flicker = u_shimmer ? 0.88 + 0.12 * sin(u_time * beat * 0.7) : 1.0;
        color = mix(color, vec3(1.0, 0.82, 0.48) * flicker, 0.85);
      }
    }
    // Blades caught by a gust show their pale sides, more as it strengthens (glyphs/select.ts
    // WIND_LIGHT by wind level).
    if (awning == 0 && windLevel > 0) {
      color = mix(color, vec3(cloudShade), windLevel == 3 ? ${float(WIND_LIGHT[3])}
        : windLevel == 2 ? ${float(WIND_LIGHT[2])} : ${float(WIND_LIGHT[1])});
    }
    if (state == ${CellState.hover}) {
      color = mix(color, vec3(1.0), 0.45);
    } else if (state != ${CellState.none}) {
      color = u_accent;
      if (state == ${CellState.selected} && u_shimmer) color *= 0.78 + 0.22 * sin(u_time * 2.5 - float(cell.x + cell.y) * 0.35);
    }
    // The feature's own fill takes its highlight too, so a selected footprint lights up whole.
    // (Its streetlight pool too, which that just replaced.)
    vec3 surfaceInk = color;
    if (waterTones && water) color = waterToned(color, bank, deep, shadeTexel.b, ${float(WATER_DEPTH.ink)});
    // Foam dims with the night here; cloud shades it below, along with the ink.
    vec3 foam = u_waterFoam * (1.0 - 0.6 * night);
    if (wakeCell) color = mix(color, foam, clamp(0.1 + wakeFoam * 1.6, 0.0, 1.0));
    vec3 inkFill = fillOf(cls, edge ? color : surfaceInk);
    if (edge) {
      // A sub-cell edge draws the feature's part in a tone between its fill and its glyphs, so the
      // shape reads as one area with a crisp rim.
      // Under the ink layer that tone thins as the area's glyphs do, so the rim matches its inside.
      color = mix(inkFill, color, ${EDGE_INK} * mix(1.0, float(bits >> ${INK_KEEP_SHIFT}) / 127.0, u_inked));
    } else if (own) {
      if (waterTones && water) inkFill = waterToned(inkFill, bank, deep, shadeTexel.b, 1.0);
      inkFill *= shade;
      back = mix((brakeGlow ? mix(inkFill, brakeColor, pool * poolGlow()) : inkFill) + glow, glint, sunGlitter);
    }
    if (wakeCell) back = mix(back, foam * shade, wakeFoam * 0.55);
    color *= shade;
    if (u_focus) {
      // A highlighted feature is a member of the focused entry (index.ts focusHighlights).
      bool member = focusedClass(cls) || state == ${CellState.highlight};
      color = member ? u_accent * focusPulse() : color * ${float(FOCUS_DIM)};
      if (!edge && own) back = (member ? mix(fill * shade + glow, u_accent, 0.25 * focusPulse()) : (fill * shade + glow) * ${float(FOCUS_DIM)}) + focusGlow;
    }
    if (u_dither > 0.0 && !edge) {
      bool roofed = (bits & ${CellBit.grounds}) != 0;
      float grain = roofed && awning > 0 ? 1.0 : surfaceTexture(cls, roofed, attr, cell, grid);
      back *= grain;
      if (roofed) color *= grain;
    }
    if (u_inked > 0.0) {
      // Under the ink layer a class keeps only a share of its own glyphs; what stands out of the
      // surface (a fish, a splash, a wake, a shop's awning) stays whole, and a lit window nearly so.
      float keep = float(bits >> ${INK_KEEP_SHIFT}) / 127.0;
      if (whole || edge) keep = 1.0;
      else if (windowLit) keep = max(keep, 0.7);
      coverage *= mix(1.0, keep, u_inked);
    }
    else if (u_dither > 0.0 && !smoothed) coverage = step(ditherAt, coverage);
  }
  ${
    field
      ? `// Palay lies under an agent; other hardware stands over it.
  bool grain = agent && groundFixture(fixture);
  vec3 seen = fixtureOver(grain ? back : mix(back, color, coverage), fixture, inCell, cell, cls, attr.r, fixtureAllowed, open, levels.x) + signalHalo;
  if (grain) seen = mix(seen, color, coverage);`
      : `vec3 seen = fixtureOver(mix(back, color, coverage), fixture, inCell, cell, cls, attr.r, fixtureAllowed, open, levels.x) + signalHalo;`
  }
  o_color = vec4(${misted('rainOver(seen, cell, inCell)')}, 1.0);
}
`;
}

/** Full-feature source for external consumers and shader fixtures. */
export const glyphFragment = glyphFragmentFor();
