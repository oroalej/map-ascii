/**
 * What lies along the edge of a street, by what kind of quarter it is in (packages/shared/src/quarters.ts):
 * patterned tiles behind the kerb downtown, a plain concrete walk elsewhere, and out of the way of both
 * no kerb at all, but gravel that thins out into weeds. The width of a shoulder goes by what the public
 * works department asks for (see the brief in docs/cities); the tiles and all else are an impression.
 */
import { Flags, WalkVariant } from '../../classes';
import { SUB } from '../../glyphs/select';
import { WALK } from '../../raster/tile-marks';
import { float } from '../float';
import { is } from './quarters';

/** From `gravel` on a street has no kerb. `same` is where nobody knows what stands there. */
export const Side = { same: 0, tiles: 1, concrete: 2, gravel: 3, shoulder: 4 } as const;
/** How far each of them goes from the edge, m, by its number. */
export const SIDES = [WALK, WALK, 1.5, 0.9, 2.4] as const;
/** How far a shoulder is gravel, m; the rest of it is grass. */
const GRAVEL = 1.5;

const TILES = {
  /** How far one pattern goes, m; a tile is a character. */
  run: 64,
  /** Up to how much ground a character covers, m, one sees the pattern, and the joints of concrete. */
  near: 0.75,
  /** How large a slab of a concrete walk is, m. */
  slab: 2,
} as const;

/** What a cell of a walk is (`walkAt`): a footpath, a sidewalk that is mapped or only a guess, or beside a bridge's street. */
export const Walk = { path: 0, mapped: 1, derived: 2, deck: 3 } as const;

/** Needs `placeGlsl`, `wetGlsl` and `quarterAtGlsl` before it. */
export const sidewalkGlsl = /* glsl */ `
const float SIDES[5] = float[5](${SIDES.map(float).join(', ')});
int sideOf(int quarter, bool large) {
  return quarter < 0 ? ${Side.same} : quarter == ${is('center')} ? ${Side.tiles} :
    quarter == ${is('estate')} || (large && quarter == ${is('town')}) ? ${Side.concrete} :
    large && quarter == ${is('country')} ? ${Side.shoulder} : ${Side.gravel};
}
int walkAt(vec2 at) {
  ivec2 own = ivec2(texelFetch(u_subAttr, ivec2((at + u_shift) / u_cell * vec2(${SUB.cols}.0, ${SUB.rows}.0)), 0).gb * 255.0 + 0.5);
  return own.y == ${WalkVariant.deck} ? ${Walk.deck} : (own.x & ${Flags.sidewalk}) == 0 ? ${Walk.path} : own.y == ${WalkVariant.derived} ? ${Walk.derived} : ${Walk.mapped};
}
// What lies there, past m from the street's edge.
int sidePart(int side, vec2 meters, ivec2 at, float past, out vec3 ink) {
  uint hash = cellHash(at + 2300);
  float dice = float(hash & 255u) / 255.0, tone = 0.8 + 0.4 * float(hash >> 8u & 255u) / 255.0;
  bool near = u_box.x < ${float(TILES.near)} * u_perMeter;
  meters = mod(meters, 8192.0);
  if (side == ${Side.tiles}) {
    ivec2 run = ivec2(floor(meters / ${float(TILES.run)}));
    uint own = cellHash(run + 2400) % 3u;
    vec3 red = vec3(0.78, 0.4, 0.28), pale = vec3(0.78, 0.7, 0.54);
    bool odd = ((at.x + at.y) & 1) == 1;
    if (own == 0u) {
      // Red and cream by turns.
      ink = quiet(odd ? red : pale, 3.8) * tone;
      return near ? (odd ? '#' : ':') : ':';
    }
    if (own == 1u) {
      // Bricks, laid lengthwise and crosswise.
      ink = quiet(mix(red, pale, 0.25), 3.8) * tone;
      return near ? (((at.x >> 1) + at.y & 1) == 0 ? '=' : '|') : ':';
    }
    // Diamonds.
    ink = quiet(odd ? pale : mix(red, pale, 0.5), 3.6) * tone;
    return near ? (odd ? '\\' : '/') : ':';
  }
  if (side == ${Side.concrete}) {
    ink = quiet(vec3(0.64, 0.65, 0.64), 3.8);
    vec2 step_ = abs(u_meterStep / u_cell * u_box), over = mod(meters, ${float(TILES.slab)});
    if (near && over.x < step_.x) {
      ink *= 0.75;
      return '|';
    }
    if (near && over.y < step_.y) {
      ink *= 0.75;
      return '_';
    }
    ink *= tone;
    return dice < 0.7 ? '.' : dice < 0.9 ? ':' : ' ';
  }
  if (side == ${Side.same}) {
    ink = quiet(vec3(0.7, 0.63, 0.52), 4.0);
    return ':';
  }
  // Loose stones, the fewer the farther from the wheels, and weeds the more.
  float far = side == ${Side.shoulder} ? ${float(GRAVEL)} : ${float(SIDES[Side.gravel])};
  float weeds = smoothstep(0.35, 1.0, past / far) * 0.8 + 0.1, own = float(hash >> 16u & 255u) / 255.0;
  if (own < weeds) {
    ink = quiet(mix(vec3(0.3, 0.42, 0.16), vec3(0.42, 0.44, 0.18), tone - 0.8), 6.0) * tone;
    return dice < 0.3 ? ',' : dice < 0.55 ? '"' : dice < 0.7 ? ''' : dice < 0.85 ? '.' : ' ';
  }
  ink = quiet(vec3(0.7, 0.63, 0.53), 4.8) * tone;
  return dice < 0.46 ? ':' : dice < 0.74 ? '.' : dice < 0.86 ? ';' : dice < 0.91 ? 'o' : ' ';
}
`;
