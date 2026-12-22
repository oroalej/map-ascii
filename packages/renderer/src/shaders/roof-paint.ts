/**
 * The roofs' paint, drawn per pixel over the finished cells (roof-paint.ts): each building's own
 * color, weathered in broad patches, with every slope as light as it faces the sun.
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

export const roofPaintFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;

uniform sampler2D u_glyphs;
uniform sampler2D u_shade;
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
uniform sampler2D u_subId;
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
uniform sampler2D u_light;
uniform float u_height;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform bool u_roofed[${MAX_CLASSES}];
uniform vec3 u_colors[${MAX_CLASSES}];
uniform vec3 u_roofs[${ROOF_PAINT_COUNT}];
uniform vec3 u_accent;
uniform vec2 u_sunDir;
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

void main() {
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  vec2 inCells = (screen + u_shift) / u_cell;
  ivec2 here = clamp(ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0)), ivec2(0), textureSize(u_subClass, 0) - 1);
  int cls = int(texelFetch(u_subClass, here, 0).r * 255.0 + 0.5);
  if (cls >= ${MAX_CLASSES} || !u_roofed[cls]) discard;
  vec4 attr = texelFetch(u_subAttr, here, 0);
  int roof = int(attr.a * 255.0 + 0.5);
  // Grounds have no roof, and a hip's line stays clear.
  if (attr.r == 0.0 || roof == ${RoofCode.hipPos} || roof == ${RoofCode.hipNeg}) discard;
  ivec2 cell = ivec2(inCells);
  int raw = int(texelFetch(u_glyphs, cell, 0).b * 255.0 + 0.5);
  // A shop's awning hangs out over its wall (select.ts frontage): it keeps its own stripes.
  if (((raw >> ${WIND_SHIFT}) & 15) != 0) discard;
  // People on the roof and street hardware stay clear of it.
  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  if ((int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) != 0 ||
      (fixture.a > 0.0 && (int(fixture.g * 255.0 + 0.5) & 63) != ${FixturePart.shadow})) discard;

  float theta = attr.b * 3.14159265;
  vec2 ridge = vec2(cos(theta), sin(theta));
  vec2 down = roof == ${RoofCode.endPos} || roof == ${RoofCode.endNeg} ? ridge : vec2(-ridge.y, ridge.x);
  if (roof == ${RoofCode.sideNeg} || roof == ${RoofCode.endNeg}) down = -down;
  float lit = roof == ${RoofCode.none} ? 0.0 : roof == ${RoofCode.ridge} ? 1.0 : dot(down, u_sunDir);
  float worn = skyNoise(u_meterOrigin + inCells * u_meterStep, 1600, 41u) - 0.5;
  float level = clamp(0.5 + 0.36 * lit + 0.5 * worn, 0.0, 1.0);

  int paint = int(texelFetch(u_subId, here, 0).a * 255.0 + 0.5);
  vec3 color = paint > 0 ? u_roofs[min(paint, ${ROOF_PAINT_COUNT}) - 1] : u_colors[cls];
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
  o_color = vec4(color, u_strength);
}
`;
