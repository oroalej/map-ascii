/** Which paint a roof gets for the color that it has in satellite pictures (packages/shared/src/roof-colors.ts). */
import { ROOF_COLORS, type RoofColor, type RoofColors } from '@atlas/shared';

/** Theme.ts `roofPaints`, by number. */
export const Paint = { rust: 1, orange: 2, tan: 3, straw: 4, concrete: 5, iron: 6, clay: 7, teal: 8, blue: 9, red: 10, white: 11, cobalt: 12 } as const; // prettier-ignore

/** The two that a color can be, by dice: weathered sheets from above are gray or tan in more ways than one. */
const PAINTS: Readonly<Record<RoofColor, readonly [number, number]>> = {
  white: [Paint.white, Paint.white],
  pale: [Paint.iron, Paint.iron],
  gray: [Paint.concrete, Paint.iron],
  tan: [Paint.clay, Paint.tan],
  rust: [Paint.rust, Paint.rust],
  red: [Paint.red, Paint.red],
  blue: [Paint.blue, Paint.blue],
  cobalt: [Paint.cobalt, Paint.cobalt],
  green: [Paint.teal, Paint.teal],
};

/** The color that a traced roof carries, if this is one. */
export const tracedColor = (value: unknown): RoofColor | undefined =>
  ROOF_COLORS.find((color) => color === value);

/** What is known of the colors round a roof. */
export type RoofPlace = {
  /** Those measured: always there but for a roof whose color is `told`. */
  colors?: RoofColors | undefined;
  /** What it is known by (`roofNumber`). */
  id: number;
  /** Where it stands, unless its tile can't tell: then it goes by the whole city. */
  at?: readonly [number, number] | undefined;
  /** The color that the city's pack has for it, which comes first. */
  told?: RoofColor | undefined;
  /** Whether that is one that has been up for years. */
  worn?: boolean;
};

/** Its own color where that is known, and else one that is usual on its block, by two dice from 0 to 1. */
export const roofPaint = (
  { colors, id, at, told }: RoofPlace,
  dice: number,
  other: number,
): number => PAINTS[told ?? colors!.own(id) ?? colors!.among(dice, at)][other < 0.5 ? 0 : 1];
