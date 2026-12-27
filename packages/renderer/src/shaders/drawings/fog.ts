/**
 * The dawn's fog (drawings/fog.ts): the characters of the river's mist (life/mist.ts) in larger and
 * slower banks, over the fields and the open ground between and beside them, and in town over the
 * streets and what lies beside those (life/street-fog.ts). It hides what grows low, and the grain of
 * a street, but not its kerbs and its paint; and never lies on a roof or the water, which has its
 * mist. The streetlights that are still on light it up.
 */
import { SEEN } from '../../life/light-sources';
import { LampState } from '../../life/lights';
import { FOG_BANKS, LOW, LOW_RING, mistGlsl } from '../../life/mist';
import { skyNoiseGlsl } from '../../life/sky';
import { asVec3, drawingGlsl, letters } from '../drawings';
import { float } from '../float';
import { lampSwitchGlsl } from '../glyph';
import { cellHashGlsl } from '../hash';
import { BAND, Ground, hungGlsl, placeGlsl } from './streets';

/** The ground that makes a place low, and the ground the fog lies on there. */
export const WET = [Ground.field, Ground.water, Ground.bed];
export const VEILED = [
  Ground.earth,
  Ground.grass,
  Ground.walk,
  Ground.yard,
  Ground.spot,
  Ground.field,
  Ground.bed,
];
/** What it lies on in town, whether or not there is low ground about. */
export const PAVED = [Ground.street, Ground.paving, Ground.parking, Ground.court, Ground.seat];
/** Below this thickness, what grows there still shows through. */
const THIN = 0.6;
/**
 * In town, where its banks have to stand out from streets full of characters: how much of its color
 * the thinnest has and the thickest, what is left of that beside the streets, where the roofs matter
 * more, and up to how thick some strokes of it are missing, on the streets and beside them: a few
 * even where it is thicker, or whole rows of it would look ruled.
 */
const TOWN = { ink: [0.6, 1.3], beside: 0.72, open: [0.35, 0.9] } as const;
/** How much of the fog's color the lines take that it leaves, where it is thick. */
const TINTED = 0.4;
/**
 * What a streetlight makes of it; how soon it does, which is farther out than of the street itself;
 * and how much more of it shows there, as if the ground were that much lower.
 */
const HALO = { color: [1, 0.72, 0.34], gain: 1.6, low: 0.4 } as const;
/**
 * And the ring round it: from how thick the fog is on, and where it is as large as it gets; how large,
 * of the way out to the rim of the lamp's light; and the one of dots farther out, of its size.
 */
const RING = { thick: [-0.05, 0.75], size: [0.2, 0.5], dots: 1.55 } as const;
/** Whether `made` is one of these, in GLSL. */
const among = (grounds: readonly number[], made: string) =>
  `((${grounds.reduce((bits, ground) => bits | (1 << ground), 0)} >> ${made}) & 1) == 1`;

export const fogFragment = letters(
  drawingGlsl +
    placeGlsl +
    hungGlsl +
    /* glsl */ `
uniform vec2 u_meterOrigin;    // the cells' corner on the ground, m, and a cell's size
uniform vec2 u_meterStep;
uniform bool u_afar;           // the streets are lines, which are drawn over it: none in town
uniform float u_share;         // how much of its thickness is the banks', and that in town
uniform float u_streetShare;
uniform float u_streetLow;     // how low the town counts now
uniform float u_reach;         // how far to look for low ground, canvas px
uniform sampler2D u_picks;     // the characters under it
uniform sampler2D u_light;     // the cells' lights
uniform float u_lampShow;
uniform float u_daylight;
uniform float u_lampDay;
uniform float u_time;
${cellHashGlsl}
${lampSwitchGlsl}
${skyNoiseGlsl}${mistGlsl(FOG_BANKS)}
float lowAt(vec2 at) {
  const vec2 ring[${LOW_RING.length}] = vec2[](${LOW_RING.map((to) => `vec2(${to.map((n) => n.toFixed(4)).join(', ')})`).join(', ')});
  float wet = 0.0;
  for (int i = 0; i < ${LOW_RING.length}; i++) {
    int made = madeAt(at + ring[i] * u_reach);
    if (${among(WET, 'made')}) wet++;
  }
  return min(wet / ${LOW.enough}.0, 1.0);
}
// Whether what is drawn here is a line to go by: a kerb, rails, or whatever is painted on a street.
bool lined(int glyph, vec3 ink, bool street) {
  if (glyph == ' ' || glyph == '.' || glyph == ':' || glyph == ',' || glyph == ''' || glyph == ';' || glyph == '~' || (!street && glyph == '+')) return false;
  float most = max(ink.r, max(ink.g, ink.b));
  return street || (most > 0.3 && min(ink.r, min(ink.g, ink.b)) > 0.7 * most);
}
// How much of a streetlight's light is in the fog here.
float haloAt(vec2 at) {
  if (lamps() * u_lampShow <= 0.0) return 0.0;
  vec2 cells = (at + u_shift) / u_cell;
  int lamp = int(texelFetch(u_light, ivec2(cells), 0).g * 255.0 + 0.5);
  if ((lamp & 7) == ${LampState.beam} || (lamp & 7) == ${LampState.dead}) return 0.0;
  float pool = textureLod(u_light, cells / vec2(textureSize(u_light, 0)), 0.0).r;
  return min(1.0, ${float(HALO.gain)} * pool * switchedOn(lamp) * u_lampShow);
}
// How far out from the nearest lamp's head it is here: 0 there, 1 at the rim of its light, by how much
// of that there still is (life/light-sources.ts \`groundLight\`, \`seenOf\`).
float outAt(vec2 cells) {
  float seen = textureLod(u_light, cells / vec2(textureSize(u_light, 0)), 0.0).r;
  return sqrt(max(pow(${float(SEEN.full / SEEN.from)}, 0.6667 * (1.0 - seen)) - 1.0, 0.0) / ${float((SEEN.full / SEEN.from) ** (2 / 3) - 1)});
}
// The ring round a lamp in fog so thick, where it goes through this character, or -1; and its ink.
vec3 ringInk;
int ringPart(vec2 at, float thick, float halo) {
  float full = smoothstep(${float(RING.thick[0])}, ${float(RING.thick[1])}, thick);
  if (halo <= 0.0 || full <= 0.0) return -1;
  vec2 cells = (at + u_shift) / u_cell;
  float away = outAt(cells);
  vec2 grows = vec2(outAt(cells + vec2(1.0, 0.0)) - outAt(cells - vec2(1.0, 0.0)), outAt(cells + vec2(0.0, 1.0)) - outAt(cells - vec2(0.0, 1.0))) / (2.0 * u_cell);
  float steep = length(grows);
  if (away >= 0.95 || steep < 0.0001) return -1;
  vec2 n = grows / steep;
  float size = mix(${float(RING.size[0])}, ${float(RING.size[1])}, full);
  int glyph = stroke((away - size) / steep, n);
  ringInk = ${asVec3(HALO.color)} * (0.7 + 0.35 * full);
  if (glyph >= 0) return glyph == '|' || (abs(n.x) > 0.8 && glyph != '-') ? (n.x < 0.0 ? '(' : ')') : glyph;
  // The one of dots is only there once it is thick.
  if (full < 0.45 || (site().x & 1) == 1 || stroke((away - ${float(RING.dots)} * size) / steep, n) < 0) return -1;
  ringInk *= 0.62;
  return abs(n.x) > 0.7 ? ':' : ''';
}
void main() {
  vec2 mid = middle();
  int made = madeAt(mid);
  bool paved = ${among(PAVED, 'made')};
  if (paved ? u_afar : !(${among(VEILED, 'made')})) discard;
  low = paved ? 0.0 : lowAt(mid);
  if (u_afar && low == 0.0) discard;
  // How much it is the town's, and not the fields'.
  float town = u_afar ? 0.0 : 1.0 - low;
  share = mix(u_share, u_streetShare, town);
  if (hung(mid) >= 0) discard;
  float halo = haloAt(mid);
  low = mix(low, u_streetLow, town) + ${float(HALO.low)} * halo;
  look(mid);
  ivec2 here = site();
  vec2 meters = u_meterOrigin + (mid + u_shift) / u_cell * u_meterStep;
  int ring = u_afar || u_mist <= 0.0 ? -1 : ringPart(mid, mistAt(meters), halo);
  if (ring >= 0) {
    put(ring, ringInk, seen);
    return;
  }
  int glyph = mistPart(here, mid, meters);
  if (glyph < 0) discard;
  float thick = min(misted, 1.0);
  vec3 ink = mix(mistInk(), shining(sunned(u_mistInk) * mix(${float(TOWN.ink[0])}, ${float(TOWN.ink[1])}, thick)) * (paved ? 1.0 : ${float(TOWN.beside)}), town);
  ink = mix(ink, ${asVec3(HALO.color)} * (0.7 + 0.4 * thick), halo);
  if (!u_afar) {
    vec4 was = texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0);
    int under = int(was.a * 255.0 + 0.5) & 127;
    bool street = made == ${Ground.street};
    // Black is the room between two bars, which a crossing has to keep.
    if (street && under == ' ' && was.rgb == vec3(0.0)) discard;
    // A street of a single band keeps every other row of it, or it would be lost.
    if (lined(under, was.rgb, street) || (street && (under == ':' || under == '.') && (here.y & 1) == 0 && u_box.x > ${float(BAND)} * u_perMeter)) {
      put(under, mix(was.rgb, ink, ${float(TINTED)} * thick), seen);
      return;
    }
  }
  // In town whole strokes of it are missing where it is thin; over a field every other character of
  // every other row, which is where its crops are (trees.ts).
  int piece = (here.x + int(cellHash(ivec2(here.y, 77)) & 7u)) >> 2;
  float room = float(cellHash(ivec2(piece, here.y + 8192)) & 255u) / 255.0;
  if (thick < room * town * mix(paved ? ${float(TOWN.open[0])} : ${float(TOWN.open[1])}, 1.0, smoothstep(0.75, 0.95, room))) discard;
  if (town < 1.0 && thick < ${float(THIN)} && ((here.x | here.y) & 1) == 0) discard;
  put(glyph, ink, seen);
}
`,
);
