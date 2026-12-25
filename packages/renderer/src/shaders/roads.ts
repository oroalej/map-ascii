/**
 * The streets' strips (roads.ts): every road record (raster/roads.ts) drawn into a screen-size
 * target, blended by MAX, so overlapping streets join into one outline with no seams. Red is how far
 * inside a street the pixel lies, green how close to the middle of a lane, where tires dry it first
 * (life/damp.ts), and alpha the street's rank and how worn its asphalt is, or how wide a dirt road is
 * (drawings/dirt.ts), which any paved street goes over. Blue is red again, but only for paved streets,
 * so where the two meet each knows its own edge. The streets' own characters are drawn from it
 * (drawings/streets.ts).
 */
import { DAMP, laneGlsl } from '../life/damp';
import { GRAY, STUFF_FROM } from '../pavement';
import { ROAD_CODE, RoadLine, RoadShape } from '../raster/road-records';
import { float } from './float';

export const ROAD_LOOK = {
  /** The strips' reach past a road's edge, CSS px: enough for the characters of its kerb. */
  outside: 10,
  /** Half of the distance scale's range lies within this of a road's far side, CSS px. */
  scale: 24,
  /** Least half width by rank, CSS px, where the real one is thinner. */
  least: [0.9, 1.4, 2, 2.6],
  /** Middle paint: dash and gap, m. */
  dash: [3, 4.5],
} as const;

/** Distance inside a road (device px, negative outside) as a 0-1 channel; finest at the edge. */
export const roadDistanceGlsl = /* glsl */ `
float packInside(float d) { d += u_outside; return d <= 0.0 ? 0.0 : d / (d + u_scale); }
float unpackInside(float r) { return r * u_scale / (1.0 - min(r, 0.998)) - u_outside; }
`;

/**
 * The rank of the street at a pixel, how worn it is there and whether it is of concrete, in one
 * channel, so that where streets cross MAX leaves all of the greater one: the rank is 0-3, or `patch`
 * for what a crew has laid or is due to dig up, which goes over any street. Asphalt has so many
 * `levels` of wear, and above it concrete so many `slabs`; plain gray is one of either.
 */
export const PAVED = { levels: 33, slabs: 15, patch: 4 } as const;
const CODES = PAVED.levels + PAVED.slabs;
/**
 * Under all of those, half the width of a dirt road, m: from the least on in so many steps, so that
 * most of them are drawn as wide as they are.
 */
export const DIRT_WIDTH = { least: 0.75, step: 0.25, codes: 10 } as const;
export const pavedGlsl = /* glsl */ `
// The wear is the byte of a record (pavement.ts \`wearByte\`).
float packPaved(int rank, float worn) {
  float slabs = step(${STUFF_FROM}.0, worn), wear = (worn - ${STUFF_FROM}.0 * slabs) / ${STUFF_FROM - 1}.0;
  float code = floor(wear * mix(${PAVED.levels - 1}.0, ${PAVED.slabs - 1}.0, slabs) + 0.5) + ${PAVED.levels}.0 * slabs;
  return (${DIRT_WIDTH.codes + 1}.0 + float(rank * ${CODES}) + code) / 255.0;
}
// Rank, -1 where there is no paved street; wear, 0-1; and 1 for concrete.
vec3 unpackPaved(float a) {
  int all = int(a * 255.0 + 0.5) - ${DIRT_WIDTH.codes + 1};
  if (all < 0) return vec3(-1.0, ${GRAY}, 0.0);
  int worn = all % ${CODES}, slab = worn - ${PAVED.levels};
  return vec3(all / ${CODES}, slab < 0 ? float(worn) / ${PAVED.levels - 1}.0 : float(slab) / ${PAVED.slabs - 1}.0, slab < 0 ? 0.0 : 1.0);
}
float packDirt(float half_) { return (1.0 + clamp(floor((half_ - ${float(DIRT_WIDTH.least)}) / ${float(DIRT_WIDTH.step)} + 0.5), 0.0, ${DIRT_WIDTH.codes - 1}.0)) / 255.0; }
float unpackDirt(float a) { return ${float(DIRT_WIDTH.least)} + ${float(DIRT_WIDTH.step)} * clamp(a * 255.0 - 1.0, 0.0, ${DIRT_WIDTH.codes - 1}.0); }
`;

export const roadStripVertex = /* glsl */ `#version 300 es
precision highp float;
precision highp int;
layout(location = 0) in vec4 a_ends;   // tile units
layout(location = 1) in vec3 a_shape;  // half width at each end in m, code
layout(location = 3) in float a_wear;  // how worn it is, and of what (pavement.ts \`wearByte\`)
uniform vec4 u_place;                  // tile units to device px: scale, offset
uniform vec2 u_size;
uniform float u_perMeter;              // device px
uniform vec4 u_least;
uniform float u_outside;
out vec2 v_at;                         // device px along the record and across it
flat out float v_length;
flat out vec2 v_half;
flat out ivec3 v_code;                 // shape, rank, and how many lanes the paint makes of all of it: -1 on dirt
flat out float v_wear;

void main() {
  int code = int(a_shape.z + 0.5);
  int shape = code & 7, rank = (code >> ${ROAD_CODE.rank}) & 3;
  // What is painted on a street has characters of its own.
  gl_Position = vec4(-9.0, -9.0, 0.0, 1.0);
  bool patch_ = shape == ${RoadShape.patch};
  if (shape > ${RoadShape.corner} && !patch_) return;
  vec2 a = a_ends.xy * u_place.xy + u_place.zw, b = a_ends.zw * u_place.xy + u_place.zw;
  float span = length(b - a);
  vec2 dir = span > 0.0 ? (b - a) / span : vec2(1.0, 0.0);
  vec2 wide = a_shape.xy * u_perMeter;
  if (shape == ${RoadShape.carriageway}) wide = max(wide, vec2(u_least[rank]));
  float across = max(wide.x, wide.y) + u_outside, past = across;
  // Cut straight at its ends and sides, and no part of a street's outline.
  if (patch_) across = wide.x, past = 0.0;
  if (shape == ${RoadShape.corner}) {
    // It reaches past its own point into the street, for the distance to follow its arc.
    past = max(u_outside, 1.5 * u_perMeter);
    float slope = wide.x / max(span, 1e-3);
    across = max(across, (span + past) * sqrt(max(0.0, 1.0 - slope * slope)));
  }
  vec2 q = vec2(gl_VertexID & 1, gl_VertexID >> 1);
  v_at = vec2(mix(-past, span + past, q.x), mix(-across, across, q.y));
  v_length = span;
  v_half = wide;
  int line = (code >> ${ROAD_CODE.line}) & 3, lanes = ((code >> ${ROAD_CODE.lanes}) & 7) + 1;
  v_code = ivec3(shape, patch_ ? ${PAVED.patch} : rank, line == ${RoadLine.dirt} ? -1 : line == ${RoadLine.none} ? 0 : line == ${RoadLine.solid} ? 2 * lanes : lanes);
  v_wear = floor(a_wear * 255.0 + 0.5);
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
flat in ivec3 v_code;
flat in float v_wear;
uniform float u_perMeter;
uniform float u_outside;
uniform float u_scale;
out vec4 o_road;
${roadDistanceGlsl}${laneGlsl}${pavedGlsl}

void main() {
  if (v_code.x == ${RoadShape.patch}) {
    // Under the water that lies on its street.
    o_road = vec4(0.0, 0.0, 0.0, packPaved(${PAVED.patch}, v_wear));
    return;
  }
  float x = v_at.x, y = abs(v_at.y), d = -1e4, lane = 0.0;
  float wide = mix(v_half.x, v_half.y, clamp(x / max(v_length, 1e-3), 0.0, 1.0));
  if (v_code.x == ${RoadShape.carriageway}) {
    d = wide - length(vec2(x - clamp(x, 0.0, v_length), y));
    // Past its ends only as far as the wedge that a bend leaves open: MAX would draw rings there.
    if (v_code.z >= 0 && d > 0.0 && max(-x, x - v_length) < 0.5 * u_perMeter) lane = 1.0 - laneAway(y / u_perMeter, wide / u_perMeter, float(v_code.z)) / ${float(DAMP.reach)};
  } else {
    // The sector the arc covers, seen from its middle; beside it the streets' own edges are nearer.
    float slope = wide / v_length, flat_ = sqrt(max(0.0, 1.0 - slope * slope));
    float away = length(vec2(v_length - x, y));
    if (y * slope <= (v_length - x) * flat_ && away < v_length + 1.5 * u_perMeter) d = away - wide;
  }
  float inside = packInside(d);
  if (inside <= 0.0) discard;
  // The greater street's rank wins where two overlap; none in its margin.
  bool dirt = v_code.z < 0;
  o_road = vec4(inside, clamp(lane, 0.0, 1.0), dirt ? 0.0 : inside,
    dirt ? packDirt(v_code.x == ${RoadShape.carriageway} ? wide / u_perMeter : 0.0) : d > -1.0 ? packPaved(v_code.y, v_wear) : 0.0);
}
`;

/** What each class does to a shadow that falls on it (roads.ts `roadCovers`). */
export const RoadCover = {
  none: 0,
  /** A crown: hides it at each sub-cell sample of it. */
  over: 1,
  /** Hides it where it stands (a building's grounds don't). */
  standing: 2,
  /** A marker or street hardware: hides it in its whole cell. */
  cell: 3,
} as const;
