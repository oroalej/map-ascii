/** Whether a day, an hour and the fields are for flying kites (life/kites.ts, SPEC.md §4 "Kites"). */
import type { CropStage, WindStrength } from '@atlas/shared';
import type { CropDay } from '../fields/bare';

/**
 * What the main thread knows of a day for kites: whether the wind, the visitor's or the season's, is
 * one to fly them in, and so `gusty` that a string may snap; and the crop in the fields: one in all of them, or on every farm its own by the city's date (fields/).
 */
export type KiteDay = {
  windy: boolean;
  gusty?: boolean;
  crop?: CropStage | CropDay | undefined;
};
export const kiteDay = (wind: WindStrength, crop: KiteDay['crop']): KiteDay => ({
  windy: wind === 'breeze' || wind === 'gusty',
  gusty: wind === 'gusty',
  crop,
});
/** Whether a crop stands in the fields, which children keep out of. Unless it is known, it may. */
export const cropStands = (crop: CropStage | undefined) =>
  crop !== 'fallow' && crop !== 'harvested';
