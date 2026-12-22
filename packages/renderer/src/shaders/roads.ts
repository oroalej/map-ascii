/**
 * The road layer (roads.ts): streets as smooth ribbons with kerbs, worn asphalt and paint, over
 * the finished cells and under the ink. Two programs, each cheap to compile and submitted on its
 * own (optional-programs.ts):
 *
 * - The strips draw every road record (raster/roads.ts) into a screen-size target, blended by MAX.
 *   Red is how far inside a road the pixel lies, so overlapping streets join into one outline with
 *   no seams; green is white paint, blue yellow paint, and alpha the street's rank.
 * - The composite turns that into kerbs, edge lines, asphalt and paint under the frame's own light.
 *   Inside a road it only darkens and paints what the glyph pass drew, so agents, their shadows,
 *   lamps and brake glow stay as they are.
 */
import { MAX_CLASSES } from '../classes';
import { EDGE_STATE, SUB } from '../glyphs/select';
import { GROUND_SHADOW, LIFE_GROUND_SHADOW } from '../life/config';
import { FixturePart } from '../life/fixtures';
import { BRAKE_COLOR, BRAKE_GLOW } from '../life/lamps';
import { LampState } from '../life/lights';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { LIFE_AGENT_MASK } from '../life/turn-signals';
import { CellState } from '../picking';
import { ROAD_CODE, ROAD_DESIGN, RoadLine, RoadShape } from '../raster/road-records';
import { ambientGlsl, cloudUniformsGlsl, lampSwitchGlsl } from './glyph';
import { cellHashGlsl } from './hash';

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

export const ROAD_LOOK = {
  /** The strips' reach past a road's edge, CSS px: enough to hide the cells of its line below. */
  outside: 10,
  /** Half of the distance scale's range lies within this of a road's far side, CSS px. */
  scale: 24,
  /** Least half width by rank, CSS px, where the real one is thinner. */
  least: [0.9, 1.4, 2, 2.6],
  /** Paint shows between these scales, CSS px per meter. */
  paint: [1.1, 2.1],
  /** Middle paint: half width, dash and gap, m. */
  line: 0.08,
  dash: [3, 4.5],
  /** A crosswalk's bars: from one to the next, and their share of it. */
  bar: [1, 0.5],
  /** A kerb's width in m, and its least and most in CSS px. */
  kerb: [0.28, 1.1, 3],
  /** The edge line: how far in from the kerb, m and least CSS px. */
  edge: [0.5, 2.4],
} as const;

/** Distance inside a road (device px, negative outside) as a 0-1 channel; finest at the edge. */
export const roadDistanceGlsl = /* glsl */ `
float packInside(float d) { d += u_outside; return d <= 0.0 ? 0.0 : d / (d + u_scale); }
float unpackInside(float r) { return r * u_scale / (1.0 - min(r, 0.998)) - u_outside; }
`;

export const roadStripVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;   // tile units
layout(location = 1) in vec3 a_shape;  // half width at each end in m, code
layout(location = 2) in vec3 a_paint;  // m: along the street, middle paint from and to
uniform vec4 u_place;                  // tile units to device px: scale, offset
uniform vec2 u_size;
uniform float u_perMeter;              // device px
uniform vec4 u_least;
uniform float u_outside;
out vec2 v_at;                         // device px along the record and across it
flat out float v_length;
flat out vec2 v_half;
flat out int v_code;
flat out vec3 v_paint;

void main() {
  int code = int(a_shape.z + 0.5);
  int shape = code & 7;
  vec2 a = a_ends.xy * u_place.xy + u_place.zw, b = a_ends.zw * u_place.xy + u_place.zw;
  float span = length(b - a);
  vec2 dir = span > 0.0 ? (b - a) / span : vec2(1.0, 0.0);
  bool street = shape == ${RoadShape.carriageway};
  vec2 wide = a_shape.xy * u_perMeter;
  if (street) wide = max(wide, vec2(u_least[(code >> ${ROAD_CODE.rank}) & 3]));
  float across = max(wide.x, wide.y) + (shape <= ${RoadShape.corner} ? u_outside : 1.0);
  // A corner reaches past its own point into the street, for the edge line to follow its arc.
  float past = street ? across : shape == ${RoadShape.corner} ? max(u_outside, 1.5 * u_perMeter) : 1.0;
  if (shape == ${RoadShape.corner}) {
    float slope = wide.x / max(span, 1e-3);
    across = max(across, (span + past) * sqrt(max(0.0, 1.0 - slope * slope)));
  }
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  v_at = vec2(mix(-past, span + past, q.x), mix(-across, across, q.y));
  v_length = span;
  v_half = wide;
  v_code = code;
  v_paint = a_paint;
  vec2 p = (a + dir * v_at.x + vec2(-dir.y, dir.x) * v_at.y) / u_size;
  gl_Position = vec4(p.x * 2.0 - 1.0, 1.0 - p.y * 2.0, 0.0, 1.0);
}
`;

export const roadStripFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
in vec2 v_at;
flat in float v_length;
flat in vec2 v_half;
flat in int v_code;
flat in vec3 v_paint;
uniform float u_perMeter;
uniform float u_dpr;
uniform float u_outside;
uniform float u_scale;
out vec4 o_road;
${roadDistanceGlsl}

float covered(float d) { return clamp(d + 0.5, 0.0, 1.0); }

void main() {
  int shape = v_code & 7;
  int line = (v_code >> ${ROAD_CODE.line}) & 3;
  float x = v_at.x, y = abs(v_at.y);
  float d = -1e4, white = 0.0, yellow = 0.0;
  float wide = mix(v_half.x, v_half.y, clamp(x / max(v_length, 1e-3), 0.0, 1.0));
  if (shape == ${RoadShape.carriageway}) {
    d = wide - length(vec2(x - clamp(x, 0.0, v_length), y));
    vec2 paint = v_paint.yz * u_perMeter;
    if (line != ${RoadLine.none} && paint.y > paint.x) {
      float thick = max(${float(ROAD_LOOK.line)} * u_perMeter, 0.55 * u_dpr);
      float s = mod(v_paint.x + x / u_perMeter, ${float(ROAD_LOOK.dash[0] + ROAD_LOOK.dash[1])});
      float dash = covered((${float(ROAD_LOOK.dash[0] / 2)} - abs(s - ${float(ROAD_LOOK.dash[0] / 2)})) * u_perMeter);
      // The lanes' dashes lie to either side of the middle, or on it.
      float lane = line == ${RoadLine.lanes} ? wide / 3.0 : line == ${RoadLine.solid} ? wide * 0.5 : 0.0;
      bool lanes = line != ${RoadLine.solid} || wide > ${float(ROAD_DESIGN.edgedWidth * 0.7)} * u_perMeter;
      float along = covered(min(x - paint.x, paint.y - x) + thick);
      white = lanes ? covered(thick - abs(y - lane)) * dash * along : 0.0;
      // One yellow line from far out, two close to.
      float apart = thick * 1.8 * smoothstep(5.0, 7.0, u_perMeter / u_dpr);
      if (line == ${RoadLine.solid}) yellow = covered(thick - abs(y - apart)) * along;
    }
  } else if (shape == ${RoadShape.corner}) {
    // The sector the arc covers, seen from its middle; beside it the streets' own edges are nearer.
    float slope = wide / v_length, flat_ = sqrt(max(0.0, 1.0 - slope * slope));
    float away = length(vec2(v_length - x, y));
    if (y * slope <= (v_length - x) * flat_ && away < v_length + 1.5 * u_perMeter) d = away - wide;
  } else if (shape == ${RoadShape.crosswalk}) {
    float pitch = ${float(ROAD_LOOK.bar[0])} * u_perMeter;
    float bar = covered(pitch * ${float(ROAD_LOOK.bar[1] / 2)} - abs(fract(v_at.y / pitch) - 0.5) * pitch);
    white = mix(${float(ROAD_LOOK.bar[1])}, bar, smoothstep(1.0, 2.0, pitch)) * covered(min(x, v_length - x)) * covered(wide - y);
  } else {
    float reach = wide;
    if (shape == ${RoadShape.arrow}) {
      // A barbed head on a thin shaft.
      float left = v_length - x, head = v_length * 0.4;
      reach = left < head ? wide * left / head : wide * 0.17;
    }
    white = covered(min(x, v_length - x)) * covered(reach - y);
  }
  float inside = packInside(d);
  if (inside + white <= 0.0) discard;
  float shown = smoothstep(${float(ROAD_LOOK.paint[0])}, ${float(ROAD_LOOK.paint[1])}, u_perMeter / u_dpr);
  // Rank and edge line, so the greater street's win where two overlap; none in its margin.
  int rank = d > -1.0 ? 1 + (v_code >> ${ROAD_CODE.rank} & 3) * 2 + (v_code >> ${ROAD_CODE.edged}) : 0;
  o_road = vec4(inside, white * shown, yellow * shown, float(rank) / 8.0);
}
`;

/** What each class does to the road layer over it (roads.ts `roadCovers`). */
export const RoadCover = {
  none: 0,
  /** A crown: hides the road at each sub-cell sample of it. */
  over: 1,
  /** Hides it where it stands (a building's grounds don't). */
  standing: 2,
  /** A marker or street hardware: hides it in its whole cell. */
  cell: 3,
} as const;

export const roadFragment = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
precision highp sampler2D;
precision highp usampler2D;

uniform sampler2D u_road;      // the strips
uniform float u_outside;
uniform float u_scale;
uniform float u_perMeter;
uniform float u_dpr;
uniform float u_height;
uniform vec2 u_shift;
uniform vec2 u_cell;
uniform vec2 u_labelShift;
uniform vec2 u_labelCell;
uniform vec4 u_ground[${MAX_CLASSES}];  // each class's fill pigment, and its share
uniform int u_covers[${MAX_CLASSES}];
uniform ivec4 u_roadClass;     // a class by rank
uniform vec3 u_background;
uniform vec3 u_paint;
uniform vec3 u_yellow;
uniform vec3 u_kerb;
uniform vec3 u_accent;
uniform float u_lift;          // 0-1: far out, streets stand out from the ground by themselves
uniform float u_strength;
uniform float u_veil;
uniform sampler2D u_surface;   // characters, tone, ironwork and kerb paint (shaders/road-letters.ts)
uniform bool u_hasSurface;
uniform vec3 u_stuff[4];       // what a street is made of, by rank
uniform vec3 u_marks[4];       // its characters' color
uniform vec3 u_bands[2];       // a painted kerb's
uniform int u_columns;
uniform sampler2D u_atlas;
uniform sampler2D u_glyphs;
uniform sampler2D u_shade;
uniform sampler2D u_subClass;
uniform sampler2D u_subAttr;
uniform sampler2D u_overlay;
uniform sampler2D u_life;
uniform sampler2D u_fixtures;
uniform usampler2D u_crowdMask;
uniform bool u_hasCrowdMask;
uniform sampler2D u_light;
uniform float u_daylight;
uniform vec3 u_noonLift;
uniform float u_moon;
uniform float u_rain;
uniform float u_lampShow;
uniform float u_time;
uniform bool u_shimmer;
${cloudUniformsGlsl}
out vec4 o_color;              // blended: color + frame * alpha

float cloudShade = 1.0;
${cellHashGlsl}
${skyNoiseGlsl}
${lampSwitchGlsl}
${ambientGlsl}
${roadDistanceGlsl}

float covered(float d) { return clamp(d + 0.5, 0.0, 1.0); }
bool isRoad(int cls) { return cls == u_roadClass.y || cls == u_roadClass.z || cls == u_roadClass.w; }

void main() {
  vec4 road = texelFetch(u_road, ivec2(gl_FragCoord.xy), 0);
  if (road.r <= 0.0) discard;
  float d = unpackInside(road.r);
  // Out of the road, before anything can discard and leave the derivatives undefined.
  vec2 out_ = -vec2(dFdx(d), -dFdy(d));
  vec2 screen = vec2(gl_FragCoord.x, u_height - gl_FragCoord.y);
  vec2 grid = screen + u_shift;
  vec2 inCells = grid / u_cell;
  ivec2 cell = ivec2(inCells);
  ivec2 subs = ivec2(${SUB.cols}, ${SUB.rows});
  ivec2 subAt = ivec2(inCells * vec2(subs));
  vec4 g = texelFetch(u_glyphs, cell, 0);
  int cls = int(g.g * 255.0 + 0.5) & 63;
  int raw = int(g.b * 255.0 + 0.5);
  int sampled = int(texelFetch(u_subClass, subAt, 0).r * 255.0 + 0.5);
  float height = texelFetch(u_subAttr, subAt, 0).r;

  float kerb = clamp(${float(ROAD_LOOK.kerb[0])} * u_perMeter, ${float(ROAD_LOOK.kerb[1])} * u_dpr, ${float(ROAD_LOOK.kerb[2])} * u_dpr);
  float shape = covered(d + kerb);
  // Past the kerb, the cells' own street still shows in steps: draw the ground beside it there.
  bool verge = shape <= 0.0;
  bool whole = (raw & ${EDGE_STATE}) == 0 && isRoad(cls) && int(g.a * 255.0 + 0.5) == cls;
  int beside = sampled;
  if (verge && isRoad(sampled)) {
    ivec2 at = ivec2((grid + normalize(out_ + 1e-5) * u_cell * 1.2) / u_cell * vec2(subs));
    beside = int(texelFetch(u_subClass, clamp(at, ivec2(0), textureSize(u_subClass, 0) - 1), 0).r * 255.0 + 0.5);
  }
  int cover = u_covers[beside];
  bool gone = u_covers[cls] == ${RoadCover.cell} || cover == ${RoadCover.over} || (cover == ${RoadCover.standing} && height > 0.0)
    || (verge && (isRoad(beside) || !(whole || isRoad(sampled))));
  gone = gone || any(greaterThan(texelFetch(u_overlay, ivec2((screen + u_labelShift) / u_labelCell), 0).rg, vec2(0.0)));
  if (gone) discard;

  // One character per cell: the agent's or the hardware's, which keep the frame, or a shadow's,
  // which darkens it.
  vec4 life = texelFetch(u_life, cell, 0);
  vec4 fixture = texelFetch(u_fixtures, cell, 0);
  int lifeKind = int(life.b * 255.0 + 0.5) & ${LIFE_AGENT_MASK};
  int part = int(fixture.g * 255.0 + 0.5);
  bool agent = lifeKind != 0;
  bool hardware = fixture.a > 0.0 && (part & 63) != ${FixturePart.shadow};
  bool shadow = !agent && int(life.a * 255.0 + 0.5) == ${LIFE_GROUND_SHADOW};
  int code = int(life.g * 255.0 + 0.5);
  int glyph = hardware && !agent ? int(fixture.r * 255.0 + 0.5) + 256 * (part >> 6)
    : int(life.r * 255.0 + 0.5) + 256 * (code >> 6);
  ivec2 inCell = ivec2(grid - vec2(cell) * u_cell);
  float ink = texelFetch(u_atlas, ivec2(glyph % u_columns, glyph / u_columns) * ivec2(u_cell) + inCell, 0).r;
  float taken = agent || hardware ? smoothstep(0.0, 0.5, ink) : 0.0;
  if ((part & 63) == ${FixturePart.bunting} && hardware) taken = 1.0;
  if (u_hasCrowdMask && any(notEqual(texelFetch(u_crowdMask, ivec2(cell.x * 2, cell.y), 0) | texelFetch(u_crowdMask, ivec2(cell.x * 2 + 1, cell.y), 0), uvec4(0u)))) taken = 1.0;

  vec2 m = u_meterOrigin + inCells * u_meterStep;
  // Stains some 8 m across, finer wear of 2 m, and the clouds' two fields (life/sky.ts): one loop,
  // so the noise is compiled once.
  bool clouded = u_cloudDetail && u_daylight > 0.0 && u_cloudCover >= ${SKY.detailMin} && u_cloudCover < 1.0;
  vec4 fields = vec4(0.0);
  for (int i = 0; i < 4; i++) {
    if (i > 1 && !clouded) break;
    int size = i == 0 ? 950 : i == 1 ? 4300 : i == 2 ? ${SKY.coarseCells} : ${SKY.fineCells};
    uint seed = i < 2 ? uint(61 + i) : u_cloudSeed ^ (i == 2 ? ${SKY.coarsePurpose}u : ${SKY.finePurpose}u);
    fields = vec4(fields.yzw, skyNoise(i < 2 ? m : m - u_cloudOffset, size, seed));
  }
  // The newest is last, wherever the loop stopped.
  vec2 wear = clouded ? fields.xy : fields.zw;
  float cloud = clouded
    ? smoothstep(1.0 - u_cloudCover, 1.0 - u_cloudCover + ${SKY.softness}, fields.z * ${SKY.coarseWeight} + fields.w * ${SKY.fineWeight})
    : u_cloudCover >= 1.0 ? 1.0 : u_cloudDetail ? 0.0 : 0.5 * u_cloudCover;
  cloudShade = 1.0 - ${SKY.shadow} * u_daylight * cloud;
  float shade = textureLod(u_shade, inCells / vec2(textureSize(u_shade, 0)), 0.0).r;
  if (shadow && ink > 0.0) shade *= 1.0 - ${float(GROUND_SHADOW.dark)} * u_daylight;
  float pool = 0.0;
  bool brake = false;
  if (u_lampShow > 0.0 && u_daylight < 0.75) {
    vec4 light = texelFetch(u_light, cell, 0);
    if (light.a > 0.5) {
      int lamp = int(light.g * 255.0 + 0.5);
      brake = (lamp & 7) == ${LampState.beam} && (lamp >> 3) == ${BRAKE_GLOW.seed};
      int kind = lamp & 7;
      float on = kind == ${LampState.dead} ? 0.0 : kind == ${LampState.flicker} && u_shimmer ? lampStutter(lamp >> 3) : 1.0;
      float level = brake ? light.r : textureLod(u_light, inCells / vec2(textureSize(u_light, 0)), 0.0).r;
      pool = level * on * switchedOn(lamp) * u_lampShow;
    }
  }

  int rank = (int(road.a * 8.0 + 0.5) - 1) >> 1;
  bool lined = rank >= 0 && (int(road.a * 8.0 + 0.5) & 1) == 0;

  // The surface: the fill the glyph pass gives a street of this rank, lifted from far out.
  vec4 fill = u_ground[verge ? beside : u_roadClass[max(rank, 0)]];
  float share = verge ? fill.a : mix(fill.a, 0.3 + 0.05 * float(max(rank, 0)), u_lift);
  vec3 surface = mix(u_background * cloudShade, daylit(fill.rgb), share) * shade;
  // Grass takes less of a lamp than the street does, as in the cells (shaders/glyph.ts groundMask).
  vec3 glow = vec3(1.0, 0.78, 0.45) * pool * (verge ? 0.3 : 0.6) * (1.0 + 0.6 * u_rain);
  surface = brake ? mix(surface, vec3(${BRAKE_COLOR.night.map(float).join(', ')}), pool * 0.6) : surface + glow;

  float inside = d / u_perMeter;
  float close = 1.0 - u_lift;
  // Two worn wheel tracks to a lane, darker toward the gutter, and stains.
  float tracks = max(1.0 - abs(inside - 1.0) / 0.45, 1.0 - abs(inside - 2.5) / 0.45);
  float worn = 1.0 - close * (0.1 * max(tracks, 0.0) + 0.22 * smoothstep(0.42, 0.75, wear.x) * wear.y * 1.6 + 0.09 * wear.y);
  worn *= 1.0 - 0.38 * (1.0 - smoothstep(0.0, max(0.7 * u_perMeter, 2.0 * u_dpr), d));
  // The material in its own color, its slabs, patches and cracks, and its characters.
  vec4 top_ = u_hasSurface && !verge ? texelFetch(u_surface, ivec2(gl_FragCoord.xy), 0) : vec4(0.0, 0.5, 0.0, 0.0);
  float tone = clamp(top_.g * 2.0, 0.0, 2.0);
  int made = max(rank, 0);
  vec3 stuff = mix(u_stuff[made], vec3(0.4, 0.41, 0.42), top_.b);
  vec3 marks = u_marks[made] * (0.72 + 0.5 * wear.x);
  float written = top_.r * mix(0.85, 0.9, u_lift);
  vec3 dust = (daylit(stuff) * shade + stuff * glow) * (0.55 + 0.1 * u_lift) * tone * (1.0 - 0.35 * wear.x * wear.y);
  vec3 letters = (daylit(marks) * shade + marks * glow * 1.4) * (0.5 + 0.5 * tone);
  worn *= mix(1.0, min(tone, 1.0) * 0.8, u_hasSurface ? 1.0 : 0.0);

  // Paint: what the strips drew, and lines along the edges of the main streets.
  float inset = covered(d - max(0.3 * u_perMeter, 1.2 * u_dpr));
  float shown = smoothstep(${float(ROAD_LOOK.paint[0])}, ${float(ROAD_LOOK.paint[1])}, u_perMeter / u_dpr);
  float edge = lined ? covered(max(0.06 * u_perMeter, 0.45 * u_dpr) - abs(d - max(${float(ROAD_LOOK.edge[0])} * u_perMeter, ${float(ROAD_LOOK.edge[1])} * u_dpr))) * shown : 0.0;
  float white = max(road.g * inset, edge * 0.75);
  float flaked = (0.5 + 0.5 * smoothstep(0.75, 0.35, wear.y)) * (1.0 - u_veil);
  float painted = max(white, road.b * inset) * 0.72 * flaked;
  vec3 pigment = road.b > white ? u_yellow : u_paint;

  // The kerb, lit along its street side.
  float stone = verge ? 0.0 : 1.0 - covered(d);
  // Painted by turns where traffic passes, and chipped.
  bool banded = top_.a > 0.25;
  vec3 band = u_bands[top_.a > 0.75 ? 1 : 0];
  float cap = 0.62 + 0.3 * covered(d + kerb * 0.5) + 0.2 * (wear.y - 0.5);
  vec3 top = mix(pigment, mix(u_kerb, band, banded ? close * (0.55 + 0.45 * flaked) : 0.0) * cap, stone);
  // The road's characters press through its paint.
  top *= 1.0 - 0.4 * top_.r * (1.0 - stone);
  float topShare = mix(painted, mix(0.85, 0.6, u_lift), stone);
  vec3 lit = daylit(top) * shade + (top * 1.3 + 0.1) * glow;

  int state = raw & 3;
  if (state != ${CellState.none}) { lit = mix(lit, u_accent, 0.45); surface = mix(surface, u_accent, 0.12); }
  // The frame's own street stays under it all where the cell is street and nothing else.
  bool keeps = whole && !verge && stone <= 0.0 && u_lift <= 0.0;
  float body = verge ? 1.0 : worn * (1.0 - topShare) * (1.0 - written);
  vec3 add = verge ? surface : lit * topShare + letters * written * (1.0 - topShare) + (keeps ? dust : surface + dust) * body;
  // At the kerb's outer side it fades into the ground.
  float share_ = (verge ? 1.0 : shape) * (1.0 - taken) * u_strength;
  o_color = vec4(add * share_, 1.0 - share_ + (keeps ? body * share_ : 0.0));
}
`;
