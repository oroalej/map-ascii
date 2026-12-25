/**
 * Where the rain does not reach yet (SPEC.md §4): the ground under trees and beside roofs stays dry
 * and pale when it starts, on the side away from the wind it comes on, and gets wet from the rim in
 * as drops come through (rain.ts `under`).
 */
import { float } from '../shaders/float';
import type { WindNow } from './wind';

export const SHELTER = {
  /** How far aside rain falls to a meter of height, in a wind of strength 1; at least; and at most. */
  slant: 0.7,
  least: 0.35,
  most: 1.1,
  /** How far roofs reach past their walls, m, and how much of a shelter that is. */
  eave: 0.9,
  under: 0.6,
  /** A palm lets more of it through than a crown. */
  palm: 0.5,
  /** How wide the rim is that is getting wet, as a share of the deepest shelter. */
  rim: 0.3,
} as const;

/** The way rain falls over the ground (x east, y south), and how far to a meter of height. */
export type RainFall = readonly [number, number, number];
export function rainFall(wind: Pick<WindNow, 'dir' | 'strength'> | null | undefined): RainFall {
  const { slant, least, most } = SHELTER;
  const [x, y] = wind?.dir ?? [0, 1];
  // In steps, so that a wind that veers does not have it drawn again in every frame.
  const turn = Math.round((Math.atan2(y, x) * 36) / Math.PI) * (Math.PI / 36);
  const far = Math.min(most, Math.max(least, (wind?.strength ?? 0) * slant));
  return [Math.cos(turn), Math.sin(turn), Math.round(far * 20) / 20];
}

/**
 * How much of the rain has reached a place so `deep` in a shelter, 0–1 (0: in the open), once it has
 * got so far `under` them.
 */
export const reached = (deep: number, under: number): number =>
  deep <= 0 ? 1 : Math.min(1, Math.max(0, ((1 + SHELTER.rim) * under - deep) / SHELTER.rim + 1e-3));

/** Its twin. */
export const reachedGlsl = /* glsl */ `
float reached(float deep, float under) {
  return deep <= 0.0 ? 1.0 : clamp((${float(1 + SHELTER.rim)} * under - deep) / ${float(SHELTER.rim)} + 0.001, 0.0, 1.0);
}
`;
