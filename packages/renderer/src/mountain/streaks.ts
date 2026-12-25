/**
 * Streaks of air that run down a mountain, for the fog of its valleys (valley-shader.ts) and the cloud
 * that spills over its ridge (pour-shader.ts): the sky's noise drawn out along the way they go, as wide
 * in characters at every zoom, and the strokes of characters that lie that way.
 */
import { SKY } from '../life/sky';
import { float } from '../shaders/float';

export type Streaks = {
  /** How fast they go by, in characters a second, and within which m/s; how long one lasts, s. */
  speed: number;
  pace: readonly [number, number];
  lasts: number;
  /** How many characters wide they are, from afar and close up; the widest have so many to the sky's wrap. */
  streaks: readonly [number, number];
  widest: number;
  /**
   * How many times their width they reach to either side, in how many looks at the noise (further
   * apart than some 1.8, one sees a streak as so many separate patches), and how far they wind, m.
   */
  long: number;
  looks: number;
  winds: number;
  /** How far the strokes turn aside, radians. */
  sways: number;
  /** How long those are, in characters, and how many of them they slide on in a s. */
  stroke: number;
  slides: readonly [number, number];
};

export const cells = (meters: number) => Math.round(SKY.wrap / meters);

/** Needs `cellHashGlsl`, `skyNoiseGlsl`, `dieOf`, `u_characters`, `u_close` and `u_time`, and to go through `letters`. */
export const streaksGlsl = (
  of: Streaks,
) => /* glsl */ `// How often noise of the streaks' width is halved from the widest, and how many of it go into the wrap.
float finenessOf(float part) {
  float wide = mix(${of.streaks.map(float).join(', ')}, u_close) * u_characters / part;
  return clamp(log2(${float(SKY.wrap / of.widest)} / wide), 0.0, 4.0);
}
int sizeOf(float part) { return ${of.widest} << int(finenessOf(part)); }
// Noise drawn out along a way.
float streak(vec2 at, vec2 way, int size, uint seed) {
  vec2 off = way * ${float((of.long / of.looks) * SKY.wrap)} / float(size);
  float sum = 0.0;
  for (int i = -${of.looks}; i <= ${of.looks}; i++) sum += skyNoise(at + off * float(i), size, seed);
  return sum / ${float(2 * of.looks + 1)};
}
// How thick the air is that goes by, 0-1. It goes along for a while, and another takes over before that
// has torn it, another each time: what is left of both together is stretched again, or the fog would pale each time.
float flowing(vec2 at, vec2 way) {
  at += vec2(-way.y, way.x) * ${float(of.winds)} * (skyNoise(at, ${cells(380)}, 27u) - 0.5);
  float level = finenessOf(1.0);
  int size = ${of.widest} << int(level);
  float finer = fract(level);
  float speed = clamp(${float(of.speed)} * u_characters, ${of.pace.map(float).join(', ')});
  float turn = u_time / ${float(of.lasts)}, sum = 0.0, spread = 0.0;
  for (int i = 0; i < 2; i++) {
    float round = floor(turn + 0.5 * float(i)), phase = fract(turn + 0.5 * float(i));
    float weight = 1.0 - abs(2.0 * phase - 1.0);
    vec2 from = at - way * speed * ${float(of.lasts)} * (phase - 0.5) + vec2(1733.0 * float(i) + 613.0 * round, 911.0 * round);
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
// The way with the bends that it takes on it, or there would be a straight seam wherever it turns to
// the next stroke.
vec2 swayed(vec2 at, vec2 way) {
  float wind = ${float(of.sways)} * (skyNoise(at, sizeOf(0.5), 28u) - 0.5);
  return way * cos(wind) + vec2(-way.y, way.x) * sin(wind);
}
// Which of them a character is in: its luck, 0-1. They slide on with the air, each row by its own pace.
float strokeAt(ivec2 at, vec2 way, int lean) {
  int row = lean == 0 ? at.y : lean == 1 ? at.x : lean == 3 ? at.x - at.y : at.x + at.y;
  float on = lean == 1 ? float(at.y) * sign(way.y) : float(at.x) * sign(way.x);
  uint own = cellHash(ivec2(row, 91));
  float pace = mix(${of.slides.map(float).join(', ')}, dieOf(own, 0u));
  int piece = int(floor((on - floor(u_time * pace)) / ${float(of.stroke)} + dieOf(own, 8u)));
  return float(cellHash(ivec2(piece, row + 4096)) & 255u) / 255.0;
}
`;
