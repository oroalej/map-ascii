/**
 * The fog that slides down the valleys (valley-fog.ts), one fragment to a character: long streaks that
 * go the way of the valley and are drawn with strokes that lie that way, thick along its bed and frayed
 * at the sides, behind a front that comes down it. From afar it is also what has gathered in the plain,
 * where the fields' own fog (drawings/fog.ts) no longer draws.
 */
import { MAX_CLASSES } from '../classes';
import { trailGlsl } from '../life/mist';
import { SKY, skyNoiseGlsl } from '../life/sky';
import { drawingGlsl, letters } from '../shaders/drawings';
import { cellHashGlsl } from '../shaders/hash';
import { SHADOW } from './horizon';
import { overGlsl } from './shadow-shader';
import { FIELD } from './valley-fog';

const cells = (meters: number) => Math.round(SKY.wrap / meters);
const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);

const LIES = {
  /** How fast its streaks go by, m/s: faster than the front, or nobody would see it; and how long one lasts, s. */
  speed: 9,
  lasts: 50,
  /** How wide the streaks are and how much longer, m; and the wisps that fray them, while those are wide enough to see. */
  streaks: 80,
  long: 130,
  wisps: 26,
  /** The strokes it is drawn with: how long, in characters, and how many of them they slide on in a s. */
  stroke: 7,
  slides: [0.7, 1.7],
  /** How far the front is frayed, m. */
  front: 1500,
  /** How far its sides go past the valley's, m, on a night without much and on the foggiest. */
  wide: [-10, 60],
  /** How far from its edge to where it is thickest, m, and how far its streaks fray that edge. */
  deep: 130,
  frayed: 230,
  /** The plain is below this, and what lies above that is none, m; its banks. */
  plain: [16, 34],
  banks: [430, 150],
} as const;

export const valleyFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
${skyNoiseGlsl}
${trailGlsl}
uniform vec2 u_corner;         // where the relief's north-west corner is, canvas px
uniform vec2 u_metersPerPx;
uniform vec2 u_span;           // how far it goes, m
uniform sampler2D u_relief;    // how high the ground lies, in 255ths of u_top
uniform float u_top;
uniform sampler2D u_valleys;   // valley-fog.ts ValleyField
uniform float u_characters;    // how much ground a character covers, m
uniform float u_amount;        // valley-fog.ts ValleyFlow
uniform float u_front;
uniform float u_pool;
uniform float u_burnt;
uniform float u_afar;          // 0-1: how much of what is in the plain is left to this
uniform float u_close;         // 0-1: how close up it is
uniform vec2 u_creep;          // how far that has crept, m
uniform float u_time;
uniform vec3 u_ink;
uniform vec3 u_sunlit;         // and where the first sun falls on it
uniform int u_open[${MAX_CLASSES}];  // 1: open ground; 2: a roof, 3: a street
${overGlsl}
float dieOf(uint hash, uint shift) { return float(hash >> shift & 255u) / 255.0; }
// Noise drawn out along a way.
float streak(vec2 at, vec2 way, int size, uint seed) {
  vec2 off = way * ${float(LIES.long)};
  return (skyNoise(at - off, size, seed) + skyNoise(at, size, seed) + skyNoise(at + off, size, seed)) / 3.0;
}
// It goes along with the air for a while, and another takes over before that has torn it.
float flowing(vec2 at, vec2 way) {
  float turn = u_time / ${float(LIES.lasts)}, sum = 0.0;
  for (int i = 0; i < 2; i++) {
    float phase = fract(turn + 0.5 * float(i));
    vec2 from = at - way * ${float(LIES.speed * LIES.lasts)} * (phase - 0.5) + float(i) * vec2(1733.0, 911.0);
    float n = streak(from, way, ${cells(LIES.streaks)}, 21u);
    float wisps = 1.0 - smoothstep(${float(LIES.wisps / 3)}, ${float(LIES.wisps)}, u_characters);
    if (wisps > 0.0) n = mix(n, streak(from, way * 0.5, ${cells(LIES.wisps)}, 22u), 0.4 * wisps);
    if (u_close > 0.0) n = mix(n, skyNoise(from, ${cells(9)}, 23u), 0.3 * u_close);
    sum += n * (1.0 - abs(2.0 * phase - 1.0));
  }
  return sum;
}
// Which of the strokes that lie along a way a character is in: its luck, 0-1. They slide on with the air,
// each row of them by its own pace.
float strokeAt(ivec2 at, vec2 way) {
  float up = abs(way.y), side = abs(way.x);
  bool steep = side < 0.45 * up, level = up < 0.45 * side;
  int row = level ? at.y : steep ? at.x : way.x * way.y > 0.0 ? at.x - at.y : at.x + at.y;
  float on = steep ? float(at.y) * sign(way.y) : float(at.x) * sign(way.x);
  uint own = cellHash(ivec2(row, 91));
  float pace = mix(${LIES.slides.map(float).join(', ')}, dieOf(own, 0u));
  int piece = int(floor((on - floor(u_time * pace)) / ${float(LIES.stroke)} + dieOf(own, 8u)));
  return float(cellHash(ivec2(piece, row + 4096)) & 255u) / 255.0;
}
// The stroke that lies along a way over the ground.
int along(vec2 way, float luck) {
  // A character is higher than it is wide, which makes a slanted way look steeper: no matter, it is ground.
  float up = abs(way.y), side = abs(way.x);
  if (up < 0.45 * side) return luck < 0.5 ? '-' : '~';
  if (side < 0.45 * up) return luck < 0.75 ? '|' : luck < 0.88 ? '(' : ')';
  return way.x * way.y > 0.0 ? '\\' : '/';
}
void main() {
  vec2 mid = middle();
  if (sparked(sceneAt(mid, 0.0))) discard;
  int open = u_open[classAt(mid)];
  // Close up the roofs stay out of it, and what is painted on the streets.
  if (u_close > 0.4 && open >= 2) discard;
  // From afar they show through all but its thickest.
  bool lined = open >= 2;
  vec2 at = (mid - u_corner) * u_metersPerPx;
  uint hash = cellHash(site());
  float die = dieOf(hash, 0u), other = dieOf(hash, 8u);
  vec4 valley = textureLod(u_valleys, at / u_span, 0.0) * 255.0;
  float low = 1.0 - smoothstep(${LIES.plain.map(float).join(', ')}, textureLod(u_relief, at / u_span, 0.0).r * u_top);
  float thick = 0.0;
  vec2 way = vec2(1.0, 0.0);
  if (u_amount > 0.0 && valley.x > ${float(128 - Math.floor(FIELD.past / FIELD.edge))}) {
    way = normalize(valley.zw - 127.9);
    float fray = skyNoise(at, ${cells(300)}, 24u) - 0.5;
    float n = clamp((flowing(at, way) - 0.33) / 0.34, 0.0, 1.0);
    float inside = (valley.x - 128.0) * ${float(FIELD.edge)} + mix(${LIES.wide.map(float).join(', ')}, u_amount) + 80.0 * fray + ${float(LIES.frayed)} * (n - 0.6) + 0.5 * min(u_characters, 60.0);
    float come = (u_front - valley.y * ${float(FIELD.run)}) / ${float(LIES.front)} + 0.9 * fray + 0.5 * (n - 0.5);
    if (inside > 0.0 && come > 0.0) {
      thick = (0.1 + 1.2 * n) * mix(0.35, 1.0, min(1.0, inside / ${float(LIES.deep)})) * min(1.0, come * 3.0);
      // The picture of the valleys ends some way past their sides, and so does the fog, before that.
      thick *= smoothstep(${float(128 - FIELD.past / FIELD.edge)}, ${float(128 - FIELD.past / FIELD.edge + 15)}, valley.x);
      thick -= 0.4 * (1.0 - u_amount) + 0.16 * u_close;
      // Its nose is the thickest.
      thick += 0.25 * smoothstep(0.1, 0.35, come) * (1.0 - smoothstep(0.35, 1.0, come));
      // Out in the plain it spreads, and is lost in what lies there.
      thick -= 0.9 * low;
    }
  }
  bool plain = false;
  if (u_pool * u_afar * low > 0.0) {
    vec2 lying = (at - u_creep) * vec2(1.0, 2.0);
    float banks = mix(skyNoise(lying, ${cells(LIES.banks[0])}, 25u), skyNoise(lying, ${cells(LIES.banks[1])}, 26u), 0.4);
    // Thinner over a town, whose roofs and streets stay out of it.
    float pool = (banks - 1.0 + low - (open == 1 ? 0.0 : 0.09) - mix(0.75, 0.24, u_pool * u_afar)) / 0.36;
    if (pool > thick && open < 2) { thick = pool; plain = true; }
  }
  if (thick <= 0.0) discard;
  float lit = u_shade > 0.0 ? 1.0 - clamp(overAt(at) / ${float(SHADOW.sun)} + 0.5, 0.0, 1.0) : 1.0;
  // The sun takes it, from its thin parts to its thick ones, and last where the mountain is in the way.
  thick -= u_burnt * mix(0.25, 1.3, lit);
  vec4 cleared = clearedAt(mid, other);
  thick += 0.5 * cleared.y * step(0.1, thick) - 1.6 * cleared.x;
  // Neighbours share their luck, so it lies in strokes.
  ivec2 here = site();
  float luck = strokeAt(here, plain ? vec2(1.0, 0.0) : way);
  thick += 0.3 * (luck - 0.5);
  // Where it is thin whole strokes of it are missing.
  if (!plain && luck > 0.3 + 1.1 * thick) discard;
  // Close up one sees the ground through it, and more of it where that has more to tell.
  if (thick <= 0.0 || other < u_close * (open == 3 ? 0.62 : 0.4)) discard;
  if (lined && thick < 0.8) discard;
  thick = min(thick, 1.1);
  int glyph = plain
    ? (thick < 0.2 ? '.' : thick < 0.5 ? '-' : thick < 0.9 ? '~' : '=')
    : thick < 0.14 ? '.' : thick < 0.66 ? along(way, luck) : thick < 0.85 ? '~' : '=';
  if (cleared.zw != vec2(0.0)) glyph = cleared.z > 0.0 ? '(' : ')';
  vec3 ink = mix(u_ink, u_sunlit, u_shade > 0.0 ? lit : 0.0);
  put(glyph, ink * mix(0.5, 1.2, thick), vec4(0.0));
}
`);
