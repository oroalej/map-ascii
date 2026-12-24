/** The events of the streets: processions, parades, and the Masses they end in. */
import type { Festivity } from './types';

export type StreetSound = never;
export type StreetTap = never;
export type StreetSeen = never;

export const street = (): Festivity => ({
  on: () => false,
  draw() {},
});
