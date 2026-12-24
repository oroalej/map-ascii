/** The marching blocks, bands and floats of a parade, and whoever watches it. */
import type { Festivity } from './types';

export type ParadeSound = never;
export type ParadeTap = never;
export type ParadeSeen = never;

export const parade = (): Festivity => ({
  on: () => false,
  draw() {},
});
