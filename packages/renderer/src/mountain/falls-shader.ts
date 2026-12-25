/**
 * A waterfall seen from straight above, one fragment to a character: the water leaves its lip and
 * falls away from the eye, so what shows of it is a short bar, and the pool it lands in tells the rest.
 * Little water clings to the rock in threads, and sends slow rings over a still pool. Much of it leaps
 * clear of the rock, boils up white, tears the pool into streaks that run out with it, and wets the
 * rocks around; its mist drifts off over the trees, away from the cliff.
 */
import { drawingGlsl, letters } from '../shaders/drawings';
import { cellHashGlsl } from '../shaders/hash';

export const FallsLayer = { water: 0, mist: 1 } as const;
export type FallsPart = (typeof FallsLayer)[keyof typeof FallsLayer];

/**
 * Meters, with hardly any water and with the most: how far it leaps, half its width, and how far it
 * boils. By the time a fall of 12 m takes, 1.6 s, and what runs over such a lip in a flood.
 */
const SHAPE = { leap: [0.9, 5], half: [0.4, 2.5], boil: [0.8, 5.6] } as const;
/** How far the mist goes, m, and in characters, so that it shows from further up. */
const MIST = { far: [5, 24], wide: 4, from: 0.45 } as const;
const vec = (pair: readonly number[]) => pair.map((n) => n.toFixed(2)).join(', ');

export const fallsFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
uniform int u_layer;
uniform vec2 u_lip;            // canvas px
uniform vec2 u_pool;           // its middle, and where the water leaves it, m east and south of the lip
uniform vec2 u_out;
uniform vec2 u_round;          // half its size, m
uniform float u_flow;          // 0-1: how much water comes down
uniform float u_mud;           // 0-1: how muddy it is
uniform float u_left;          // 0-1: how much of all this shows from so far up
uniform float u_time;
uniform vec2 u_wind;
uniform vec3 u_lit;            // white in the light there is, and in the shade
uniform vec3 u_dim;
float noise(vec2 at, int seed) {
  ivec2 i = ivec2(floor(at)) + seed;
  vec2 f = fract(at);
  f = f * f * (3.0 - 2.0 * f);
  vec4 h = cornerHash(ivec4(i.x, i.x + 1, i.x, i.x + 1) & 4095, ivec4(i.y, i.y, i.y + 1, i.y + 1) & 4095);
  return mix(mix(h.x, h.y, f.x), mix(h.z, h.w, f.x), f.y);
}
// Another one for each character so many times a second, not all at once.
float flicker(float times, int salt) {
  float own = float(cellHash(site()) & 255u) / 255.0;
  return float(cellHash(site() + ivec2(int(floor(u_time * times + own)) & 4095, salt)) >> 8 & 255u) / 255.0;
}
void main() {
  vec2 p = (middle() - u_lip) / u_perMeter, size = u_box / u_perMeter;
  vec2 dir = normalize(u_pool), side = vec2(-dir.y, dir.x);
  float die = float(cellHash(site()) & 255u) / 255.0;
  if (die >= u_left) discard;
  // Half a character along the way it falls, and across: nothing is too small to show.
  float tall = 0.5 * dot(abs(dir), size), thin = 0.5 * dot(abs(side), size);
  float leap = max(mix(${vec(SHAPE.leap)}, u_flow), tall), half_ = max(mix(${vec(SHAPE.half)}, pow(u_flow, 0.8)), thin);
  float burst = max(mix(${vec(SHAPE.boil)}, u_flow), thin);
  vec2 lands = dir * leap, from = p - lands;
  float r = length(from);
  vec3 white = mix(u_lit, u_lit * vec3(0.98, 0.86, 0.66), 0.45 * u_mud);
  if (u_layer == ${FallsLayer.mist}) {
    float much = smoothstep(${MIST.from}, 0.95, u_flow), far = max(mix(${vec(MIST.far)}, much), ${MIST.wide.toFixed(1)} * size.x);
    // It leans the way the water goes, and the wind has it. Puffs of it go by, with the fall in between.
    vec2 lean = normalize(u_out + 0.001) * 0.4 * far + u_wind * 0.25 * far;
    float near = length(from - lean * smoothstep(0.0, 1.0, r / far)) / far;
    vec2 goes = (p - (normalize(u_out + 0.001) + u_wind * 1.6) * u_time) / (0.2 * far);
    float puff = 0.65 * noise(goes, 5) + 0.35 * noise(2.6 * goes + 9.0, 6);
    float open = smoothstep(0.5, 1.4, r / burst);
    float thick = much * (1.0 - near * near) * smoothstep(0.42, 0.74, puff) * mix(0.25, 1.0, open)
      * smoothstep(-0.55 * far, 0.05 * far, dot(p, dir));
    if (near >= 1.0 || thick < 0.08 + 0.55 * die) discard;
    put(thick > 0.7 ? (die < 0.5 ? 'o' : 'c') : thick > 0.4 ? (die < 0.3 ? '~' : ':') : die < 0.25 ? '-' : '.',
      mix(u_dim, u_lit, 0.35 + 0.45 * thick), vec4(0.0));
    return;
  }
  // The curtain.
  float a = dot(p, dir), c = dot(p, side);
  if (a > -tall && a < leap && abs(c) < half_ * (0.85 + 0.15 * a / leap)) {
    float thread = noise(vec2(1.7 * c + 20.0, (a - 7.0 * u_time) / 2.4), 1);
    if (thread < 0.62 - 0.9 * u_flow) discard;
    int stroke = abs(dir.y) > 0.9 ? '|' : abs(dir.x) > 0.8 ? '=' : dir.x * dir.y > 0.0 ? '\\' : '/';
    put(thread > 0.45 || u_flow > 0.8 ? stroke : ':', mix(u_dim, white, min(1.0, 0.65 + 0.6 * thread)), vec4(0.0));
    return;
  }
  // The boil: it heaves, and is thickest where it lands.
  float swell = noise(1.1 * from - 1.3 * u_time * from / max(r, 0.5), 2);
  float foam = 1.0 - r / burst + 0.7 * (swell - 0.5);
  float now = flicker(5.0, 77);
  if (foam > 0.0 && r < 1.35 * burst) {
    int bubble = foam > 0.6 ? (now < 0.3 ? '@' : now < 0.6 ? '8' : now < 0.8 ? '0' : '%')
      : foam > 0.3 ? (now < 0.4 ? 'O' : now < 0.7 ? 'o' : '%') : now < 0.4 ? 'o' : now < 0.7 ? '*' : ':';
    put(bubble, mix(u_dim, white, min(1.0, 0.7 + 0.8 * foam)), vec4(0.0));
    return;
  }
  vec2 q = (p - u_pool) / u_round, way = u_out - u_pool;
  float down = clamp(dot(p - u_pool, way) / dot(way, way), 0.0, 1.0);
  bool pool = dot(q, q) < 1.0, wet = pool || length(p - u_pool - down * way) < 1.7 + thin;
  // Drops on the rocks, and on whatever is close by.
  if (u_flow > 0.3 && r < burst + 6.5 * u_flow && flicker(7.0, 5) < 0.3 * u_flow * (wet ? 0.4 : 1.0)) {
    put(now < 0.5 ? ''' : now < 0.8 ? '.' : '*', mix(u_dim, white, 0.8), vec4(0.0));
    return;
  }
  if (!wet) discard;
  // Foam that runs out with the water, in streaks along its way.
  vec2 along = normalize(mix(normalize(u_pool - lands), normalize(way), smoothstep(-0.2, 0.6, down)));
  float s = dot(from, along), streak = noise(vec2((s - (0.6 + 2.2 * u_flow) * u_time) / 3.5, 1.5 * dot(from, vec2(-along.y, along.x))), 3);
  if (s > 0.0 && streak > 1.02 - 0.62 * u_flow + 0.012 * s / max(u_flow, 0.1)) {
    put(streak > 0.75 ? '=' : '~', mix(u_dim, white, 0.75), vec4(0.0));
    return;
  }
  vec3 water = mix(vec3(0.3, 0.62, 0.85), vec3(0.95, 0.66, 0.38), step(die, 1.2 * u_mud)) * max(u_lit.g, 0.3);
  // Rings, from where it lands to the banks: slow, and lost in the chop of much water.
  float wave = fract(r / 1.9 - 0.45 * u_time);
  if (wave < 0.3 && u_flow < 0.62 && noise(vec2(r, 3.0 * atan(from.y, from.x)), 4) > 0.3 + 0.03 * r) {
    float lean = abs(from.x) / max(r, 0.01);
    put(lean > 0.8 ? (from.x > 0.0 ? ')' : '(') : lean < 0.45 ? (from.y > 0.0 ? '_' : '-') : from.x * from.y > 0.0 ? '/' : '\\',
      mix(water, u_lit, 0.35), vec4(0.0));
    return;
  }
  if (u_flow >= 0.62 && now < 0.35 * u_flow) { put('^', water, vec4(0.0)); return; }
  if (u_mud * 1.2 > die) { put(now < 0.6 ? '~' : '-', water, vec4(0.0)); return; }
  discard;
}
`);
