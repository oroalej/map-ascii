/**
 * The dirt roads' dust on what grows beside them (life/dust.ts), and the rain that washes it off. It
 * lies on some of a tree's characters and not on others, by dice of their own that go with the tree,
 * so it neither moves nor flickers as the crown sways. Drops wash it off in streaks: each opens near
 * the trunk, and runs outward from there, muddy at first and then a fresh green.
 */
import { cellHash } from '../../glyphs/select';
import { DUST, RIM } from '../../life/dust';
import { treeDustGlsl } from '../../raster/tree-records';
import { SCENE } from '../../scene';
import { float } from '../float';
import { pavedGlsl, roadDistanceGlsl } from '../roads';
import { Grow } from '../trees';
import { dirtAtGlsl } from './dirt';

/** How the streaks run. */
export const STREAKS = {
  /** How many there are round a crown, and how many of those one tree may have more than another. */
  round: 11,
  more: 6,
  /** How many drops run one after the other on a crown's radius. */
  long: 1.1,
  /** What a character's turn is made of: when its drop falls, how far that has run by then, and itself. */
  drop: 0.6,
  runs: 0.24,
  own: 0.16,
  /** Between which of the sums of these it goes from the first to the last: few are near either end. */
  spread: [0.1, 0.9],
  /** How much of the whole a character takes to come clean, either side of its turn. */
  soft: 0.07,
} as const;

const fract = (n: number) => n - Math.floor(n);
/** GLSL's `smoothstep`. */
function eased([from, to]: readonly [number, number], at: number): number {
  const t = Math.min(1, Math.max(0, (at - from) / (to - from)));
  return t * t * (3 - 2 * t);
}
/**
 * When a character of a crown is washed, 0 for the first and 1 for the last. (x, y) is where it is
 * from the trunk, crown radii; `seed` is the tree's and `grain` its own, 0-1.
 */
export function washTurn(x: number, y: number, seed: number, grain: number): number {
  const { round, more, long, drop, runs, own, spread } = STREAKS;
  const far = Math.hypot(x, y);
  const count = round + (seed % more);
  const turn = (Math.atan2(y, x) / (2 * Math.PI) + 0.5) * count + 0.35 * Math.sin(5 * far + seed);
  const streak = ((Math.floor(turn) % count) + count) % count;
  const along = far * long + (cellHash(streak + 7, seed) & 255) / 255;
  const falls = (cellHash(streak + 31 * Math.floor(along), seed + 9) & 255) / 255;
  return eased(spread, drop * falls + runs * fract(along) + own * grain);
}
/** How much of its dust it still has where so much is left on the tree, 0-1. */
export function dustOn(left: number, turn: number): number {
  const { soft } = STREAKS;
  return eased([1 - turn - soft, 1 - turn + soft], left * (1 + 2 * soft) - soft);
}

/** What is left of the dust at a place (drawings/dust.ts `dustUniforms`). */
export const dustGlsl = /* glsl */ `
uniform vec3 u_dust;           // 0-1: how much lies beside a dirt road, how much the season has, and how wet it is
uniform int u_washedCount;     // where a little cloud has rained: canvas px, and how clean that is
uniform vec4 u_washed[${DUST.washed}];
uniform float u_washedWet[${DUST.washed}];
// The dust there, and how wet it is.
vec2 dustLeft(vec2 at) {
  vec2 left = vec2(u_dust.x, u_dust.z);
  for (int i = 0; i < u_washedCount; i++) {
    vec2 away = (at - u_washed[i].xy) / u_washed[i].z;
    float inside = clamp((1.0 - dot(away, away)) * ${float(RIM)}, 0.0, 1.0);
    left = vec2(left.x * (1.0 - inside * u_washed[i].w), max(left.y, inside * u_washedWet[i]));
  }
  return left;
}
// How much of its dust a character still has whose turn to be washed is then: 0 the first, 1 the last.
float dustOn(float left, float turn) {
  return smoothstep(1.0 - turn - ${float(STREAKS.soft)}, 1.0 - turn + ${float(STREAKS.soft)}, left * ${float(1 + 2 * STREAKS.soft)} - ${float(STREAKS.soft)});
}
`;

/**
 * How dusty a dirt road makes what no record tells of, by how far that is, as far as one is on the
 * screen. It needs `strip` and `unpackInside` (streets.ts `placeGlsl`) and `dirtAtGlsl` before it.
 */
export const dirtBesideGlsl = /* glsl */ `
float dirtBeside(vec2 at, float most) {
  float near = most;
  for (int i = 0; i < 25; i++) {
    float turn = float(i) * 0.7853982, away = i == 24 ? 0.0 : most * float(1 + i / 8) / 3.0;
    vec2 there = at + away * u_perMeter * vec2(cos(turn), sin(turn));
    vec4 road = strip(there);
    if (dirtOf(road, there) <= 0.0) continue;
    float inside = ${SCENE}.0 * unpackInside(road.r) / u_perMeter;
    // From there back to its edge.
    if (inside > 0.0 || i == 24) near = min(near, max(away - inside, 0.0));
  }
  return 1.0 - smoothstep(0.12, 1.0, near / most);
}
`;

/** The dust in the sun and by day; and how far from a dirt road it lies on what grows low, and on a wood, m. */
const INK = [0.82, 0.68, 0.5] as const;
const FAR = { low: 5, wood: 10 } as const;

/** For the trees' vertex shader: how dusty a tree's place makes it. */
export const crownDustVertex = /* glsl */ `
uniform vec3 u_dust;
uniform vec2 u_size;
uniform sampler2D u_road;
uniform bool u_hasRoad;                // whether the strips of the streets are there to read
uniform float u_outside;
uniform float u_scale;
flat out vec4 v_dust;                  // the color of dust in this light, and how much of it there can be, 0-1
${treeDustGlsl}
${roadDistanceGlsl}${pavedGlsl}
vec4 strip(vec2 at) {
  vec2 all = u_size * ${SCENE}.0;
  return textureLod(u_road, vec2(at.x, all.y - at.y) / all, 0.0);
}
${dirtAtGlsl}${dirtBesideGlsl}
vec4 dustyPlace(vec2 at, float stored, vec3 day) {
  if (u_dust.y <= 0.0 || (u_grow != ${Grow.mapped} && !u_hasRoad)) return vec4(0.0);
  float most = u_grow == ${Grow.mapped} ? treeDust(stored) : dirtBeside(at, u_grow == ${Grow.woods} ? ${float(FAR.wood)} : ${float(FAR.low)});
  return vec4(vec3(${INK.join()}) * day, most);
}
`;

/** For their fragment shader: a character of a crown with its dust, and washed. */
export const crownDustFragment = /* glsl */ `
flat in vec4 v_dust;
${dustGlsl}
float washTurn(vec2 p, int seed, float grain) {
  float far = length(p);
  int count = ${STREAKS.round} + seed % ${STREAKS.more};
  float turn = ((p.x == 0.0 && p.y == 0.0 ? 0.0 : atan(p.y, p.x)) / 6.2831853 + 0.5) * float(count) + 0.35 * sin(5.0 * far + float(seed));
  int streak = (int(floor(turn)) + count) % count;
  float along = far * ${float(STREAKS.long)} + float(cellHash(ivec2(streak + 7, seed)) & 255u) / 255.0;
  float falls = float(cellHash(ivec2(streak + 31 * int(along), seed + 9)) & 255u) / 255.0;
  return smoothstep(${STREAKS.spread.map(float).join()}, ${float(STREAKS.drop)} * falls + ${float(STREAKS.runs)} * fract(along) + ${float(STREAKS.own)} * grain);
}
// at: where it is, canvas px, but for its sway; p: the same from the trunk, radii; holds: how much of
// the dust stays on it, less on a flower than on a leaf.
vec3 dusted(vec3 color, vec2 at, vec2 p, int seed, int tone, float grain, float holds) {
  vec2 left = dustLeft(at);
  float on = dustOn(left.x * v_dust.a, washTurn(p, seed, grain)), wet = left.y * u_dust.y * v_dust.a;
  // It lies on top of the leaves, so most of it is on those in the sun.
  float coat = on * holds * (tone == 0 ? 0.6 : tone == 1 ? 0.8 : 0.92);
  color = mix(color, v_dust.rgb * (tone == 0 ? 0.34 : tone == 1 ? 0.5 : 0.68) * (0.82 + 0.3 * grain), coat);
  // Where the water runs it is mud for a moment, and then the greenest leaf, while it is wet.
  color *= 1.0 - 1.8 * wet * on * (1.0 - on);
  return mix(color, color * vec3(0.78, 1.14, 0.84), wet * (1.0 - on) * holds);
}
`;

/** For the ground's shader, after `dustGlsl` and `dirtAtGlsl`: the weeds and the grass beside a dirt road. */
export const weedDustGlsl = /* glsl */ `
${dirtBesideGlsl}
vec3 dustyWeed(vec3 ink, vec2 at, float turn, float tone) {
  float most = u_dust.y > 0.0 ? dirtBeside(at, ${float(FAR.low)}) : 0.0;
  if (most <= 0.0) return ink;
  vec2 left = dustLeft(at);
  float on = dustOn(left.x * most, turn);
  ink = mix(ink, quiet(vec3(${INK.map((part) => 0.7 * part)
    .map((part) => part.toFixed(3))
    .join()}), 6.0) * tone, 0.8 * on);
  return mix(ink, ink * vec3(0.78, 1.16, 0.84), left.y * u_dust.y * most * (1.0 - on));
}
`;
