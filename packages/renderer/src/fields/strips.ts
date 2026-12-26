/**
 * What the long strips are sown with (`climate.crops.strips`, SPEC.md §4 "Rice plots"): each with a crop
 * and dates of its own, so that no two side by side are the same green or brown. How they lie is in
 * lay.ts, and how a farm is cut into them in land.ts.
 */
import type { FieldCropConfig, StripPlant } from '@atlas/shared';
import { sample } from '../life/exhaust';
import type { Calendar, Growth } from './farms';
import { Look } from './looks';

/** Once a crop is off, how the earth lies until the next one is sown: weights, any scale. */
const BARE: readonly (readonly [look: Look, weight: number])[] = [
  [Look.ridges, 5],
  [Look.mud, 3],
  [Look.dry, 2],
];
/** The stalks of corn are plowed under before the next is sown, each strip on a day of its own. */
const PLOWED: Growth['chores'] = [['plow', 0.25, 0, 1]];
const Dice = { plant: 19, days: 20, bare: 21, age: 22, plowed: 23 } as const;

const pick = <T>(among: readonly (readonly [T, number])[], dice: number): T => {
  let left = dice * among.reduce((sum, [, weight]) => sum + weight, 0);
  return (among.find(([, weight]) => (left -= weight) < 0) ?? among[0]!)[0];
};

/** What one of a farm's two strips is like on a day; `grown` says how a crop with a calendar stands so many days off it. */
export function sownOn(
  seed: number,
  row: 0 | 1,
  { crops, dayOfYear }: Calendar,
  grown: (crop: FieldCropConfig, days: number) => Growth,
): Growth {
  const { plants, stagger: own } = crops!.strips!;
  const dice = (tag: number, nth = 0) => sample(seed, 2 * nth + row, tag);
  const plant = pick(Object.entries(plants) as [StripPlant, number][], dice(Dice.plant));
  const crop = crops!.others?.find((one) => one.plant === plant);
  if (crop) {
    const { days, offSeason } = own ?? crop.stagger ?? { days: 0, offSeason: 0 };
    const off =
      dice(Dice.days) < offSeason
        ? (dice(Dice.days, 1) - 0.5) * 364
        : (dice(Dice.days, 1) - dice(Dice.days, 2)) * days;
    const growth = grown(crop, Math.round(off));
    const { stage, progress } = growth;
    const plowed = stage === 'cut' && plant === 'corn' && progress > 0.2 + 0.7 * dice(Dice.plowed);
    if (stage === 'cut' && plant === 'corn' && !plowed) return { ...growth, chores: PLOWED };
    return stage === 'bare' || plowed ? { ...growth, look: pick(BARE, dice(Dice.bare)) } : growth;
  }
  const plain = { stage: 'growing', progress: 0, mixed: undefined, chores: undefined } as const;
  if (plant === 'grass') return { ...plain, plant, look: Look.pasture, tone: dayOfYear / 365 };
  // Roots are planted and dug at any time of the year.
  const look = plant === 'camote' ? Look.camote : Look.cassava;
  return { ...plain, plant: 'mixed', look, tone: (dayOfYear / 365 + dice(Dice.age)) % 1 };
}
