/**
 * The city's lights from afar (drawings/glow.ts), over the characters of all that stands still. No
 * light is painted behind them: each character is darker or brighter, by how much light there is where
 * it stands. In a busy place nearly all of its roofs are lit, in a cool white downtown; in a quiet one,
 * a few, in amber, dim in the old neighborhoods and warm in an estate (lamplight.ts), and which go out first goes by a die of their own, so that a district goes dark roof by
 * roof. Streets keep their order, and water its color.
 */
import { Stuff } from '../../characters';
import { MAX_CLASSES } from '../../classes';
import { cutGlsl, ownGlsl } from '../../power/mark';
import { asVec3, drawingGlsl, letters } from '../drawings';
import { cellHashGlsl } from '../hash';
import { farLampGlsl, lampQuarterGlsl } from './lamplight';
import { FAR_INK } from './streets';

const NIGHT = {
  /** What is left of a color where no lamp reaches: of a roof's, what grows, and the ground; cooler. */
  roof: 0.26,
  plant: 0.34,
  ground: 0.5,
  water: 0.7,
  cool: [0.82, 0.92, 1.16],
  /** That of a street's lamps. */
  white: [1, 0.87, 0.6],
  /** How much of a lit roof's color is its own. */
  own: 0.3,
  /** How bright each kind of street is by its own lamps, from the least, and with none lit. */
  streets: [0.34, 0.72, 1],
  unlit: [0.26, 0.3, 0.34],
  /** From how much light on bare ground shows, and how many of its characters have some by then. */
  falls: 0.22,
  most: 0.8,
} as const;

export const glowFragment = () =>
  letters(/* glsl */ `${drawingGlsl}
uniform sampler2D u_ground;    // the picks of all that stands still
uniform sampler2D u_glow;      // how bright each place is, 0-1
uniform vec4 u_cells;          // canvas px to that: scale and offset
uniform bool u_blocks;
uniform float u_dark;          // 0-1: how far it is night, and how far away the city
uniform vec3 u_streets;        // how many of the lamps are lit in each kind of street, from the least
uniform int u_stuff[${MAX_CLASSES}];
uniform sampler2D u_light;     // the cells' lights, and which have no power (power/mark.ts)
uniform bool u_cut;
uniform vec4 u_figures[2];     // whom to leave as they are: the middle, and half as wide and high
${cellHashGlsl}
${lampQuarterGlsl}
${farLampGlsl}
const vec3 INKS[3] = vec3[3](${FAR_INK.map(asVec3).join(', ')});
const vec3 STREETS = ${asVec3(NIGHT.streets)}, UNLIT = ${asVec3(NIGHT.unlit)};
float peakOf(vec3 color) { return max(color.r, max(color.g, color.b)); }
// Which kind of street a character is a line of, or -1: they are drawn in colors of their own.
int streetOf(int code, vec3 hue) {
  int glyph = code - 128;
  if (glyph != '|' && glyph != '/' && glyph != '\\' && glyph != '-' && glyph != '_' && glyph != '"') return -1;
  for (int i = 0; i < 3; i++) if (distance(hue, INKS[i] / peakOf(INKS[i])) < 0.015) return i;
  return -1;
}
void main() {
  ivec2 at = ivec2(gl_FragCoord.xy);
  vec4 pick = texelFetch(u_ground, at, 0);
  o_pick = pick;
  vec2 mid = middle();
  vec4 seen = sceneAt(mid, 2.0);
  if (sparked(seen)) return;
  for (int i = 0; i < 2; i++) if (length((mid - u_figures[i].xy) / max(u_figures[i].zw, 0.001)) < 0.9) return;
  int code = int(pick.a * 255.0 + 0.5), stuff = u_stuff[classAt(mid)];
  // A block is all houses, also in the gaps between them (drawings/blocks.ts).
  if (u_blocks && code == 128 + '#') stuff = ${Stuff.roof};
  float glow = texture(u_glow, mid * u_cells.xy + u_cells.zw).r;
  float power = u_cut ? texelFetch(u_light, ivec2((mid + u_shift) / u_cell), 0).b : 0.0;
  bool cut = ${cutGlsl('power')};
  if (cut) glow = 0.0;
  // Whoever has a generator is all lit, with the dark around it (power/generators.ts).
  if (${ownGlsl('power')}) glow = 1.0;
  uint hash = cellHash(site() + ivec2(977, 311));
  float die = float(hash & 255u) / 255.0, other = float(hash >> 8u & 255u) / 255.0;
  int quarter = lampQuarter(mid, cellHash(site() + ivec2(-411, 97)));
  vec3 lamp = mix(QUIET[quarter], BUSY[quarter], smoothstep(0.15, 0.85, glow)), cool = ${asVec3(NIGHT.cool)};
  float peak = peakOf(pick.rgb);
  vec3 hue = pick.rgb / max(peak, 0.001), ink;
  int street = streetOf(code, hue);
  if (street < 0 && code < 128 && (stuff == ${Stuff.road} || stuff == ${Stuff.lane})) street = stuff == ${Stuff.road} ? 2 : 0;
  // From close up a street has its lamps' pools (drawings/streets.ts).
  if (street < 0 && (stuff == ${Stuff.road} || stuff == ${Stuff.lane})) return;
  // A lit window shines as ever.
  if (street < 0 && code == 128 + '"' && stuff != ${Stuff.tree} && stuff != ${Stuff.crop} && stuff != ${Stuff.grass}) return;
  if (street >= 0) {
    float lit = cut ? 0.0 : u_streets[street];
    float bright = mix(UNLIT[street], STREETS[street], lit);
    ink = mix(hue * cool, mix(hue, ${asVec3(NIGHT.white)}, 0.65), lit) * min(1.0, bright * (0.9 + 1.0 * glow));
  } else if (stuff == ${Stuff.roof}) {
    float lit = smoothstep(0.92 * die, 0.92 * die + 0.22, glow);
    float bright = min(1.0, mix(0.5, 1.25, glow) * (0.7 + 0.3 * other));
    ink = mix(pick.rgb * ${NIGHT.roof} * cool, mix(lamp, hue * peakOf(lamp), ${NIGHT.own}) * bright, lit);
    // Its light is its own, and not that of the scene under its strokes (stroked, in shaders/ascii.ts).
    if (lit * u_dark > 0.5) pick.a = float(code | 128) / 255.0;
  } else if (stuff == ${Stuff.water} || stuff == ${Stuff.bed}) {
    ink = pick.rgb * ${NIGHT.water};
  } else {
    bool plant = stuff == ${Stuff.tree} || stuff == ${Stuff.grass} || stuff == ${Stuff.crop} || stuff == ${Stuff.straw};
    ink = pick.rgb * (plant ? ${NIGHT.plant} * cool : ${NIGHT.ground} * cool) * (1.0 + glow) + pick.rgb * lamp * 0.4 * glow;
    float falls = (glow - ${NIGHT.falls}) / ${(1 - NIGHT.falls).toFixed(3)};
    if (!plant && code < 128 && other < u_dark && die < ${NIGHT.most} * falls) {
      o_pick = vec4(lamp * mix(0.4, 0.85, glow) * u_dark, float(die < 0.5 * (glow - 0.45) ? ':' : '.') / 255.0);
      return;
    }
  }
  o_pick = vec4(mix(pick.rgb, ink, u_dark), pick.a);
}
`);
