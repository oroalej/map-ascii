/**
 * What the wind of a storm carries, and the waves in its flood (SPEC.md §4 "Storms"): all of it goes
 * by the same ground.
 */
import { Below } from './below';
import { Litter } from './litter';
import { Roofs, type RoofHeard } from './roofs';
import type { Sight } from './sights';
import { Swells, type SlapHeard } from './swells';

export function windSights(seed: number, heard: RoofHeard, slapped: SlapHeard): Sight[] {
  const below = new Below();
  return [
    below,
    new Swells(below, slapped),
    new Roofs(below, seed, heard),
    new Litter(below, seed),
  ];
}
