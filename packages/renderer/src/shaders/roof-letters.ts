/**
 * The letters on the roofs, drawn per pixel over the finished cells (roof-letters.ts). They are set
 * like type on the roof itself: rows run along its eaves, whichever way the building faces, close
 * together and of one size, and each slope takes the weight of letter that its light calls for.
 */
import { MAX_CLASSES, ROOF_PAINT_COUNT } from '../classes';
import { RoofCode } from '../glyphs/roofs';
import { SUB, WIND_SHIFT } from '../glyphs/select';
import { FixturePart } from '../life/fixtures';
import { LampState } from '../life/lights';
import { skyNoiseGlsl } from '../life/sky';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { CellState } from '../picking';
import { ambientGlsl, cloudGlsl, cloudUniformsGlsl } from './glyph';
import { cellHashGlsl } from './hash';
import { INK_COLUMNS, INK_ROWS, INK_SETS, inkStart, Matter } from './ink';

/** A letter's box, height to width: rows as close as type sets them. */
export const ROOF_LINE = 1.25;

export const roofLettersFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_glyphs;
uniform sampler2D u_shade;
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
uniform sampler2D u_subId;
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
uniform int u_matter[${MAX_CLASSES}];
uniform vec3 u_colors[${MAX_CLASSES}];
uniform vec3 u_roofs[${ROOF_PAINT_COUNT}];
uniform vec3 u_accent;
uniform vec2 u_sunDir;
uniform vec3 u_wide;       // a letter's width at the two sizes on screen, metres; 0-1: the second's share
uniform vec2 u_lod;        // the atlas level for each
uniform float u_lamps;     // 0-1: how far the streetlights are on
uniform float u_daylight;
uniform float u_moon;
uniform vec3 u_noonLift;
uniform bool u_onDark;
uniform float u_strength;
${cloudUniformsGlsl}
out vec4 o_color;

float cloudShade = 1.0;
${cellHashGlsl}
${skyNoiseGlsl}
${cloudGlsl}
${ambientGlsl}

ivec2 subAt(vec2 inCells) {
  return clamp(ivec2(floor(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0))), ivec2(0), textureSize(u_subClass, 0) - 1);
}

void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  vec2 inCells = (screen + u_shift) / u_cell;
  ivec2 here = subAt(inCells);
  int cls = int(texelFetch(u_subClass, here, 0).r * 255.0 + 0.5);
  if (cls >= ${MAX_CLASSES} || u_matter[cls] != ${Matter.roof}) discard;
  vec4 attr = texelFetch(u_subAttr, here, 0);
  int roof = int(attr.a * 255.0 + 0.5);
  // Grounds have no roof, and a hip's line stays clear.
  if (attr.r == 0.0 || roof == ${RoofCode.hipPos} || roof == ${RoofCode.hipNeg}) discard;
  ivec2 cell = ivec2(inCells);
  int raw = int(texelFetch(u_glyphs, cell, 0).b * 255.0 + 0.5);
  // A shop's awning hangs out over its wall (select.ts frontage): it keeps its own stripes.
  if (((raw >> ${WIND_SHIFT}) & 15) != 0) discard;
  // Names, people on the roof and street hardware stay clear of it.
  vec4 over = texelFetch(u_overlay, ivec2((screen + u_labelShift) / u_labelCell), 0);
  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  if (over.r + over.g > 0.0 || (int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) != 0 ||
      (fixture.a > 0.0 && (int(fixture.g * 255.0 + 0.5) & 63) != ${FixturePart.shadow})) discard;

  float theta = attr.b * 3.14159265;
  vec2 ridge = vec2(cos(theta), sin(theta));
  bool end = roof == ${RoofCode.endPos} || roof == ${RoofCode.endNeg};
  vec2 down = end ? ridge : vec2(-ridge.y, ridge.x);
  if (roof == ${RoofCode.sideNeg} || roof == ${RoofCode.endNeg}) down = -down;
  // Rows run along the eaves, and read from left to right.
  vec2 row = vec2(-down.y, down.x);
  if (row.x < 0.0 || (row.x == 0.0 && row.y > 0.0)) row = -row;
  vec2 line = vec2(-row.y, row.x);
  vec2 meters = inCells * u_meterStep;
  vec2 origin = vec2(dot(u_meterOrigin, row), dot(u_meterOrigin, line));

  float ink = 0.0, level = 0.0;
  for (int i = 0; i < 2; i++) {
    float share = i == 0 ? 1.0 - u_wide.z : u_wide.z;
    if (share <= 0.0) continue;
    vec2 gap = (i == 0 ? u_wide.x : u_wide.y) * vec2(1.0, ${ROOF_LINE});
    vec2 at = (origin + vec2(dot(meters, row), dot(meters, line))) / gap;
    vec2 slot = floor(at);
    vec2 inBox = at - slot;
    // The letter is its middle's: one that stands past the roof's edge isn't there.
    vec2 toMiddle = (0.5 - inBox) * gap;
    vec2 middle = inCells + (row * toMiddle.x + line * toMiddle.y) / u_meterStep;
    ivec2 there = subAt(middle);
    vec4 its = texelFetch(u_subAttr, there, 0);
    if (int(texelFetch(u_subClass, there, 0).r * 255.0 + 0.5) != cls || its.rba != attr.rba) continue;
    uint h = cellHash(ivec2(slot));
    float die = float(h & 255u) / 255.0;
    float lit = roof == ${RoofCode.none} ? 0.0 : roof == ${RoofCode.ridge} ? 1.0 : dot(down, u_sunDir);
    // Broad patches have weathered, and the odd sheet has been changed.
    float worn = skyNoise(u_meterOrigin + middle * u_meterStep, 1600, 41u) - 0.5;
    float its_ = clamp(0.5 + 0.36 * lit + worn * 0.5 + (die - 0.5) * 0.16, 0.0, 0.999);
    int glyph = ${inkStart.roof} + int(its_ * ${INK_SETS.roof.length}.0);
    // The font's glyphs fill only the middle of their slots.
    vec2 uv = clamp(0.5 + (inBox - 0.5) * vec2(0.9, 0.88), 0.02, 0.98);
    vec2 place = (vec2(glyph % ${INK_COLUMNS}, glyph / ${INK_COLUMNS}) + uv) / vec2(${INK_COLUMNS}.0, ${INK_ROWS}.0);
    float mark = textureLod(u_atlas, place, i == 0 ? u_lod.x : u_lod.y).r * share;
    ink += mark;
    level += its_ * mark;
  }
  if (ink < 0.03) discard;
  level /= ink;

  int paint = int(texelFetch(u_subId, here, 0).a * 255.0 + 0.5);
  vec3 color = paint > 0 ? u_roofs[min(paint, ${ROOF_PAINT_COUNT}) - 1] : u_colors[cls];
  // The roof's own color, catching the light: letters are its grain, not writing over it.
  color = mix(color, vec3(1.0, 0.95, 0.84), 0.06 + 0.16 * level) * (u_onDark ? 0.75 + 0.75 * level : 0.55 + 0.4 * level);
  float shade = texture(u_shade, inCells / vec2(textureSize(u_shade, 0))).g;
  cloudShade = cloudAt(inCells);
  color = daylit(min(color, vec3(1.0))) * shade;
  if (u_lamps > 0.0) {
    vec4 light = texelFetch(u_light, cell, 0);
    int state = int(light.g * 255.0 + 0.5) & 7;
    if (light.a > 0.5 && state != ${LampState.beam} && state != ${LampState.dead})
      color += (color * 0.8 + 0.06) * vec3(1.0, 0.78, 0.45) * light.r * u_lamps;
  }
  int state = raw & 3;
  if (state == ${CellState.hover}) color = min(color * 1.3, vec3(1.0));
  else if (state != ${CellState.none}) color = u_accent * (0.6 + 0.4 * level);
  o_color = vec4(color, min(ink, 1.0) * u_strength);
}
`;
