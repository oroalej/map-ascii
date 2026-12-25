/**
 * The leaves that a storm takes off the trees and lays about them (SPEC.md §4 "Storms"). They are
 * drawn as the petals under trees in flower are (drawings/trees.ts); how many lie there by now, and
 * how dry they are, is all there is to keep of them.
 */
import type { SightScene } from './sights';

export const CARPET = {
  /** How long it takes a storm to lay all of them, s, and until the wind has taken the last again. */
  grows: 120,
  goes: 280,
  /** How long after the storm they are all brown, s. */
  dries: 100,
} as const;

/** How thick they lie, 0-1; how many are brown, 0-1; and the way it blew: x east, y south. */
export type Shed = readonly [lies: number, dry: number, east: number, south: number];

/** The leaves on the ground a frame later; undefined while there are none. */
export function stepShed(
  was: Shed | undefined,
  { storm, lively, wind, dt }: Pick<SightScene, 'storm' | 'lively' | 'wind' | 'dt'>,
): Shed | undefined {
  if (!lively) return;
  const [lies, dry, east, south] = was ?? [0, 0, ...(wind?.dir ?? [0, 0])];
  if (storm) {
    const more = dt / CARPET.grows;
    return [Math.min(1, lies + more), Math.max(0, dry - more), east, south];
  }
  const left = lies - dt / CARPET.goes;
  return left > 0 ? [left, Math.min(1, dry + dt / CARPET.dries), east, south] : undefined;
}
