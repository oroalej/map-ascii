/**
 * Hedges of small trees along the edges of the fields (SPEC.md §4 "Rice plots"), of the kind the pack
 * names (`climate.crops.hedges`): some of the edges between two blocks have one, but none that lies on
 * a road or creek. They flower and lose their leaves in that kind's own months, a tree at a time.
 */
import { utilitySeed, type HedgeConfig } from '@atlas/shared';
import { ASCII } from '../characters';
import { sample } from '../life/exhaust';
import type { YearNow } from '../life/year';
import { float } from '../shaders/float';
import { dyeGlsl, type CityTrees } from '../species';
import { BLOCK, OPEN, type Block } from './lay';
import { PATCH, type Hedges } from './plots';

export const HEDGE = {
  /** How far apart its trees stand, m, how far their crowns reach at the most, and how many are missing. */
  apart: 2.8,
  reach: 2.1,
  gaps: 0.06,
  /** From how much ground to a character's height, m, it is a line one character thick. */
  line: 2.7,
  /** Up to how much ground to a character's width, m, it shows. */
  far: 4.8,
} as const;

/** The dice, 1-255, of the hedge between a block's row `j` and the one before, or 0 without one. */
const edge = ([strip, i, j]: Block, share: number) => {
  if (!j && strip !== OPEN) return 0;
  const seed = utilitySeed(`hedge:${strip}:${i}/${j}`);
  return sample(seed, 0, 1) < share ? 1 + Math.floor(sample(seed, 0, 2) * 255) : 0;
};
export const hedgesOf = ([strip, i, j]: Block, { share }: HedgeConfig): Hedges => [
  edge([strip, i, j], share),
  edge([strip, i, j + 1], share),
];
/** Whether somebody so far into a block, m away from its line, is under one of its hedges. */
export const underHedge = ([near, far]: Hedges, away: number) =>
  (near > 0 && away < 0.8 * HEDGE.reach) || (far > 0 && away > BLOCK - 0.8 * HEDGE.reach);

/** How many of the trees flower, how many have leaves, and the color of their flowers. */
export function hedgeUniforms(tree: string | undefined, { kinds }: CityTrees, year: YearNow) {
  const at = kinds.findIndex(({ name }) => name === tree);
  const { flowers = 0, leaves = 1 } = year.kinds[at] ?? {};
  return { u_hedge: [flowers, leaves, kinds[at]?.flowers ?? 0] };
}

/** `hedgeAt` says what the character there is of a hedge, if it is of any. */
export const hedgeGlsl = /* glsl */ `
uniform vec3 u_hedge;
${dyeGlsl}
bool hedgeAt(Lies lies, ivec2 dice_, vec2 cell, float grain, float speck, out int glyph, out vec3 color) {
  bool far_ = lies.p.y > ${float(BLOCK / 2)};
  int seed = far_ ? dice_.g : dice_.r;
  if (seed == 0) return false;
  vec2 at = vec2(lies.p.x, far_ ? lies.p.y - ${float(BLOCK)} : lies.p.y);
  float broad = thick(lies.away, cell), size = max(cell.x, cell.y), out_ = 9.0, own = 0.0;
  if (abs(at.y) > max(${float(HEDGE.reach)}, 0.5 * broad) || size > ${float(HEDGE.far * ASCII.tall)}) return false;
  vec2 off = vec2(0.0);
  bool line_ = size > ${float(HEDGE.line)};
  int here = int(floor(at.x / ${float(HEDGE.apart)}));
  for (int i = line_ ? here : here - 1; i <= (line_ ? here : here + 1); i++) {
    // None hangs over the end of its block, whose neighbor knows nothing of it.
    if (i < 0 || i >= ${Math.floor(BLOCK / HEDGE.apart)}) continue;
    uint h = cellHash(ivec2(i + 977, seed * 131));
    vec4 dice = vec4(h & 255u, h >> 8u & 255u, h >> 16u & 255u, h >> 24u) / 255.0;
    if (dice.w < ${float(HEDGE.gaps)}) continue;
    vec2 to = at - vec2((float(i) + 0.5 + 0.3 * (dice.x - 0.5)) * ${float(HEDGE.apart)}, 0.5 * (dice.y - 0.5));
    float far = length(to) / (${float(HEDGE.reach)} * (0.72 + 0.28 * dice.z));
    if (line_) far = abs(at.y) < 0.5 * broad ? 0.5 : 9.0;
    if (far < out_ && far < 1.0) { out_ = far; off = to; own = fract(dice.x * 7.0 + dice.z * 3.0); }
  }
  if (out_ > 1.0) return false;
  // At the height of it hardly one is not in flower; whose time it is goes by the same dice as its leaves.
  float bloom = clamp((u_hedge.x * 2.0 - own) / 0.3, 0.0, 1.0);
  float leafy = clamp((u_hedge.y * 1.3 - fract(own + 0.37)) / 0.3, 0.0, 1.0);
  // The light comes from the map's upper left.
  vec2 way = lies.along * off.x + lies.away * off.y;
  float lit = line_ ? 0.8 + 0.2 * speck : 0.72 + 0.28 * speck - 0.16 * (way.x + way.y);
  if (grain < bloom) {
    glyph = out_ < 0.35 ? '@' : speck < 0.45 ? '*' : speck < 0.75 ? '%' : '&';
    color = mix(dyeOf(u_hedge.z), vec3(1.0), 0.22 * float(speck > 0.8)) * min(1.15 * lit, 1.1);
  } else if (speck < leafy) {
    glyph = out_ < 0.35 ? '%' : grain < 0.5 ? '*' : grain < 0.8 ? '&' : '"';
    color = mix(vec3(0.3, 0.66, 0.28), vec3(0.52, 0.86, 0.36), own) * lit;
  } else {
    // Bare rods.
    glyph = out_ < 0.3 ? 'x' : grain < 0.5 ? '/' : grain < 0.8 ? '\\' : ',';
    color = vec3(0.62, 0.52, 0.42) * lit;
  }
  return true;
}
`;
/** What stands on the farmland and isn't a crop: named as those are, by a number of its own. */
export const HEDGE_KIND = 200;
/** Where a block's texels have its hedges' dice (plots.ts `packBlock`). */
export const HEDGE_TEXEL = 3 * PATCH.plot + 1;
