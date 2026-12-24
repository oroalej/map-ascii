/** Christmas: carolers, dawn Masses and the lanterns' own light. */
import type { Festivity } from './types';

export type ChristmasSound = never;
export type ChristmasTap = never;
export type ChristmasSeen = never;

export const christmas = (): Festivity => ({
  on: () => false,
  draw() {},
});
