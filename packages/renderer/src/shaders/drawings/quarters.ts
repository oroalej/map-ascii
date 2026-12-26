/**
 * The bare ground between the houses by what kind of quarter it is in (packages/shared/src/quarters.ts):
 * mown lawns and concrete drives in an estate, slabs of concrete downtown, earth that is swept each
 * morning in the old yards, and earth trodden hard by the river. An impression, not survey data.
 */
import { QUARTER_NAMES, utilitySeed, type Quarter } from '@atlas/shared';
import { SKY } from '../../life/sky';
import { float } from '../float';

const cells = (meters: number) => Math.round(SKY.wrap / meters);
/** A quarter's number, as `quarterAt` tells it. */
export const is = (quarter: Quarter) => QUARTER_NAMES.indexOf(quarter);

/** What an open spot is laid with; 0 is as it is in the country, earth with weeds. */
export const Yard = { wild: 0, lawn: 1, slab: 2, swept: 3, trodden: 4 } as const;

export const YARDS = {
  /** How far a quarter's edge strays, m, so that the steps of its grid don't show; and its bays. */
  strays: 34,
  bays: 21,
  /** How large a yard is that is all of one kind, m. */
  plot: 11,
  /** Up to where the plots' noise is a lawn, a slab, or swept, by quarter. */
  estate: { lawn: 0.7, slab: 0.8 },
  center: { slab: 0.8 },
  town: { swept: 0.52, slab: 0.62 },
  waterside: { trodden: 0.78, slab: 0.88 },
  /**
   * How long and wide the slabs of a lot are, m (0: poured in one piece), by turns; how large a lot
   * is and how far its border strays; and up to how much of a slab a character may cover for its
   * joints to be drawn.
   */
  slabs: [2.6, 3.6, 5.2, 0],
  lot: 17,
  uneven: 9,
  joint: 0.24,
  /** How wide the lanes are that a mower cuts, m. */
  mown: 1.7,
  /** How far apart people stand to sweep, m, how far the broom reaches, and how far apart its strokes are. */
  sweeps: 7,
  broom: 2.9,
  strokes: 0.8,
  /** Up to how much ground a character covers, m, there is room for those strokes. */
  near: 0.42,
  /** How wide the ways are that feet have worn over the ground by the river, m. */
  worn: 5,
} as const;

/** The meters start again in the middle of a view: from there on, too, a place keeps its number. */
const SAME = `meters = mod(meters, ${float(SKY.wrap)});`;

/** Needs `placeGlsl` and `wetGlsl` before it. */
export const quarterAtGlsl = /* glsl */ `
uniform sampler2D u_quarters;  // which kind of quarter, a texel to a cell of the city's grid
uniform vec4 u_quarterPlace;   // its corner on the canvas, px, and one over its size: 0 where nobody knows
// Which kind of quarter a place is in, -1 where nobody knows.
int quarterAt(vec2 at, vec2 meters) {
  if (u_quarterPlace.z == 0.0) return -1;
  vec2 stray = vec2(skyNoise(meters, ${cells(YARDS.bays)}, ${utilitySeed('yards:x')}u), skyNoise(meters, ${cells(YARDS.bays)}, ${utilitySeed('yards:y')}u)) - 0.5;
  vec2 uv = (at + stray * ${float(2 * YARDS.strays)} * u_perMeter - u_quarterPlace.xy) * u_quarterPlace.zw;
  if (clamp(uv, 0.0, 1.0) != uv) return ${is('country')};
  return int(textureLod(u_quarters, uv, 0.0).r * 255.0 + 0.5);
}
`;

/** Needs `quarterAtGlsl` before it, and what that needs. */
export const quarterGlsl = /* glsl */ `
const float SLABS[4] = float[4](${YARDS.slabs.map(float).join(', ')});
int yardAt(vec2 at, vec2 meters) {
  int quarter = quarterAt(at, meters);
  if (quarter < 0 || quarter == ${is('country')}) return ${Yard.wild};
  float plot = skyNoise(meters, ${cells(YARDS.plot)}, ${utilitySeed('yards:plot')}u);
  if (quarter == ${is('estate')}) return plot < ${YARDS.estate.lawn} ? ${Yard.lawn} : plot < ${YARDS.estate.slab} ? ${Yard.slab} : ${Yard.wild};
  if (quarter == ${is('center')}) return plot < ${YARDS.center.slab} ? ${Yard.slab} : ${Yard.trodden};
  if (quarter == ${is('waterside')}) return plot < ${YARDS.waterside.trodden} ? ${Yard.trodden} : plot < ${YARDS.waterside.slab} ? ${Yard.slab} : ${Yard.wild};
  return plot < ${YARDS.town.swept} ? ${Yard.swept} : plot < ${YARDS.town.slab} ? ${Yard.slab} : ${Yard.wild};
}
// Mown short, in lanes: even, and without the weeds' tufts.
int lawnPart(vec2 meters, float dice, float tone, out vec3 ink) {
  ${SAME}
  bool lane = fract(meters.x / ${float(2 * YARDS.mown)}) < 0.5;
  ink = quiet(vec3(0.2, 0.6, 0.24), lane ? 6.4 : 4.0) * tone;
  return dice < (lane ? 0.5 : 0.24) ? ',' : dice < 0.7 ? ''' : dice < 0.9 ? '.' : ' ';
}
// Each lot is poured by itself, in slabs of its own size or in one piece. Joints have closed up here
// and there or have weeds in them, and oil and damp have left stains.
int slabPart(vec2 meters, ivec2 at, float dice, float tone, out vec3 ink) {
  ${SAME}
  vec2 stray = vec2(skyNoise(meters, ${cells(YARDS.uneven)}, ${utilitySeed('lots:x')}u), skyNoise(meters, ${cells(YARDS.uneven)}, ${utilitySeed('lots:y')}u)) - 0.5;
  ivec2 lot = ivec2(floor((meters + stray * ${float(YARDS.uneven)}) / ${float(YARDS.lot)}));
  uint own = cellHash(lot + 4100);
  float size = SLABS[own & 3u];
  ink = quiet(vec3(0.56, 0.57, 0.56), 4.2) * (0.75 + 0.35 * float(own >> 8u & 255u) / 255.0) * (0.85 + 0.15 * tone);
  vec2 step_ = abs(u_meterStep / u_cell * u_box);
  if (size > 0.0 && step_.x < ${YARDS.joint} * size) {
    vec2 from = meters + vec2(own >> 16u & 15u, own >> 20u & 15u) / 16.0 * size, slab = floor(from / size), over = from - slab * size;
    bool upright = over.x < step_.x, level = over.y < step_.y;
    if (upright || level) {
      uint joint = cellHash(ivec2(slab) * 2 + (upright ? 1 : 0) + 5200);
      if ((joint & 7u) < 5u) {
        ink *= 0.8;
        return upright ? '|' : '_';
      }
      if ((joint & 7u) == 5u && dice < 0.6) {
        ink = quiet(vec3(0.3, 0.5, 0.2), 5.0) * tone;
        return dice < 0.25 ? '"' : ',';
      }
    }
  }
  if (skyNoise(meters, ${cells(YARDS.uneven / 2)}, ${utilitySeed('lots:stain')}u) > 0.62) {
    ink *= vec3(0.86, 0.78, 0.68);
    return dice < 0.55 ? ':' : dice < 0.75 ? '.' : ' ';
  }
  return ((at.x + at.y) & 1) == 0 && dice < 0.7 ? '.' : dice > 0.98 ? ''' : ' ';
}
// Swept with a stick broom. In some yards the fan of fine strokes still shows that it left round
// whoever stood there; the rest is bare, pale earth.
int sweptPart(vec2 meters, float dice, float tone, out vec3 ink) {
  ink = quiet(vec3(0.74, 0.58, 0.4), 5.2) * (0.8 + 0.2 * tone);
  if (u_box.x < ${float(YARDS.near)} * u_perMeter) {
    ${SAME}
    vec2 of = floor(meters / ${float(YARDS.sweeps)});
    uint own = cellHash(ivec2(of) + 6200);
    // All of a fan lies within its own square.
    vec2 stands = ${float(YARDS.broom)} + vec2(own & 255u, own >> 8u & 255u) / 255.0 * ${float(YARDS.sweeps - 2 * YARDS.broom)};
    vec2 off = meters - of * ${float(YARDS.sweeps)} - stands;
    float far = length(off), turn = float(own >> 16u & 255u) / 40.6;
    if ((own >> 24u & 3u) == 0u && far > 0.8 && far < ${float(YARDS.broom)} && dot(off / far, vec2(cos(turn), sin(turn))) > 0.45) {
      // The meters run down the canvas as its px do.
      float line = (fract(far / ${float(YARDS.strokes)}) - 0.5) * ${float(YARDS.strokes)};
      int part = stroke(line * u_perMeter, off / far);
      ink *= 0.8;
      return part >= 0 ? part : ' ';
    }
  }
  return dice < 0.26 ? '.' : dice > 0.985 ? ',' : ' ';
}
// Hard and dark, with grit and a stone here and there, hardly a weed, and nothing where most feet go.
int troddenPart(vec2 meters, float dice, float tone, out vec3 ink) {
  ink = quiet(vec3(0.44, 0.38, 0.33), 6.0) * tone * 0.85;
  float grit = 1.0 - abs(2.0 * skyNoise(meters, ${cells(YARDS.worn)}, ${utilitySeed('yards:worn')}u) - 1.0);
  // The ways are where the noise crosses its middle: long, winding and about as wide everywhere.
  if (grit > 0.76) {
    ink *= 0.8;
    return dice < 0.14 ? '.' : ' ';
  }
  if (dice > 0.985) ink *= 1.5;
  return dice < 0.4 - 0.3 * grit ? ':' : dice < 0.66 ? '.' : dice < 0.72 ? ';' : dice > 0.985 ? 'o' : ' ';
}
`;
