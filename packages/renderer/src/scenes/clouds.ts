/**
 * Smoke, dust and fireballs for the scenes: balls that roll into each other, lit from the upper
 * left like everything on the map, and dense enough to hide what is behind them.
 */
import { noise } from './noise';
import { clamp, mix, On, type Ink, type Stage } from './stage';

export type Puff = {
  x: number;
  y: number;
  /** m. */
  r: number;
  /** How hot it still is, 0-1: it glows by itself. */
  heat?: number;
  /** How far it has thinned out, 0-1. */
  thin?: number;
  /** A number that tells its lobes from its neighbors'. */
  own?: number;
};
/** The color of a cloud where the light falls on it, and where it doesn't. */
type Fume = { lit: Ink; dark: Ink };

export const SMOKE: Fume = { lit: 0xa39c96, dark: 0x2c2726 };
export const DUST: Fume = { lit: 0xd9bf96, dark: 0x54432f };

/** From where a cloud is turned away from the light to where it faces it. */
const BODY = ':=+oo%%&8@';
/** What is left of it where it thins out. */
const WISPS = ".:'~";
/** Colors of what burns, from red heat to white. */
const HEATS: readonly (readonly [number, string, Ink])[] = [
  [0.82, '#', 0xfff4cf],
  [0.6, '@', 0xffcf55],
  [0.4, '%', 0xff8a24],
  [0.22, '&', 0xd1430f],
  [0.1, '%', 0x7a2410],
];

/** A cloud's steps from its shadow to its light. */
const shades = new Map<Fume, readonly Ink[]>();
function shadesOf(fume: Fume) {
  let steps = shades.get(fume);
  if (!steps)
    shades.set(fume, (steps = Array.from({ length: 16 }, (_, i) => mix(fume.dark, fume.lit, i / 15)))); // prettier-ignore
  return steps;
}

/** How far out the edge of a ball is, in radii: at least, and how much more where a lobe is. */
const LOBES = [0.72, 0.5] as const;
const FARTHEST = (LOBES[0] + LOBES[1]) ** 2;

/** Draws a cloud of puffs, the later ones lower; `tag` tells its billows from another's. */
export function billow(
  stage: Stage,
  puffs: readonly Puff[],
  fume: Fume,
  { tag = 0, on = 0 }: { tag?: number; on?: number } = {},
) {
  const steps = shadesOf(fume);
  const { wide, tall } = stage;
  const [east, south] = stage.corner;
  // The highest first: most of the others needn't be looked at then.
  const seen = puffs
    .filter(({ x, y, r, thin = 0 }) => r > 0 && thin < 1 && stage.sees(x, y, r * 1.3))
    .map((puff) => ({ puff, top: puff.r * (1 - 0.5 * (puff.thin ?? 0)) }))
    .sort((a, b) => b.top - a.top);
  if (!seen.length) return;
  const bound = (from: (puff: Puff) => number, pick: (...all: number[]) => number) => pick(...seen.map(({ puff }) => from(puff))); // prettier-ignore
  const left = Math.max(0, Math.floor(bound(({ x, r }) => x - r * 1.2, Math.min) / wide)),
    right = Math.min(stage.cols, Math.ceil(bound(({ x, r }) => x + r * 1.2, Math.max) / wide)),
    top = Math.max(0, Math.floor(bound(({ y, r }) => y - r * 1.2, Math.min) / tall)),
    bottom = Math.min(stage.rows, Math.ceil(bound(({ y, r }) => y + r * 1.2, Math.max) / tall));
  for (let row = top; row < bottom; row++) {
    const y = (row + 0.5) * tall;
    const near = seen.filter(({ puff }) => ((y - puff.y) / puff.r) ** 2 < FARTHEST);
    for (let col = left; col < right; col++) {
      const x = (col + 0.5) * wide;
      let high = 0,
        light = 0,
        heat = 0,
        thin = 0;
      for (const { puff, top } of near) {
        if (top <= high) break;
        const dx = (x - puff.x) / puff.r,
          dy = (y - puff.y) / puff.r;
        const flat = dx * dx + dy * dy;
        // Even its longest lobe wouldn't reach here, or not over the others.
        if (flat >= FARTHEST || top * Math.sqrt(1 - flat / FARTHEST) <= high) continue;
        // Its edge is in lobes, which move along with it.
        const own = puff.own ?? 0;
        const lobe = 0.65 * noise(dx * 1.9 + own * 5, dy * 1.9, tag) + 0.35 * noise(dx * 4.6, dy * 4.6 + own * 5, tag); // prettier-ignore
        const reach = LOBES[0] + LOBES[1] * lobe;
        const rise = 1 - flat / (reach * reach);
        if (rise <= 0) continue;
        const z = Math.sqrt(rise);
        const here = z * top;
        if (here <= high) continue;
        high = here;
        light = clamp(0.3 - 0.5 * dx - 0.6 * dy + 0.3 * z + 1.1 * (lobe - 0.5));
        heat = puff.heat ? puff.heat * (0.5 + 0.75 * z) - 1.1 * (0.62 - lobe) : 0;
        thin = (puff.thin ?? 0) + 0.45 * (1 - z) ** 2;
      }
      if (!high) continue;
      // It breaks up in patches, and only their edges in single characters.
      const grain = 0.28 * stage.grain(col, row, tag);
      if (grain + 0.72 < thin) continue;
      // What is so thick has no holes, whatever the patches there are like.
      const thick = grain >= thin && thin <= 0.25;
      const hold = thick ? 1 : 0.72 * noise((east + col) / 5, (south + row) / 3 + stage.time * 0.25, tag + 7) + grain; // prettier-ignore
      if (hold < thin) continue;
      const hot = HEATS.find(([from]) => heat > from);
      if (hot) stage.set(col, row, hot[1], hot[2], on | On.lit);
      else {
        const wisp = hold - thin < 0.09 && thin > 0.25;
        const glyph = wisp
          ? WISPS[Math.floor(stage.grain(col, row, tag + 3) * WISPS.length)]!
          : BODY[Math.min(BODY.length - 1, Math.floor(light * BODY.length))]!;
        stage.set(col, row, glyph, steps[Math.round(light * 15)]!, on);
      }
    }
  }
}
