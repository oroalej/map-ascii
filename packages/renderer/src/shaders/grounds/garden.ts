/**
 * What a garden with a maze has on its grass from straight above (grounds/garden/): the hedges of the
 * maze and the earth between them, beds of flowers, and the sand of the playground. Up close a hedge is
 * leaves with a bright and a dark side, and shades the way beside it; from farther off, where a hedge is
 * thinner than a character, each character is the piece of the maze's plan that lies in it.
 */
import { SHADOW } from '../../glyphs/select';
import { letters } from '../drawings';
import { float } from '../float';
import { Ground } from '../drawings/streets';
import { litGlsl, sheetGlsl } from './sheet';
export { sheetVertex as gardenVertex } from './sheet';

export const GARDEN_LOOK = {
  /** Up to how much ground a character covers, m, there is any of it; and hedges are leaves, not lines. */
  far: 6,
  leaves: 1.05,
  /** From how much on the maze is only an even hedge, m: its lines are finer than a character. */
  even: 2.9,
  /** How wide a ring of flowers in a bed is, m. */
  rings: 0.75,
  sunny: 1.3,
  /** How much of the light it takes by night: by day it has to stand out from sunlit grass. */
  night: 0.45,
} as const;
const FLOWERS = ['1.0, 0.42, 0.55', '1.0, 0.84, 0.3', '0.98, 0.98, 0.94', '0.86, 0.5, 1.0', '1.0, 0.56, 0.26']; // prettier-ignore

export const gardenFragment = letters(/* glsl */ `${sheetGlsl}
uniform vec2 u_cast;           // how far the top of a hedge throws its shadow, m
uniform vec2 u_toward;         // the way to the light, a meter long
uniform float u_season;        // a number of its own for each bed's flowers
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is (drawings/shade.ts)
uniform float u_wet;           // 0-1: how wet the earth is
uniform float u_day;           // 0-1: how much of the day's light there is
const vec3 flowers[${FLOWERS.length}] = vec3[](${FLOWERS.map((ink) => `vec3(${ink})`).join(', ')});
// Whether a hedge fills this place in the character, given in halves of it from its middle.
bool hedged(vec2 on, vec2 part) { return edges(on + part * 0.5 * u_box / u_perMeter).r > -0.12; }
void main() {
  vec2 mid = middle(), on = groundAt(mid);
  int made = madeAt(mid);
  float d = inside(mid);
  // The paths that the tiles have there are these; a street and a roof stay as they are.
  if (d > 0.0 || made == ${Ground.none} || made == ${Ground.water} || made == ${Ground.street}) discard;
  vec4 edge = edges(on);
  float hedge = edge.r, maze = edge.g, bed = edge.b, sand = edge.a;
  if (max(max(hedge, maze), max(bed, sand)) <= 0.0) discard;
${litGlsl}  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  float sun = u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
  float speck = diceOf(hash, 16), other = diceOf(hash, 24);
  bool full = other < 0.7 * sun;
  int glyph;
  vec3 ink;
  float gain = 7.5;
  if (max(hedge, maze) > 0.0) {
    bool leafy = wide < ${float(GARDEN_LOOK.leaves)};
    int line = -1;
    if (!leafy && wide < ${float(GARDEN_LOOK.even)}) {
      // Which parts of the character a hedge goes through, from side to side and from top to bottom.
      bool top = hedged(on, vec2(-0.8, -0.7)) && hedged(on, vec2(0.8, -0.7)), low = hedged(on, vec2(-0.8, 0.7)) && hedged(on, vec2(0.8, 0.7));
      bool across = hedged(on, vec2(-0.8, 0.0)) && hedged(on, vec2(0.8, 0.0));
      bool left = hedged(on, vec2(-0.7, -0.8)) && hedged(on, vec2(-0.7, 0.8)), right = hedged(on, vec2(0.7, -0.8)) && hedged(on, vec2(0.7, 0.8));
      bool down = hedged(on, vec2(0.0, -0.8)) && hedged(on, vec2(0.0, 0.8));
      bool flat_ = top || low || across, steep = left || right || down;
      line = flat_ && steep ? '#' : top && low ? '=' : across ? '=' : low ? '_' : top ? '"' : down ? '|' : left ? '[' : right ? ']' : -1;
    }
    if (line >= 0) {
      glyph = line;
      ink = mix(vec3(0.34, 0.94, 0.38), vec3(0.52, 1.0, 0.4), speck);
      gain = 16.0;
    } else if (hedge > 0.0 && leafy) {
      // Clipped flat on top: its rim toward the light is bright, the other one dark.
      vec2 in_ = inward(on, 0);
      float rim = hedge < 0.42 ? dot(-in_, u_toward) : 0.0;
      glyph = dice < 0.28 ? '%' : dice < 0.52 ? '&' : dice < 0.7 ? '@' : dice < 0.86 ? '8' : '*';
      ink = mix(vec3(0.24, 0.74, 0.3), vec3(0.42, 0.94, 0.36), speck) * (1.0 + 0.4 * rim);
      gain = 14.0;
    } else if (wide >= ${float(GARDEN_LOOK.even)}) {
      glyph = dice < 0.4 ? '#' : dice < 0.7 ? '%' : dice < 0.85 ? '=' : ' ';
      ink = vec3(0.28, 0.76, 0.3);
    } else {
      // Trodden earth, darker where the hedge beside it takes the light; along a path a row of stones.
      bool stone = leafy && hedge < -8.0 && maze < max(0.3, 0.45 * wide);
      bool shaded = leafy && u_cast != vec2(0.0) && (edges(on - u_cast).r > 0.0 || edges(on - 0.5 * u_cast).r > 0.0);
      glyph = shaded ? (dice < 0.4 ? ':' : dice < 0.55 ? '.' : ' ') : full ? (dice < 0.6 ? ':' : '.') : dice < 0.4 ? '.' : dice < 0.5 ? ',' : ' ';
      if (stone) glyph = dice < 0.6 ? 'o' : '.';
      else if (!leafy) glyph = hedge < -2.0 ? (dice < 0.55 ? ':' : '.') : dice < 0.3 ? '.' : ' ';
      ink = stone ? vec3(0.62, 0.62, 0.58) : shaded ? vec3(0.3, 0.27, 0.3) : vec3(0.9, 0.74, 0.54) * (leafy || hedge < -2.0 ? 1.0 : 0.6);
      gain = shaded ? 4.0 : 7.5;
    }
  } else if (bed > 0.0) {
    // Rings of flowers, each of one color, and green round them.
    float ring = floor(bed / ${float(GARDEN_LOOK.rings)});
    bool leaf = bed < 0.35 || speck < 0.26;
    glyph = leaf ? (dice < 0.5 ? '"' : ',') : dice < 0.4 ? 'o' : dice < 0.7 ? '*' : dice < 0.86 ? '@' : '+';
    ink = leaf ? vec3(0.3, 0.7, 0.28) : flowers[int(mod(ring + u_season, ${float(FLOWERS.length)}))];
    gain = leaf ? 6.5 : 9.5;
  } else {
    // Sand with a curb of logs round it.
    vec2 in_ = inward(on, 3);
    int curb = wide < 2.2 ? stroke(sand * u_perMeter - 0.5 * dot(abs(in_), u_box), in_) : -1;
    glyph = curb >= 0 ? curb : full ? (dice < 0.5 ? ':' : '.') : dice < 0.36 ? '.' : dice < 0.55 ? ':' : ' ';
    ink = curb >= 0 ? vec3(0.8, 0.52, 0.34) : vec3(0.98, 0.86, 0.6);
    gain = 6.5;
  }
  ink *= tone * (1.0 - 0.25 * u_wet);
  put(glyph, mix(quiet(ink, gain * mix(${float(GARDEN_LOOK.night)}, 1.0, u_day)), ink * min(${float(GARDEN_LOOK.sunny)}, 1.0 / max(ink.r, max(ink.g, ink.b))), sun), seen);
}
`);
