/** All Saints and All Souls among the graves. */
import type { Festivity } from './types';

export type UndasSound = never;
export type UndasTap = never;
export type UndasSeen = never;

export const undas = (): Festivity => ({
  on: () => false,
  draw() {},
});
