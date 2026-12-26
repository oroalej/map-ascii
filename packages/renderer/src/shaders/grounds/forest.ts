/**
 * The ground of a forest that was planted on a dump (grounds/forest/), seen from straight above: a low
 * mound with a line every few meters up its side, whose sides toward the light are the bright ones;
 * grass on it that is dry and thin with red soil between where trees do badly, and a footpath. In the
 * years before, the bare soil that covers it, and before that the garbage.
 */
import { SHADOW } from '../../glyphs/select';
import { strawGlsl } from '../../life/year';
import { letters } from '../drawings';
import { float } from '../float';
import { litGlsl, sheetGlsl, startGlsl } from './sheet';
export { sheetVertex as forestVertex } from './sheet';

export const FOREST_LOOK = {
  /** Up to how much ground a character covers, m, there is any of it, and its lines. */
  far: 9,
  lines: 2.6,
  saplings: 3.4,
  /** Where the lines round the mound are, m from its edge. */
  steps: [2, 6.5, 11],
  /** How large the patches of bare soil and dry grass are, m. */
  patch: 7,
  sunny: 1.3,
  /** How much of the light it takes by night: by day it has to stand out from sunlit grass. */
  night: 0.65,
} as const;
const [FIRST, SECOND, THIRD] = FOREST_LOOK.steps.map(float);
const BITS = ['0.93, 0.93, 0.9', '0.42, 0.62, 0.92', '0.9, 0.36, 0.3', '0.95, 0.8, 0.34']; // prettier-ignore

export const forestFragment = letters(/* glsl */ `${sheetGlsl}${strawGlsl}
uniform vec4 u_rows;           // a place on the ground, m, and the way from the first of its rows to the last
uniform vec3 u_poor;           // how far that way the good ground goes, m; how bare it is with soil there, 0-1; and whether it is still a dump
uniform vec2 u_toward;         // the way to the light, a meter long
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is (drawings/shade.ts)
uniform float u_wet;           // 0-1: how wet the earth is
uniform float u_day;           // 0-1: how much of the day's light there is
const vec3 bits[${BITS.length}] = vec3[](${BITS.map((bit) => `vec3(${bit})`).join(', ')});
float corner(ivec2 at) { return float(cellHash(at + 900) & 255u) / 255.0; }
// Patches with soft edges, 0-1.
float patches(vec2 at) {
  vec2 cell = floor(at), t = smoothstep(0.0, 1.0, at - cell);
  ivec2 i = ivec2(cell);
  return mix(mix(corner(i), corner(i + ivec2(1, 0)), t.x), mix(corner(i + ivec2(0, 1)), corner(i + 1), t.x), t.y);
}
void main() {
${startGlsl}  uint edgy = cellHash(site() + 577);
  if (edge.r < 1.2 * diceOf(edgy, 8)) discard;
${litGlsl}  float speck = diceOf(hash, 16), other = diceOf(hash, 24);
  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  float sun = u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
  bool full = diceOf(edgy, 16) < 0.6 * sun;
  // Up its side, and level on top.
  vec2 up = inward(on, 0);
  float side = 1.0 - smoothstep(${THIRD}, ${THIRD} + 3.0, edge.r);
  float lit = 1.0 - 0.34 * side * dot(up, u_toward);
  float step_ = edge.r < 0.5 * (${FIRST} + ${SECOND}) ? ${FIRST} : edge.r < 0.5 * (${SECOND} + ${THIRD}) ? ${SECOND} : ${THIRD};
  int line = wide < ${float(FOREST_LOOK.lines)} ? stroke((edge.r - step_) * u_perMeter, up) : -1;
  float far = dot(on - u_rows.xy, u_rows.zw) - u_poor.x;
  float patch_ = patches(on / ${float(FOREST_LOOK.patch)});
  // How poor the ground is: not at once, and at the foot of the mound less.
  float poor = smoothstep(-6.0, 10.0, far + 12.0 * (patch_ - 0.5)) * smoothstep(2.0, 12.0, edge.r);
  int glyph;
  vec3 ink;
  float gain = 10.5, dries = 0.0;
  if (u_poor.z > 0.5) {
    bool bit = other < 0.42;
    glyph = bit ? (dice < 0.25 ? '%' : dice < 0.45 ? '&' : dice < 0.65 ? '*' : dice < 0.82 ? '~' : '=') : dice < 0.5 ? ':' : dice < 0.7 ? ';' : '.';
    ink = bit ? mix(vec3(0.6, 0.56, 0.52), bits[int(hash >> 5u & 3u)], 0.3 + 0.5 * speck) : vec3(0.72, 0.6, 0.5);
    gain = 7.5;
  } else if (edge.g > 0.0) {
    glyph = full ? ':' : dice < 0.5 ? '.' : dice < 0.7 ? ':' : ' ';
    ink = vec3(0.86, 0.68, 0.5);
  } else if (line >= 0 && speck < 0.72) {
    glyph = line;
    ink = mix(vec3(0.5, 0.66, 0.3), vec3(0.8, 0.6, 0.4), max(poor, u_poor.y * step(0.0, far)));
    dries = 0.4;
    gain = 11.0;
  } else if (far > 4.0 * (patch_ - 0.5) && diceOf(edgy, 24) < u_poor.y) {
    // Soil that was put over it, pale, with nothing on it yet.
    glyph = full ? ':' : dice < 0.4 ? '.' : dice < 0.55 ? ':' : ' ';
    ink = mix(vec3(0.9, 0.84, 0.74), vec3(0.82, 0.7, 0.58), speck);
  } else if (poor > 0.3 && patch_ > 0.62 - 0.2 * u_straw && diceOf(edgy, 24) < 0.8) {
    glyph = full ? (dice < 0.6 ? ':' : ',') : dice < 0.34 ? '.' : dice < 0.5 ? ':' : dice < 0.6 ? ',' : ' ';
    ink = mix(vec3(0.78, 0.44, 0.32), vec3(0.86, 0.56, 0.4), speck);
  } else {
    glyph = full ? (dice < 0.5 ? '"' : ';') : dice < 0.3 ? '"' : dice < 0.55 ? ',' : dice < 0.72 ? ''' : dice < 0.8 ? ';' : ' ';
    ink = mix(mix(vec3(0.3, 0.6, 0.22), vec3(0.42, 0.7, 0.26), speck), mix(vec3(0.62, 0.58, 0.28), vec3(0.78, 0.68, 0.36), speck), 0.8 * poor);
    dries = 0.5 + 0.5 * poor;
  }
  ink = strawed(ink * lit * tone * (1.0 - 0.2 * u_wet), dries * u_straw);
  put(glyph, glyph == ' ' ? vec3(0.0) : mix(quiet(ink, gain * mix(${float(FOREST_LOOK.night)}, 1.0, u_day)), ink * min(${float(FOREST_LOOK.sunny)}, 1.0 / max(ink.r, max(ink.g, ink.b))), sun), seen);
}
`);
