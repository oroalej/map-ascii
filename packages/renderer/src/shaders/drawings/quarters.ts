/**
 * The bare ground between the houses by what kind of quarter it is in (packages/shared/src/quarters.ts):
 * mown lawns and concrete drives in an estate, slabs of concrete downtown, earth that is swept each
 * morning in the old yards, and earth trodden hard by the river. An impression, not survey data.
 */
import { QUARTER_NAMES, utilitySeed, type Quarter } from '@atlas/shared';
import { SKY } from '../../life/sky';

const cells = (meters: number) => Math.round(SKY.wrap / meters);
const float = (n: number) => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const is = (quarter: Quarter) => QUARTER_NAMES.indexOf(quarter);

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
  /** How long and wide a slab of concrete is, m, and how wide a lane a mower cuts. */
  slab: 3.2,
  mown: 1.7,
  /** How far a broom reaches from where somebody stands, m, and how far apart its strokes are. */
  broom: 4.4,
  strokes: 0.95,
  /** Up to how much ground a character covers, m, there is room for those strokes. */
  near: 0.55,
} as const;

/** Needs `placeGlsl`, `wetGlsl` and `crackAt`'s hashes before it. */
export const quarterGlsl = /* glsl */ `
uniform sampler2D u_quarters;  // which kind of quarter, a texel to a cell of the city's grid
uniform vec4 u_quarterPlace;   // its corner on the canvas, px, and one over its size
int yardAt(vec2 at, vec2 meters) {
  vec2 stray = vec2(skyNoise(meters, ${cells(YARDS.bays)}, ${utilitySeed('yards:x')}u), skyNoise(meters, ${cells(YARDS.bays)}, ${utilitySeed('yards:y')}u)) - 0.5;
  vec2 uv = (at + stray * ${float(2 * YARDS.strays)} * u_perMeter - u_quarterPlace.xy) * u_quarterPlace.zw;
  if (clamp(uv, 0.0, 1.0) != uv) return ${Yard.wild};
  int quarter = int(textureLod(u_quarters, uv, 0.0).r * 255.0 + 0.5);
  if (quarter == ${is('country')}) return ${Yard.wild};
  float plot = skyNoise(meters, ${cells(YARDS.plot)}, ${utilitySeed('yards:plot')}u);
  if (quarter == ${is('estate')}) return plot < ${YARDS.estate.lawn} ? ${Yard.lawn} : plot < ${YARDS.estate.slab} ? ${Yard.slab} : ${Yard.wild};
  if (quarter == ${is('center')}) return plot < ${YARDS.center.slab} ? ${Yard.slab} : ${Yard.trodden};
  if (quarter == ${is('waterside')}) return plot < ${YARDS.waterside.trodden} ? ${Yard.trodden} : plot < ${YARDS.waterside.slab} ? ${Yard.slab} : ${Yard.wild};
  return plot < ${YARDS.town.swept} ? ${Yard.swept} : plot < ${YARDS.town.slab} ? ${Yard.slab} : ${Yard.wild};
}
// Mown short, in lanes: even, and without the weeds' tufts.
int lawnPart(vec2 meters, float dice, float tone, out vec3 ink) {
  bool lane = fract(meters.x / ${float(2 * YARDS.mown)}) < 0.5;
  ink = quiet(vec3(0.2, 0.6, 0.24), lane ? 5.6 : 4.2) * tone;
  return dice < 0.36 ? ',' : dice < 0.66 ? ''' : dice < 0.9 ? '.' : ' ';
}
// Poured in squares: a line where two of them meet, and hardly anything on them.
int slabPart(vec2 meters, ivec2 at, float dice, float tone, out vec3 ink) {
  vec2 step_ = u_meterStep / u_cell * u_box, over = fract(meters / ${float(YARDS.slab)}) * ${float(YARDS.slab)};
  bool upright = over.x < abs(step_.x), level = over.y < abs(step_.y);
  uint own = cellHash(ivec2(floor(meters / ${float(YARDS.slab)})) + 4100);
  ink = quiet(vec3(0.56, 0.57, 0.56), 4.2) * (0.72 + 0.4 * float(own & 255u) / 255.0) * (0.85 + 0.15 * tone);
  if (abs(step_.x) < 0.4 * ${float(YARDS.slab)} && (upright || level)) {
    ink *= 0.78;
    return upright ? '|' : '_';
  }
  return ((at.x + at.y) & 1) == 0 && dice < 0.8 ? '.' : dice > 0.97 ? ''' : ' ';
}
// Swept with a stick broom, from where one stands and round that: arcs of fine strokes in pale earth.
int sweptPart(vec2 meters, float dice, float tone, out vec3 ink) {
  ink = quiet(vec3(0.74, 0.58, 0.4), 5.2) * (0.8 + 0.2 * tone);
  if (u_box.x < ${float(YARDS.near)} * u_perMeter) {
    vec2 of = floor(meters / ${float(YARDS.broom)});
    uint own = cellHash(ivec2(of) + 6200);
    vec2 off = meters - (of + vec2(own & 255u, own >> 8u & 255u) / 255.0) * ${float(YARDS.broom)};
    // The meters run down the canvas as its px do.
    float far = length(off), line = (fract(far / ${float(YARDS.strokes)}) - 0.5) * ${float(YARDS.strokes)};
    int part = far > 0.7 && dice < 0.78 ? stroke(line * u_perMeter, off / far) : -1;
    if (part >= 0) {
      ink *= 0.72;
      return part;
    }
  }
  return dice < 0.3 ? '.' : dice > 0.985 ? ',' : ' ';
}
// Hard and dark, with grit, a stone here and there, and hardly a weed.
int troddenPart(float dice, float tone, out vec3 ink) {
  ink = quiet(vec3(0.44, 0.38, 0.33), 6.0) * tone * 0.85;
  if (dice > 0.985) ink *= 1.5;
  return dice < 0.3 ? ':' : dice < 0.62 ? '.' : dice < 0.68 ? ';' : dice > 0.985 ? 'o' : ' ';
}
`;
