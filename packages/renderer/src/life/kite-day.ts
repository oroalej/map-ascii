/** Whether a day, an hour and the fields are for flying kites (life/kites.ts, SPEC.md §4 "Kites"). */
import {
  DEFAULT_SCHOOL,
  type CityLifeConfig,
  type CropStage,
  type WindStrength,
} from '@atlas/shared';
import type { CropDay } from '../fields/bare';

/**
 * What the main thread knows of a day for kites: whether the wind, the visitor's or the season's, is
 * one to fly them in, and so `gusty` that a string may snap; whether there is no school; and the crop
 * in the fields: one in all of them, or on every farm its own by the city's date (fields/).
 */
export type KiteDay = {
  windy: boolean;
  gusty?: boolean;
  free: boolean;
  crop?: CropStage | CropDay | undefined;
};
export const kiteDay = (
  wind: WindStrength,
  weekday: number,
  life: Pick<CityLifeConfig, 'schedules'> | undefined,
  crop: KiteDay['crop'],
): KiteDay => ({
  windy: wind === 'breeze' || wind === 'gusty',
  gusty: wind === 'gusty',
  free: !(life?.schedules?.school ?? DEFAULT_SCHOOL).weekdays.includes(weekday),
  crop,
});
/** Whether a crop stands in the fields, which children keep out of. Unless it is known, it may. */
export const cropStands = (crop: CropStage | undefined) =>
  crop !== 'fallow' && crop !== 'harvested';

/** How many of the places have one, by when they come: nearly all, but for fewer in class. */
export function kiteShare(minutes: number, free: boolean): number {
  return free || minutes >= 15 * 60 ? 0.95 : 0.85;
}
