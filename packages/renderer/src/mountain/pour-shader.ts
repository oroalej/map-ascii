/**
 * The cloud that spills over a ridge (pour.ts), one fragment to a character: whole and bright at the
 * brim, in the characters of the clouds it comes from; then it draws out into tongues that slide down
 * the slope, first in strokes that lie the way they go and at last in loose dots, and is gone.
 */
import { trailGlsl } from '../life/mist';
import { skyNoiseGlsl } from '../life/sky';
import { drawingGlsl, letters } from '../shaders/drawings';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { SHADOW } from './horizon';
import { POUR } from './pour';
import { overGlsl } from './shadow-shader';
import { cells, streaksGlsl, type Streaks } from './streaks';

const FALLS = {
  /** Faster than the fog of the valleys, and still a slow waterfall: some 15 m/s would be a gale. */
  speed: 1.7,
  pace: [3, 60],
  lasts: 22,
  streaks: [3.4, 8],
  widest: 128,
  long: 3,
  looks: 2,
  winds: 140,
  sways: 0.8,
  stroke: 6,
  slides: [1.2, 2.2],
  /** The tongues: how wide, m, how fast they come and go, m/s of the noise, and how far down the least and the most of them reach. */
  tongues: 520,
  drifts: 5,
  reaches: [0.12, 1.4],
  /** It lies so high over the ground that the sun is over the ridge sooner, degrees. */
  above: 1.5,
  /** What is left of its light in the mountain's shadow. */
  shaded: 0.45,
} as const satisfies Streaks & Record<string, unknown>;

export const pourFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
${skyNoiseGlsl}
${trailGlsl}
uniform vec2 u_corner;         // where the relief's north-west corner is, canvas px
uniform vec2 u_metersPerPx;
uniform vec2 u_span;           // how far it goes, m
uniform sampler2D u_pour;      // pour.ts PourField
uniform float u_characters;    // how much ground a character covers, m
uniform float u_amount;        // 0-1
uniform float u_sill;          // from which height on a ridge has it, m
uniform float u_close;         // 0-1: how close up it is
uniform float u_share;         // 0-1: how many of its characters are drawn
uniform float u_time;
uniform vec3 u_sunward;        // light.ts CloudLight
uniform vec3 u_lit;
uniform vec3 u_dim;
${overGlsl}
float dieOf(uint hash, uint shift) { return float(hash >> shift & 255u) / 255.0; }
${streaksGlsl(FALLS)}void main() {
  vec2 mid = middle();
  vec2 at = (mid - u_corner) * u_metersPerPx;
  vec4 here = textureLod(u_pour, at / u_span, 0.0) * 255.0;
  float ridge = smoothstep(${float(-POUR.brim)}, ${float(POUR.brim)}, here.g * ${float(POUR.step)} - u_sill);
  if (ridge <= 0.0) discard;
  vec2 way = normalize(here.ba - 127.9);
  float tongue = skyNoise(at + vec2(0.0, u_time * ${float(FALLS.drifts)}), ${cells(FALLS.tongues)}, 41u);
  float reach = ${float(POUR.falls)} * u_amount * mix(${FALLS.reaches.map(float).join(', ')}, smoothstep(0.25, 0.75, tongue));
  // 0 at the brim, 1 where the last of it goes.
  float down = here.r * ${float(POUR.step)} / max(1.0, reach);
  if (down >= 1.25) discard;
  float n = 1.25 * (flowing(at, way) - 0.5);
  float thick = mix(1.2, -0.3, smoothstep(0.0, 1.0, down)) + 3.0 * n * mix(0.4, 1.0, min(1.0, 2.5 * down));
  thick -= 1.2 * (1.0 - ridge) + 0.8 * (1.0 - min(1.0, 3.0 * u_amount));
  uint hash = cellHash(site());
  float die = dieOf(hash, 0u), other = dieOf(hash, 8u);
  if (thick <= 0.0 || other >= u_share) discard;
  vec4 cleared = clearedAt(mid, die);
  thick += 0.4 * cleared.y - 1.8 * cleared.x;
  way = swayed(at, way);
  int lean = leaning(way);
  float luck = strokeAt(site(), way, lean);
  // Further down whole strokes of it are missing.
  thick += 0.35 * (luck - 0.5) * min(1.0, 2.0 * down);
  if (thick <= 0.0 || sparked(sceneAt(mid, 0.0))) discard;
  // What stands out of it has the light, and the hollows between lie dark: so one sees which way it runs.
  float light = 0.55 + 0.3 * dot(way, u_sunward.xy) + 2.6 * n + 0.25 * (1.0 - min(1.0, 1.5 * down)) + 0.1 * (die - 0.5);
  if (u_shade > 0.0) light *= 1.0 - ${float(1 - FALLS.shaded)} * u_shade * clamp((overAt(at) - ${float(FALLS.above)}) / ${float(SHADOW.sun)} + 0.5, 0.0, 1.0);
  int glyph;
  if (thick > 0.62) {
    glyph = light > 0.95 ? '@' : light > 0.78 ? '0' : light > 0.62 ? 'O' : light > 0.46 ? 'o' : light > 0.3 ? 'c' : lean == 0 ? '~' : lean == 1 ? ':' : lean == 3 ? '\\' : '/';
  } else if (thick > 0.16)
    glyph = lean == 0 ? (thick > 0.45 ? '=' : luck < 0.4 ? '~' : '-')
      : lean == 1 ? (thick > 0.45 && luck < 0.4 ? '!' : luck < 0.75 ? '|' : ':')
      : luck < 0.15 ? '~' : lean == 3 ? '\\' : '/';
  else glyph = die < 0.5 ? '.' : die < 0.75 ? ''' : ':';
  if (cleared.zw != vec2(0.0)) glyph = cleared.z > 0.0 ? '(' : ')';
  put(glyph, mix(u_dim, u_lit, clamp(light, 0.0, 1.0)) * mix(0.55, 1.0, min(1.0, 1.6 * thick)), vec4(0.0));
}
`);
