/**
 * The fog that slides down the valleys (valley-fog.ts), one fragment to a character: long streaks that
 * go the way of the valley and are drawn with strokes that lie that way, thick along its bed and frayed
 * at the sides, behind a front that comes down it. From afar it is also what has gathered in the plain,
 * where the fields' own fog (drawings/fog.ts) no longer draws.
 */
import { MAX_CLASSES } from '../classes';
import { trailGlsl } from '../life/mist';
import { skyNoiseGlsl } from '../life/sky';
import { drawingGlsl, letters } from '../shaders/drawings';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { SHADOW } from './horizon';
import { overGlsl } from './shadow-shader';
import { cells, streaksGlsl, type Streaks } from './streaks';
import { FIELD } from './valley-fog';

const LIES = {
  /** Cold air runs at 1 to 4 m/s, which nobody would see from afar. */
  speed: 0.9,
  pace: [2.2, 12],
  lasts: 36,
  streaks: [5, 9],
  widest: 128,
  long: 1.8,
  looks: 1,
  winds: 90,
  sways: 1.1,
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
} as const satisfies Streaks & Record<string, unknown>;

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
${streaksGlsl(LIES)}int strokeOf(int lean, float luck, float thick) {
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
    way = swayed(at, way);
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
