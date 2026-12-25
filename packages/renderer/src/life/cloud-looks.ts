/**
 * What the clouds are like in a season (SPEC.md §4 "Clouds"): how large their shadows are, how fast
 * they pass, and whether they stand in rows along the season's wind. The city pack says which look a
 * month has (`climate.clouds`); without it they are the same all year.
 */
import { seasonalWind, type ClimateConfig, type CloudLook } from '@atlas/shared';
import { windFrom } from '../glyphs/select';
import { SAME_CLOUDS, SKY, type CloudField, type Meters } from './sky';
import { vane } from './wind';

/**
 * The patches of a look's clouds, m along the wind and across it: the large ones, and the small ones
 * that break them up. And their speed, of what the wind would give them.
 */
export const CLOUDS: Readonly<
  Record<CloudLook, { large: Meters; small: Meters; speed: number; rows?: true }>
> = {
  /** Fair weather's: small, and apart from each other. */
  puffs: { large: [150, 150], small: [64, 64], speed: 1 },
  /** The wet months' towers: each shades a neighborhood, and takes its time. */
  heaps: { large: [630, 630], small: [220, 220], speed: 0.55 },
  /** Under a steady wind the puffs line up, one row beside the next. */
  rows: { large: [1000, 210], small: [130, 85], speed: 1, rows: true },
};

/** The ways that a row can run: whole numbers, so that the clouds still tile (sky.ts `SKY.wrap`). */
const WAYS: readonly Meters[] = [
  [1, 0],
  [2, 1],
  [1, 1],
  [1, 2],
  [0, 1],
  [-1, 2],
  [-1, 1],
  [-2, 1],
];

/** The clouds of a look, with its rows as nearly along a wind from `from` degrees as they can be. */
export function cloudField(look: CloudLook, from: number): CloudField {
  const { large, small, speed, rows } = CLOUDS[look];
  const [x, y] = windFrom(from);
  const along = ([a, b]: Meters) => Math.abs(a * x + b * y) / Math.hypot(a, b);
  const way = rows ? WAYS.reduce((best, one) => (along(one) > along(best) ? one : best)) : WAYS[0]!;
  const cells = (size: number) => Math.round(SKY.wrap / (size * Math.hypot(...way)));
  return {
    way,
    cells: [cells(large[0]), cells(large[1]), cells(small[0]), cells(small[1])],
    speed,
  };
}

/** The clouds that the sky has now, and how much of their shadows, 0–1. */
export type CloudsNow = { base: CloudField; share: number };

/** Whether two months have the same clouds. */
const alike = (one: CloudField, other: CloudField) =>
  one === other ||
  (one.speed === other.speed &&
    one.way.every((part, i) => part === other.way[i]) &&
    one.cells.every((count, i) => count === other.cells[i]));

/**
 * Says which clouds there are in a month of the city's year. Those of another month don't come out of
 * these: their shadows fade, and the new ones come up in their place, as a wind does that turns.
 */
export function cloudSeason(climate: ClimateConfig | undefined) {
  const turns = vane(alike);
  let field = SAME_CLOUDS;
  let of = 0;
  return (month: number, time: number, still: boolean): CloudsNow => {
    if (month !== of && climate?.clouds)
      field = cloudField(climate.clouds.looks[month - 1]!, seasonalWind(climate, month).from);
    of = month;
    const now = turns(field, time);
    return still ? { base: field, share: 1 } : now;
  };
}
