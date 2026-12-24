/** Places on the relief in meters from its north-west corner, as the clouds on it are laid out. */
import type { Relief } from '@atlas/shared';
import type { Meters } from '../life/sky';

const DEGREE = 111_320;
const across = ({ bounds }: Relief) =>
  DEGREE * Math.cos((((bounds[1] + bounds[3]) / 2) * Math.PI) / 180);

export const spanOf = (relief: Relief): Meters => {
  const [west, south, east, north] = relief.bounds;
  return [(east - west) * across(relief), (north - south) * DEGREE];
};
export const placeOf = (relief: Relief, lng: number, lat: number): Meters => [
  (lng - relief.bounds[0]) * across(relief),
  (relief.bounds[3] - lat) * DEGREE,
];
