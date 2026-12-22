/**
 * The road layer's lines (lines.ts): railway tracks under the ink, and the utility cables over it,
 * both from road records (raster/road-records.ts). One small program draws both, submitted on its
 * own after the streets' (optional-programs.ts). A record is a strip of `LINE_STEPS` pieces, so a
 * cable can hang in a curve and a coil can close.
 */
import { MAX_CLASSES } from '../classes';
import { SUB } from '../glyphs/select';
import { FixturePart } from '../life/fixtures';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { CellState } from '../picking';
import { RoadShape } from '../raster/road-records';
import { ambientGlsl } from './glyph';
import { RoadCover, roadDistanceGlsl } from './roads';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const LINE_STEPS = 12;

export const LINE_LOOK = {
  /** A cable's half width, m, and its least, CSS px; how much of what is under it shows. */
  cable: [0.03, 0.5],
  cableAlpha: 0.8,
  /** The dark either side of it that lifts it off the street: how far (CSS px) and how dark. */
  halo: [1.6, 0.3],
  /** From a track's middle to its rails, m, and a rail's half width, m and least CSS px. */
  gauge: 0.53,
  rail: [0.05, 0.45],
  /** Half a tie's length and depth, m, and its least depth, CSS px. */
  tie: [1.05, 0.12, 0.6],
  /** Ties are this far apart, m, or as many times twice that as keeps them this far on screen,
   * CSS px; the far line's gaps, the last. */
  pitch: [0.7, 4.5, 8],
  /** The bed's half width, m. */
  bed: 1.5,
  /** Between these scales, CSS px per meter, a dashed line parts into two rails on their ties. */
  close: [2.4, 3.6],
  /** That line's half width and half the gap between its dashes, CSS px. */
  far: [0.7, 1.1],
} as const;

export const lineVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;   // tile units
layout(location = 1) in vec3 a_shape;  // by shape (raster/road-records.ts), and code
layout(location = 2) in vec3 a_paint;  // m along the track; or when a cable shows, and close to
uniform vec4 u_place;                  // tile units to device px: scale, offset
uniform vec2 u_size;
uniform float u_perMeter;              // device px
uniform float u_dpr;
uniform float u_detail;                // 0-1: how many spans show all their cables
out vec2 v_at;                         // device px along the line and across it
flat out float v_length;
flat out vec3 v_shape;
flat out float v_along;

void main() {
  int shape = int(a_shape.z + 0.5) & 7;
  vec2 a = a_ends.xy * u_place.xy + u_place.zw, b = a_ends.zw * u_place.xy + u_place.zw;
  float span = length(b - a);
  vec2 dir = span > 0.0 ? (b - a) / span : vec2(1.0, 0.0);
  vec2 perp = vec2(-dir.y, dir.x);
  float t = float(gl_VertexID >> 1) / ${float(LINE_STEPS)}, side = float(gl_VertexID & 1) * 2.0 - 1.0;
  float wide = ${float(LINE_LOOK.halo[0] + 1)} * u_dpr;
  vec2 at = a + dir * span * t, out_ = perp;
  float x = span * t;
  if (shape == ${RoadShape.rail}) {
    // Past its ends as far as the joint of a bend reaches.
    wide = ${float(LINE_LOOK.bed)} * u_perMeter + 2.0 * u_dpr;
    x += (t * 2.0 - 1.0) * wide * max(abs(a_shape.x), abs(a_shape.y));
    at = a + dir * x;
  } else if (shape == ${RoadShape.cable}) {
    // A parabola through a_shape.x beside the middle.
    float hang = a_shape.x * u_perMeter * 4.0;
    at += perp * hang * t * (1.0 - t);
    out_ = normalize(perp * max(span, 1e-3) - dir * hang * (1.0 - 2.0 * t));
  } else {
    // A coil, a circle about its point.
    float turn = t * 6.2832;
    out_ = vec2(cos(turn), sin(turn));
    at = a + out_ * a_shape.x * u_perMeter;
  }
  v_at = vec2(x, side * wide);
  v_length = span;
  v_shape = a_shape;
  v_along = a_paint.x;
  // Far out a span is one cable; its several take over span by span.
  bool shown = shape == ${RoadShape.rail} || (a_paint.x < u_detail) == (a_paint.y > 0.5);
  vec2 p = shown ? (at + out_ * side * wide) / u_size : vec2(-9.0);
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

export const lineFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
in vec2 v_at;
flat in float v_length;
flat in vec3 v_shape;
flat in float v_along;
uniform float u_perMeter;
uniform float u_dpr;
uniform float u_height;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_labelShift;
uniform vec2 u_labelCell;
uniform int u_covers[${MAX_CLASSES}];
uniform vec3 u_cable;
uniform vec3 u_rail;
uniform vec3 u_accent;
uniform float u_strength;
uniform float u_lamps;         // 0-1: how far the streetlights are on
uniform float u_daylight;
uniform vec3 u_noonLift;
uniform float u_moon;
uniform float u_outside;
uniform float u_scale;
uniform sampler2D u_road;      // the streets' strips (shaders/roads.ts)
uniform sampler2D u_glyphs;
uniform sampler2D u_shade;
uniform sampler2D u_light;
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
uniform sampler2D u_overlay;
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
out vec4 o_color;              // premultiplied

const float cloudShade = 1.0;
${ambientGlsl}
${roadDistanceGlsl}
float covered(float d) { return clamp(d + 0.5, 0.0, 1.0); }

void main() {
  bool rail = (int(v_shape.z + 0.5) & 7) == ${RoadShape.rail};
  float x = v_at.x, y = abs(v_at.y);
  // Joints meet along the bend's own line, whole pixels to one side or the other.
  if (rail && (x < v_at.y * v_shape.x || x >= v_length - v_at.y * v_shape.y)) discard;
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  if (any(greaterThan(texelFetch(u_overlay, ivec2((screen + u_labelShift) / u_labelCell), 0).rg, vec2(0.0)))) discard;
  vec2 inCells = (screen + u_shift) / u_cell;
  ivec2 cell = ivec2(inCells);
  ivec2 subAt = ivec2(inCells * vec2(${SUB.cols}.0, ${SUB.rows}.0));
  int cover = u_covers[int(texelFetch(u_subClass, subAt, 0).r * 255.0 + 0.5)];
  if (cover == ${RoadCover.over} || (cover == ${RoadCover.standing} && texelFetch(u_subAttr, subAt, 0).r > 0.0)) discard;

  vec4 lit = textureLod(u_light, inCells / vec2(textureSize(u_light, 0)), 0.0);
  float px = u_perMeter / u_dpr, shade = 1.0;
  vec3 color = u_cable;
  float ink, dark = 0.0;               // the line's coverage, and the dark around or under it
  if (rail) {
    vec4 fixture = texelFetch(u_fixtures, cell, 0);
    vec4 g = texelFetch(u_glyphs, cell, 0);
    if (cover == ${RoadCover.cell} || (int(texelFetch(u_life, cell, 0).b * 255.0 + 0.5) & ${LIFE_AGENT_MASK}) != 0
      || (fixture.a > 0.0 && (int(fixture.g * 255.0 + 0.5) & 63) != ${FixturePart.shadow})) discard;
    shade = textureLod(u_shade, inCells / vec2(textureSize(u_shade, 0)), 0.0).r;
    float close = smoothstep(${LINE_LOOK.close.map(float).join(', ')}, px);
    // Ties keep a distance on screen; every other one comes in as they part.
    float level = log2(mix(${float(LINE_LOOK.pitch[2])}, ${float(LINE_LOOK.pitch[1])}, close) / (${float(LINE_LOOK.pitch[0])} * px)) + 1.0;
    float pitch = ${float(LINE_LOOK.pitch[0])} * exp2(max(floor(level), 0.0));
    float tie = (v_along + x / u_perMeter) / pitch;
    float odd = mod(floor(tie + 0.5), 2.0) * (level < 0.0 ? 0.0 : smoothstep(0.5, 1.0, fract(level)));
    float off = abs(fract(tie + 0.5) - 0.5) * pitch * u_perMeter;
    float far = covered(${float(LINE_LOOK.far[0])} * u_dpr - y) * (1.0 - (1.0 - odd) * covered(${float(LINE_LOOK.far[1])} * u_dpr - off));
    ink = max(far * (1.0 - close), close * covered(max(${float(LINE_LOOK.rail[0])} * u_perMeter, ${float(LINE_LOOK.rail[1])} * u_dpr) - abs(y - ${float(LINE_LOOK.gauge)} * u_perMeter)));
    // Over a street the rails lie flush in it, with neither ties nor bed.
    float open = 1.0 - covered(unpackInside(texelFetch(u_road, ivec2(gl_FragCoord.xy), 0).r));
    float ties = covered(max(${float(LINE_LOOK.tie[1])} * u_perMeter, ${float(LINE_LOOK.tie[2])} * u_dpr) - off) * covered(${float(LINE_LOOK.tie[0])} * u_perMeter - y) * (1.0 - odd);
    float bed = 1.0 - smoothstep(${float(LINE_LOOK.bed * 0.7)}, ${float(LINE_LOOK.bed)}, y / u_perMeter);
    color = u_rail;
    dark = close * open * max(ties, 0.4 * bed);
    if ((int(g.b * 255.0 + 0.5) & 3) != ${CellState.none}) color = u_accent;
    // Under the rails, the ties' brown over the bed's stone.
    vec3 under = u_rail * mix(vec3(0.5, 0.46, 0.42), vec3(0.62, 0.5, 0.4), ties);
    color = mix(under, color, ink / max(ink + dark * (1.0 - ink), 1e-3));
    ink = ink + dark * (1.0 - ink);
    dark = 0.0;
  } else {
    ink = covered(max(${float(LINE_LOOK.cable[0])} * u_perMeter, ${float(LINE_LOOK.cable[1])} * u_dpr) - y) * ${float(LINE_LOOK.cableAlpha)};
    dark = ${float(LINE_LOOK.halo[1])} * (1.0 - smoothstep(0.0, ${float(LINE_LOOK.halo[0])} * u_dpr, y));
  }
  float pool = lit.a > 0.5 ? lit.r * u_lamps : 0.0;
  color = daylit(color) * shade + color * vec3(1.0, 0.78, 0.45) * pool * 0.7;
  o_color = vec4(min(color, vec3(1.0)) * ink, ink + dark * (1.0 - ink)) * u_strength;
}
`;
