/** New Year's Eve and the first of January, down in the streets. */
import type { Festivity } from './types';

export type NewYearSound = never;
export type NewYearTap = never;
export type NewYearSeen = never;

export const newYear = (): Festivity => ({
  on: () => false,
  draw() {},
});
