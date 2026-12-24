/** A procession through the streets, and the Mass it ends with: the image, its bearers and the crowd. */
import type { Festivity } from './types';

export type StreetSound = never;
export type StreetTap = never;
export type StreetSeen = never;

export const street = (): Festivity => ({
  on: () => false,
  draw() {},
});
