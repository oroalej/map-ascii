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
  /**
   * How fast its streaks go by, in characters a second, and within which m/s: cold air runs at 1 to 4,
   * which nobody would see from afar. One lasts so long, s.
   */
  speed: 0.9,
  pace: [2.2, 12],
  lasts: 36,
  /** How many characters wide the streaks are, from afar and close up; the widest have so many to the sky's wrap. */
  streaks: [5, 9],
  widest: 128,
  /** How much longer than wide, to either side, and how far they wind, m. */
  long: 1.8,
  winds: 90,
  /** How far they turn aside, radians. */
  sways: 1.1,
  /** The strokes it is drawn with: how long, in characters, and how many of them they slide on in a s. */
  stroke: 7,
  slides: [0.6, 1.3],
  /** How far the front is frayed, m. */
  front: 1500,
  /** How far its sides go past the valley's, m, on a night without much and on the foggiest. */
  wide: [0, 80],
  /** Over how many m it thickens from its edge to its middle, and how far that edge is frayed. */
  deep: 190,
  frayed: 170,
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
// How often noise of the streaks' width is halved from the widest, and how many of it go into the wrap.
float finenessOf(float part) {
  float wide = mix(${LIES.streaks.map(float).join(', ')}, u_close) * u_characters / part;
  return clamp(log2(${float(SKY.wrap / LIES.widest)} / wide), 0.0, 4.0);
}
int sizeOf(float part) { return ${LIES.widest} << int(finenessOf(part)); }
// Noise drawn out along a way.
float streak(vec2 at, vec2 way, int size, uint seed) {
  vec2 off = way * ${float(LIES.long)} * ${float(SKY.wrap)} / float(size);
  return (skyNoise(at - off, size, seed) + skyNoise(at, size, seed) + skyNoise(at + off, size, seed)) / 3.0;
}
// How thick the air is that goes by, 0-1. It goes along for a while, and another takes over before that
// has torn it, another each time: what is left of both together is stretched again, or the fog would pale each time.
float flowing(vec2 at, vec2 way) {
  at += vec2(-way.y, way.x) * ${float(LIES.winds)} * (skyNoise(at, ${cells(380)}, 27u) - 0.5);
  float level = finenessOf(1.0);
  int size = ${LIES.widest} << int(level);
  float finer = fract(level);
  float speed = clamp(${float(LIES.speed)} * u_characters, ${LIES.pace.map(float).join(', ')});
  float turn = u_time / ${float(LIES.lasts)}, sum = 0.0, spread = 0.0;
  for (int i = 0; i < 2; i++) {
    float round = floor(turn + 0.5 * float(i)), phase = fract(turn + 0.5 * float(i));
    float weight = 1.0 - abs(2.0 * phase - 1.0);
    vec2 from = at - way * speed * ${float(LIES.lasts)} * (phase - 0.5) + vec2(1733.0 * float(i) + 613.0 * round, 911.0 * round);
    float n = streak(from, way, size, 21u) - 0.5;
    if (finer > 0.0) n = mix(n, streak(from, way, 2 * size, 21u) - 0.5, finer);
    sum += n * weight;
    spread += weight * weight;
  }
  return 0.5 + sum / sqrt(spread * (1.0 - 2.0 * finer * (1.0 - finer)));
}
// Which strokes lie along a way: 0 level, 1 upright, 2 as a slash, 3 as a backslash. A character is
// higher than it is wide, which makes a slanted way look steeper: no matter, it is ground.
int leaning(vec2 way) {
  float up = abs(way.y), side = abs(way.x);
  return up < 0.5 * side ? 0 : side < 0.45 * up ? 1 : way.x * way.y > 0.0 ? 3 : 2;
}
// Which of them a character is in: its luck, 0-1. They slide on with the air, each row by its own pace.
float strokeAt(ivec2 at, vec2 way, int lean) {
  int row = lean == 0 ? at.y : lean == 1 ? at.x : lean == 3 ? at.x - at.y : at.x + at.y;
  float on = lean == 1 ? float(at.y) * sign(way.y) : float(at.x) * sign(way.x);
  uint own = cellHash(ivec2(row, 91));
  float pace = mix(${LIES.slides.map(float).join(', ')}, dieOf(own, 0u));
  int piece = int(floor((on - floor(u_time * pace)) / ${float(LIES.stroke)} + dieOf(own, 8u)));
  return float(cellHash(ivec2(piece, row + 4096)) & 255u) / 255.0;
}
int strokeOf(int lean, float luck, float thick) {
  if (lean == 0) return thick > 0.8 ? '=' : luck + 0.5 * thick > 0.75 ? '~' : '-';
  if (lean == 1) return luck < 0.6 ? '|' : luck < 0.8 ? '(' : ')';
  return luck < 0.12 ? '~' : lean == 3 ? '\\' : '/';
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
  float other = dieOf(hash, 8u);
  // Close up one sees the ground through it, and more of it where that has more to tell.
  if (other < u_close * (open == 3 ? 0.62 : 0.4)) discard;
  vec4 valley = textureLod(u_valleys, at / u_span, 0.0) * 255.0;
  float low = 1.0 - smoothstep(${LIES.plain.map(float).join(', ')}, textureLod(u_relief, at / u_span, 0.0).r * u_top);
  float thick = 0.0;
  vec2 way = vec2(1.0, 0.0);
  float behind = u_front - valley.y * ${float(FIELD.run)};
  // Not so far ahead of its front, which is most of a valley for half the night.
  if (u_amount > 0.0 && behind > ${float(-LIES.front - 100)} && valley.x > ${float(128 - Math.floor(FIELD.past / FIELD.edge))}) {
    way = normalize(valley.zw - 127.9);
    float fray = skyNoise(at, ${cells(300)}, 24u) - 0.5;
    float n = flowing(at, way) - 0.5;
    float inside = (valley.x - 128.0) * ${float(FIELD.edge)} + mix(${LIES.wide.map(float).join(', ')}, u_amount) + ${float(LIES.frayed)} * fray;
    float come = behind / ${float(LIES.front)} + 0.9 * fray + 1.2 * n;
    // The thickest of it comes to the sides, and all but its thinnest to the middle.
    float bed = clamp(inside / ${float(LIES.deep)}, 0.0, 1.0);
    thick = mix(-0.55, 0.5, bed * (2.0 - bed)) + 2.3 * n;
    // Behind its front it takes a while to come to that, and its nose is thick.
    thick += mix(-1.0, 0.0, clamp(3.0 * come, 0.0, 1.0)) + 0.25 * smoothstep(0.1, 0.35, come) * (1.0 - smoothstep(0.35, 1.0, come));
    // The picture of the valleys ends some way past their sides, and so does the fog, before that.
    thick -= 1.0 - smoothstep(${float(128 - FIELD.past / FIELD.edge)}, ${float(128 - FIELD.past / FIELD.edge + 15)}, valley.x);
    // Out in the plain it spreads, and is lost in what lies there.
    thick -= 0.55 * (1.0 - u_amount) + 0.12 * u_close + 0.9 * low;
  }
  bool plain = false;
  // Roofs and streets stay out of that.
  if (open < 2 && u_pool * u_afar * low > 0.0) {
    vec2 lying = (at - u_creep) * vec2(1.0, 2.0);
    float banks = mix(skyNoise(lying, ${cells(LIES.banks[0])}, 25u), skyNoise(lying, ${cells(LIES.banks[1])}, 26u), 0.4);
    // Thinner over a town.
    float pool = (banks - 1.0 + low - (open == 1 ? 0.0 : 0.09) - mix(0.75, 0.24, u_pool * u_afar)) / 0.36;
    if (pool > thick) { thick = pool; plain = true; }
  }
  if (thick <= 0.0) discard;
  float lit = u_shade > 0.0 ? 1.0 - clamp(overAt(at) / ${float(SHADOW.sun)} + 0.5, 0.0, 1.0) : 1.0;
  // The sun takes it, from its thin parts to its thick ones, and last where the mountain is in the way.
  thick -= u_burnt * mix(0.25, 1.3, lit);
  vec4 cleared = clearedAt(mid, other);
  thick += 0.5 * cleared.y * step(0.1, thick) - 1.6 * cleared.x;
  // Neighbours share their luck, so it lies in strokes.
  ivec2 here = site();
  int lean = 0;
  if (plain) way = vec2(1.0, 0.0);
  else {
    // It winds a little, or there would be a straight seam wherever a valley turns to the next stroke.
    float wind = ${float(LIES.sways)} * (skyNoise(at, sizeOf(0.5), 28u) - 0.5);
    way = way * cos(wind) + vec2(-way.y, way.x) * sin(wind);
    lean = leaning(way);
  }
  float luck = strokeAt(here, way, lean);
  thick += 0.3 * (luck - 0.5);
  // Where it is thin whole strokes of it are missing.
  if (!plain && luck > 0.3 + 1.1 * thick) discard;
  if (thick <= 0.0 || (lined && thick < 0.8)) discard;
  thick = min(thick, 1.1);
  int glyph = plain
    ? (thick < 0.2 ? '.' : thick < 0.5 ? '-' : thick < 0.9 ? '~' : '=')
    : thick < 0.14 ? '.' : strokeOf(lean, luck, thick);
  if (cleared.zw != vec2(0.0)) glyph = cleared.z > 0.0 ? '(' : ')';
  vec3 ink = mix(u_ink, u_sunlit, u_shade > 0.0 ? lit : 0.0);
  put(glyph, ink * mix(0.5, 1.2, thick), vec4(0.0));
}
`);
