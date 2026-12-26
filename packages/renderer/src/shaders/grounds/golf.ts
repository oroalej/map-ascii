/**
 * A golf course from straight above (grounds/golf.ts), over the map's own grass, which stays as its
 * rough: fairways in the stripes that the mowers leave along them, tees, sand in the bunkers, and greens
 * that are the brightest and finest grass there is. Then the driving range, with its mats and the balls
 * that lie about on it.
 */
import { SHADOW } from '../../glyphs/select';
import { REACH } from '../../grounds/sheet';
import { strawGlsl } from '../../life/year';
import { letters } from '../drawings';
import { float } from '../float';
import { litGlsl, sheetGlsl, startGlsl } from './sheet';
export { sheetVertex as golfVertex } from './sheet';

export const GOLF_LOOK = {
  /** Up to how much ground a character covers, m, the mowers' stripes show; and single balls. */
  stripes: 3,
  balls: 0.8,
  /** How wide a stripe of a fairway and one of a green is, m, and how wide its fringe. */
  mown: 5,
  fine: 1.6,
  fringe: 1.2,
  /** How far apart those who hit from the mats stand, and how long and wide a mat is, m. */
  bay: 3,
  mat: [1.7, 1.5],
  /** From how much ground a character covers on, m, the sun leaves the rough darker, and all of it. */
  rough: [0.6, 1.1],
  /** How much brighter its colors are in full sun. */
  sunny: 1.25,
  /** How much of the straw in the city's grass its own has, which is watered: fairways and greens. */
  dries: [0.55, 0.12],
} as const;

export const golfFragment = letters(/* glsl */ `${sheetGlsl}${strawGlsl}
uniform float u_wide;          // how wide the fairways are, m
uniform vec3 u_range;          // the middle of the driving range, m, and how far it reaches
uniform vec4 u_mats;           // the line its mats are in
uniform sampler2D u_shade;     // what the cells shade by themselves (shaders/select.ts), in red
uniform float u_sunny;         // 0-1: how much of the sun there is (drawings/shade.ts)
void main() {
${startGlsl}  float fairway = edge.r, green = edge.g, sand = edge.b, plot = edge.a;
  bool range = plot > 0.0 && distance(on, u_range.xy) < u_range.z;
  bool rough = max(max(fairway, green + ${float(GOLF_LOOK.fringe)}), max(sand, plot)) <= 0.0;
  // From farther off the rough beside a fairway or a green has to stay behind it, or the sun makes them one.
  float dim = rough ? u_sunny * smoothstep(${GOLF_LOOK.rough.map(float).join(', ')}, u_box.x / u_perMeter) * smoothstep(${float(-REACH)}, ${float(-REACH / 2)}, max(fairway, green)) : 1.0;
  if (dim <= 0.0) discard;
${litGlsl}  bool even = (site().x + site().y & 1) == 0, near = wide < ${float(GOLF_LOOK.stripes)};
  float cell = texelFetch(u_shade, ivec2((mid + u_shift) / u_cell), 0).r;
  float sun = u_sunny * clamp(1.0 - (1.0 - cell) / ${float(SHADOW.dark)}, 0.0, 1.0);
  // Fuller there than by any lamp, but never as shaggy as the rough (shaders/drawings/sunshine.ts).
  bool full = diceOf(hash, 24) < sun;
  int glyph;
  if (rough) {
    if (diceOf(hash, 16) >= dim) discard;
    glyph = dice < 0.35 ? ',' : dice < 0.65 ? ';' : dice < 0.8 ? '"' : '.';
    put(glyph, strawed(mix(quiet(vec3(0.3, 0.46, 0.16), 6.0), vec3(0.4, 0.5, 0.2), sun) * tone, 0.6 * u_straw), seen);
    return;
  }
  // Its color, how bright a lamp or the moon makes it, and how much of the straw it has.
  vec3 hue;
  float gain = 7.0, dries = 0.0;
  if (green > 0.0) {
    // Mown so short that it is one even green, in fine stripes.
    vec2 way = vec2(0.8, 0.6);
    bool stripe = wide < 0.9 && fract(dot(on, way) / ${float(2 * GOLF_LOOK.fine)}) < 0.5;
    glyph = full ? '=' : near && even ? ';' : ':';
    hue = stripe ? vec3(0.24, 0.9, 0.36) : vec3(0.3, 1.0, 0.42);
    gain = 8.5;
    dries = ${float(GOLF_LOOK.dries[1])};
    tone = 1.0;
  } else if (sand > 0.0) {
    vec2 way = inward(on, 2);
    // Its lip, and the marks of the rake in it.
    int lip = near ? stroke(sand * u_perMeter - 0.5 * dot(abs(way), u_box), way) : -1;
    glyph = lip >= 0 ? lip : wide < 0.7 && fract(sand / 1.4) < 0.4 ? '~' : dice < 0.45 ? ':' : dice < 0.9 ? '.' : ''';
    hue = lip >= 0 ? vec3(0.78, 0.68, 0.44) : vec3(1.0, 0.93, 0.7);
  } else if (green > ${float(-GOLF_LOOK.fringe)} && wide < 1.6) {
    glyph = dice < 0.5 ? '"' : ';';
    hue = vec3(0.16, 0.56, 0.22);
    dries = ${float(GOLF_LOOK.dries[1])};
  } else if (range) {
    vec2 line = u_mats.zw - u_mats.xy;
    float long_ = length(line);
    line /= long_;
    vec2 off = on - u_mats.xy;
    float along = dot(off, line), out_ = abs(dot(off, vec2(-line.y, line.x)));
    float bay = abs(fract(along / ${float(GOLF_LOOK.bay)}) - 0.5) * ${float(GOLF_LOOK.bay)};
    if (along > 0.0 && along < long_ && out_ < max(${float(GOLF_LOOK.mat[1] / 2)}, 0.5 * u_box.y / u_perMeter)) {
      bool mat = bay < ${float(GOLF_LOOK.mat[0] / 2)} || wide > 1.2;
      glyph = mat ? '=' : '.';
      hue = mat ? vec3(0.25, 0.78, 0.6) : vec3(0.6, 0.6, 0.56);
      gain = 6.0;
    } else {
      // The rows it is mown in lie across, and tell how far a ball went.
      bool row = near && fract(out_ / ${float(4 * GOLF_LOOK.mown)}) < 0.5;
      ivec2 spot = ivec2(floor(on / 0.9));
      bool ball = wide < ${float(GOLF_LOOK.balls)} && out_ > 12.0 && ivec2(floor(groundAt(mid + vec2(u_box.x, 0.0)) / 0.9)).x != spot.x && cellHash(spot + 400) % 23u == 0u;
      if (ball) {
        put('.', clear(vec3(1.0)), seen);
        return;
      }
      glyph = row ? dice < 0.6 ? ';' : full ? ':' : ',' : full ? ':' : dice < 0.7 ? '.' : ',';
      hue = row ? vec3(0.34, 0.74, 0.26) : vec3(0.28, 0.56, 0.2);
      gain = 6.5;
      dries = ${float(GOLF_LOOK.dries[0])};
    }
  } else if (plot > 0.0) {
    glyph = even ? '=' : ':';
    hue = vec3(0.42, 0.92, 0.42);
    gain = 7.5;
    dries = ${float(GOLF_LOOK.dries[1])};
  } else {
    // In every other stripe the blades lie toward whoever looks, and are brighter.
    bool stripe = !near || fract((0.5 * u_wide - fairway) / ${float(2 * GOLF_LOOK.mown)} + 0.25) < 0.5;
    glyph = stripe ? full && even ? '=' : dice < 0.62 ? ';' : ':' : full ? ':' : dice < 0.55 ? ',' : dice < 0.9 ? '.' : ' ';
    hue = stripe ? vec3(0.42, 0.88, 0.32) : vec3(0.26, 0.58, 0.22);
    dries = ${float(GOLF_LOOK.dries[0])};
  }
  // In the sun it is as bright as grass gets, and still tells by its color what is mown how short.
  vec3 ink = strawed(mix(quiet(hue, gain), hue * ${float(GOLF_LOOK.sunny)}, sun) * tone, dries * u_straw);
  put(glyph, ink, seen);
}
`);
