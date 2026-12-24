/** The days of the city fiesta, between its processions. */
import type { Festivity } from './types';

export type FiestaSound = never;
export type FiestaTap = never;
export type FiestaSeen = never;

export const fiesta = (): Festivity => ({
  on: () => false,
  draw() {},
});
