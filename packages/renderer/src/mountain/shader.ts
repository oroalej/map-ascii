/**
 * The clouds on a mountain in the map's own characters (billows.ts), one fragment to a character. Each
 * is lit from where the sun stands: a heap's bright side is dense with large characters, its far side
 * and its hollows thin and grey, and its rim one character wide and curled round it. Below them the
 * ground is darker where they shade it, and close up, down among them, only wisps go by. Rain falls on
 * the slopes in sheets, in the characters of the city's own.
 */
import { skyNoiseGlsl } from '../life/sky';
import { RAIN } from '../life/wind';
import { trailGlsl } from '../life/mist';
import { drawingGlsl, letters } from '../shaders/drawings';
import { cellHashGlsl } from '../shaders/hash';
import { billowsGlsl, HEAP, OPENED, PUFFS, SHAPE } from './billows';
import { SLOPES } from './rain';

/** What of the clouds is drawn, in the order it goes over the map. */
export const Layer = { shadow: 0, wisps: 1, tops: 2, rain: 3 } as const;
export type CloudLayer = (typeof Layer)[keyof typeof Layer];

/** Its characters from the dark side to the bright one, with the brightest twice. */
const RAMP = ':-~=coO0@@';

/** How the light falls on them. */
const LIGHT = {
  /** How bright they are in the shade, and how much the sun adds. */
  shade: 0.14,
  sun: 0.9,
  /** It wraps so far round to the side that is turned away from it, so that the puffs show there too. */
  wrap: 0.5,
  /** The hollows between the heaps lie so much darker than their tops, by how high both are. */
  hollow: 0.66,
  tops: [0.12, 0.8],
  /** How far luck goes, so that no two neighbours need to be alike. */
  luck: 0.08,
} as const;

/** The wisps close up: lattice cells to the sky's wrap, how flat they lie, and how thick they get. */
const WISPS = { cells: 330, flat: 1.7, from: 0.6, deep: 0.2, gaps: 0.12 } as const;

/**
 * The sheets the rain falls in: lattice cells to the sky's wrap, how fast they go by in the clouds'
 * pace, how much rain there is between them and in them, how gloomy the ground is there, and the
 * color of a drop. More of it than in a shower over the city, to be plain from so far up.
 */
const SHEETS = {
  cells: 12,
  fast: 22,
  hard: [0.35, 2.4],
  gloom: 0.6,
  drop: [0.66, 0.84, 1],
  /** How many characters long a drop is, and how much light the clouds behind it lose. */
  long: 4,
  veil: 0.35,
  /** How many of the drops are seen over the clouds they fall from, so that these keep their shape. */
  over: 0.85,
} as const;

const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const step = (glyph: string, i: number) =>
  i === RAMP.length - 1 ? `'${glyph}'` : `level < ${i + 1} ? '${glyph}' : `;

export const billowFragment = letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
${skyNoiseGlsl}
${trailGlsl}
uniform int u_layer;
uniform vec2 u_corner;         // where the relief's north-west corner is, canvas px
uniform vec2 u_metersPerPx;
uniform float u_characters;    // how much ground a character covers, m
uniform float u_near;          // how much of the tops is left as one comes down through them, 0-1
uniform vec3 u_sunward;        // the way to the light: east, south, up
uniform vec2 u_cast;           // how far from its shadow a cloud is, m
uniform float u_dark;          // how much of the ground's color a shadow takes, 0-1
uniform vec3 u_lit;            // their colors in the light, and in the shade
uniform vec3 u_dim;
uniform float u_pour;          // how hard it rains, 0-1, and from which height up, m
uniform float u_rainFoot;
uniform int u_drop;            // its character, how it slants, and the time, s
uniform float u_slant;
uniform float u_seconds;
${billowsGlsl}
float dieOf(uint hash, uint shift) { return float(hash >> shift & 255u) / 255.0; }
bool bare(vec2 at) {
  return heapAt(at, coverAt(at) * u_near, ${SHAPE}, u_characters).z < ${HEAP.from};
}
// How hard it rains on a place.
float rainAt(vec2 at) {
  if (u_pour <= 0.0) return 0.0;
  float high = textureLod(u_relief, at / u_span, 0.0).r * u_top;
  float falls = clamp((high - u_rainFoot) / ${float(SLOPES.over)}, 0.0, 1.0);
  if (falls <= 0.0) return 0.0;
  float sheet = smoothstep(0.35, 0.7, skyNoise(at - u_drift * ${float(SHEETS.fast)}, ${SHEETS.cells}, 12u));
  return u_pour * falls * mix(${SHEETS.hard.map(float).join(', ')}, sheet);
}
void main() {
  vec2 at = (middle() - u_corner) * u_metersPerPx;
  uint hash = cellHash(site());
  float dice = dieOf(hash, 0u), other = dieOf(hash, 8u);
  if (u_layer == ${Layer.rain}) {
    ivec2 here = site();
    int row = here.y % ${RAIN.wrap};
    uint column = cellHash(ivec2(here.x - int(floor(float(row) * u_slant * 0.5 + 0.5)), 7919));
    float along = float(row) - u_seconds * ${float(RAIN.speed)} + float(column & 1023u);
    if (mod(along, ${float(RAIN.spacing)}) >= ${float(SHEETS.long)}) discard;
    if (dieOf(column, 8u) >= ${float(RAIN.density)} * rainAt(at) * u_near) discard;
    if (dieOf(column, 16u) >= ${SHEETS.over} && !bare(at)) discard;
    put(u_drop, vec3(${SHEETS.drop.join(', ')}) * (0.85 + 0.15 * dice) * min(1.0, 1.4 * u_lit.z), vec4(0.0));
    return;
  }
  if (u_layer == ${Layer.shadow}) {
    vec2 from = at + u_cast;
    float over = heapAt(from, coverAt(from), 2, u_characters).z;
    // Its rim is ragged: a character there is in it, half or not yet, by a die of its own.
    float depth = clamp((over + 0.16 * (dice - 0.5) - ${HEAP.from}) / 0.12, 0.0, 1.0) * u_dark;
    depth = max(depth, ${float(SHEETS.gloom)} * u_dark * min(1.0, rainAt(at)));
    if (depth <= 0.0) discard;
    o_pick = vec4(mix(vec3(1.0), vec3(0.3, 0.36, 0.5), depth), 1.0);
    return;
  }
  float cover = coverAt(at);
  if (cover <= 0.0) discard;
  float fold = skyNoise(at - u_drift, 700, 77u);
  vec4 way = clearedAt(middle(), fold);
  if (u_layer == ${Layer.wisps}) {
    vec2 lying = (at - u_drift * 6.0) * vec2(1.0, ${float(WISPS.flat)});
    float wisp = mix(skyNoise(lying, ${WISPS.cells}, 5u), skyNoise(lying, ${WISPS.cells * 3}, 6u), 0.35);
    float thick = (wisp - ${WISPS.from}) / ${WISPS.deep} * cover * (1.0 - u_near) - way.x;
    if (thick <= 0.0 || other < ${WISPS.gaps}) discard;
    int stroke = thick < 0.3 ? (dice < 0.6 ? '-' : '~')
      : thick < 0.7 ? (dice < 0.5 ? '~' : dice < 0.8 ? '-' : '.')
      : dice < 0.4 ? '~' : dice < 0.7 ? 'c' : 'o';
    put(stroke, mix(u_dim, u_lit, 0.35 + 0.4 * thick), vec4(0.0));
    return;
  }
  cover = min(1.0, cover * u_near * (1.0 - way.x) * (1.0 + ${OPENED.pile} * way.y));
  vec3 heap = heapAt(at, cover, ${PUFFS.length}, u_characters);
  if (heap.z < ${HEAP.from} || sparked(sceneAt(middle(), 0.0))) discard;
  float light = max(0.0, (dot(normalize(vec3(heap.xy, 1.0)), u_sunward) + ${LIGHT.wrap}) / ${1 + LIGHT.wrap});
  float tall = smoothstep(${LIGHT.tops.join(', ')}, heap.z);
  light = (${LIGHT.shade} + ${LIGHT.sun} * light) * mix(${LIGHT.hollow}, 1.04, tall);
  light = clamp(light * (1.0 - ${SHEETS.veil} * min(1.0, rainAt(at))) + ${LIGHT.luck} * (dice - 0.5), 0.0, 1.0);
  int glyph = 0;
  if (heap.z < 0.6) {
    vec2 next = u_box * u_metersPerPx;
    bool west = bare(at - vec2(next.x, 0.0)), east = bare(at + vec2(next.x, 0.0));
    bool north = bare(at - vec2(0.0, next.y)), south = bare(at + vec2(0.0, next.y));
    if (west != east) glyph = north ? (west ? ',' : '.') : south ? (west ? '\`' : ''') : west ? '(' : ')';
    else if (north != south) glyph = north ? (dice < 0.5 ? '-' : dice < 0.8 ? '~' : '.') : (dice < 0.5 ? '-' : dice < 0.75 ? '~' : ''');
    else if (west && north) glyph = dice < 0.5 ? 'o' : '.';
  }
  if (glyph == 0 && way.zw != vec2(0.0))
    glyph = abs(way.z) >= abs(way.w) ? (way.z > 0.0 ? '(' : ')') : way.w > 0.0 ? '-' : ''';
  if (glyph != 0) light = max(light, 0.42);
  else {
    int level = int(light * ${float(RAMP.length)});
    glyph = ${[...RAMP].map(step).join('')};
  }
  put(glyph, mix(u_dim, u_lit, pow(light, 1.2)), vec4(0.0));
}
`);
