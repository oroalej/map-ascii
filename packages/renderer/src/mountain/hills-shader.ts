/**
 * The light on the slopes (hills.ts), one fragment to a character, over the characters of all that
 * stands still. On a black ground a darker color alone hardly shows, so from afar what grows there
 * also has heavier characters toward the light and thinner ones on the far side.
 */
import { MAX_CLASSES } from '../classes';
import { fogHueGlsl } from '../life/fog-hues';
import { asVec3, drawingGlsl, letter, letters } from '../shaders/drawings';
import { float } from '../shaders/float';
import { cellHashGlsl } from '../shaders/hash';
import { HILLS } from './hills';
import { SHADOW } from './horizon';
import { overGlsl } from './shadow-shader';

/** The woods from their darkest to their brightest, and the same for grass, crops and earth. */
const WOODS = '.:"%&@',
  PLANTS = '.,\'";vwW';
const INK = {
  /** What the light makes of a color, by day and from a low sun, and what is left of it on the far side. */
  sun: [1.7, 1.6, 1.1],
  gold: [2.1, 1.3, 0.55],
  dark: [0.34, 0.45, 0.68],
  /** The same for woods, which cover most of it: pale crowns in the light, and by the moon only silver. */
  crowns: [2.7, 1.8, 0.95],
  dusk: [3.2, 1.5, 0.5],
  moon: [1.5, 1.65, 1.75],
  hollow: [0.42, 0.6, 0.8],
  /** Streets and roofs lie level, so they have less of it. */
  built: 0.4,
  /** Close up there is more to read than slopes. */
  near: 0.55,
} as const;
/** How many characters up its row the light moves one, and down, and how far luck does. */
const MOVES = [2.4, 1.3, 0.8] as const;
/** What is left of it in the mountain's own shadow. */
const SHADED = 0.3;
/**
 * From afar the thick and thin patches of a wood would hide the slopes that it stands on: so much of
 * them goes where it is steep, to so many characters up its row, and from which rise to which, m to a m.
 */
const EVEN = { part: 0.7, rank: 2.3, steep: [0.06, 0.3] } as const;

/** Where in a row of characters one is, or -1. */
const rankOf = (row: string) =>
  [...row].map((glyph, i) => `glyph == ${letter(glyph)} ? ${i} : `).join('') + '-1';
const atRank = (row: string) =>
  [...row].slice(0, -1).map((glyph, i) => `rank <= ${i} ? ${letter(glyph)} : `).join('') +
  letter(row.at(-1)!); // prettier-ignore

export const hillFragment = () =>
  letters(/* glsl */ `${drawingGlsl}
${cellHashGlsl}
uniform vec2 u_corner;         // where the relief's north-west corner is, canvas px
uniform vec2 u_metersPerPx;
uniform vec2 u_span;           // how far it goes, m
uniform vec4 u_part;           // where in it the hills begin, and how far they go, m
uniform sampler2D u_picks;     // the characters under it
uniform sampler2D u_hills;     // hills.ts HillField
uniform vec2 u_way;            // the way to the light, longer the more of it there is
uniform float u_sky;           // how much more of the day's light a ridge has than a ravine
uniform float u_gold;          // 0-1: how gold that is
uniform float u_afar;          // 0-1: how much one looks at slopes, and not at what is on them
uniform int u_growing[${MAX_CLASSES}];
${overGlsl}${fogHueGlsl}
`) +
  /* glsl */ `
int woods(int glyph, float by, float even) {
  int rank = ${rankOf(WOODS)};
  if (rank < 0) return glyph;
  rank = int(floor(mix(float(rank), ${float(EVEN.rank)}, even) + by + 0.5));
  return ${atRank(WOODS)};
}
int plants(int glyph, float by) {
  int rank = ${rankOf(PLANTS)};
  if (rank < 0) return glyph;
  rank += int(floor(by + 0.5));
  return rank < 0 ? ${letter(' ')} : ${atRank(PLANTS)};
}
void main() {
  vec2 mid = middle();
  vec2 at = (mid - u_corner) * u_metersPerPx;
  vec2 on = (at - u_part.xy) / u_part.zw;
  if (on != clamp(on, 0.0, 1.0)) discard;
  vec3 lie = (textureLod(u_hills, on, 0.0).rgb * 255.0 - 128.0) / 127.0;
  vec2 rise = lie.xy * ${float(HILLS.steepest)};
  float light = -dot(rise, u_way) / sqrt(1.0 + dot(rise, rise)) * ${float(HILLS.gain)} + u_sky * lie.z;
  if (abs(light) < 0.03 || sparked(sceneAt(mid, 0.0))) discard;
  if (u_shade > 0.0) light *= 1.0 - ${float(1 - SHADED)} * u_shade * clamp(overAt(at) / ${float(SHADOW.sun)} + 0.5, 0.0, 1.0);
  light = clamp(light, -1.0, 1.0);
  vec4 pick = texelFetch(u_picks, ivec2(gl_FragCoord.xy), 0);
  // Fog lies over the slope, and has its own light.
  if (foggy(pick.rgb)) discard;
  int code = int(pick.a * 255.0 + 0.5), drawn = code & 128, glyph = code - drawn;
  int kind = u_growing[classAt(mid)];
  if (kind > 0 && u_afar > 0.0) {
    float die = float(cellHash(site() + ivec2(53, 19)) & 255u) / 255.0;
    float by = u_afar * light * (light > 0.0 ? ${float(MOVES[0])} : ${float(MOVES[1])}) + ${float(MOVES[2])} * (die - 0.5) * min(1.0, 3.0 * abs(light));
    float even = ${float(EVEN.part)} * u_afar * smoothstep(${float(EVEN.steep[0])}, ${float(EVEN.steep[1])}, length(rise));
    glyph = kind == 2 ? woods(glyph, by, even) : plants(glyph, by);
  }
  vec3 to = light > 0.0 ? mix(${asVec3(INK.sun)}, ${asVec3(INK.gold)}, u_gold) : ${asVec3(INK.dark)};
  if (kind == 2)
    to = light > 0.0
      ? mix(${asVec3(INK.moon)}, mix(${asVec3(INK.crowns)}, ${asVec3(INK.dusk)}, u_gold), clamp(u_sky / ${float(HILLS.sky)}, 0.0, 1.0))
      : ${asVec3(INK.hollow)};
  float strong = abs(light) * mix(${float(INK.near)}, 1.0, u_afar) * (kind > 0 ? 1.0 : ${float(INK.built)});
  o_pick = vec4(pick.rgb * mix(vec3(1.0), to, strong), float(glyph + drawn) / 255.0);
}
`;
