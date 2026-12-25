/**
 * How high what grows on a plot stands (SPEC.md §4 "Rice plots"), for a map that leans (tilt.ts): the
 * same sum for the ground's shader (`tallGlsl`) and for whoever works or feeds there.
 */
import { float } from '../../shaders/float';
import { Look } from '../farms';

/** How high it stands once it is so far along (`toneOf`), and how high until then, m. */
type Growth = { least: number; most: number; by: readonly [from: number, to: number] };
const full = (most: number): Growth => ({ least: most, most, by: [0, 1] });

/** What stands. All else, from water to stubble and grass, is as flat as the ground it is on. */
export const STANDS: Readonly<Partial<Record<Look, Growth>>> = {
  // Waist high, as rice of today is (sources in docs/cities), and as high from the day it flowers.
  [Look.green]: { least: 0.3, most: 1, by: [0.05, 0.75] },
  [Look.gold]: full(1),
  // Philippine hybrids are 2.1 to 2.6 m high in trials (sources in docs/cities).
  [Look.corn]: { least: 0.15, most: 2.4, by: [0.1, 0.95] },
  [Look.tassels]: full(2.4),
  [Look.cane]: { least: 0.2, most: 3.2, by: [0.05, 0.95] },
  [Look.plumes]: full(3.4),
  [Look.cassava]: { least: 0.3, most: 1.8, by: [0.02, 0.6] },
  [Look.abaca]: full(4),
  [Look.coconut]: full(8),
};
/** A hedge of kakawate along a field, and the hut of a farm: its eaves and the ridge of its roof, m. */
export const HEDGE_HIGH = 3.2;
export const HUT_HIGH = { eaves: 2.3, ridge: 3.7 } as const;

/** The share of its height that a gust takes off it as it lays it over. */
export const BENDS = { rice: 0.4, tall: 0.12 } as const;
/** What is cut falls over so far behind the edge of the crop, m: a row at a time, as they go on. */
export const FALLS: Readonly<Partial<Record<Look, number>>> = {
  [Look.gold]: 1.6,
  [Look.tassels]: 2,
  [Look.plumes]: 2.8,
};

/** How high a plot's crop stands, m. */
export function tallOf(look: Look, tone: number): number {
  const growth = STANDS[look];
  if (!growth) return 0;
  const { least, most, by } = growth;
  return least + (most - least) * Math.min(1, Math.max(0, (tone - by[0]) / (by[1] - by[0])));
}
/** The highest that it ever is. */
export const tallestOf = (look: number): number => STANDS[look as Look]?.most ?? 0;

const cases = Object.entries(STANDS).map(
  ([look, { least, most, by }]) =>
    `if (look == ${look}) return mix(${float(least)}, ${float(most)}, clamp((tone - ${float(by[0])}) / ${float(by[1] - by[0])}, 0.0, 1.0));`,
);
export const tallGlsl = /* glsl */ `
float tallOf(int look, float tone) {
  ${cases.join('\n  ')}
  return 0.0;
}
// How far behind the edge of the crop it has come down, m.
float fallsOver(int look) {
  return ${Object.entries(FALLS)
    .map(([look, far]) => `look == ${look} ? ${float(far)} : `)
    .join('')}0.0;
}
`;
