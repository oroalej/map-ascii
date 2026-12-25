/** What the wind of a storm carries (SPEC.md §4 "Storms"): all of it goes by the same ground. */
import { Below } from './below';
import { Litter } from './litter';
import { Roofs, type RoofHeard } from './roofs';
import type { Sight } from './sights';

export function windSights(seed: number, heard: RoofHeard): Sight[] {
  const below = new Below();
  return [below, new Roofs(below, seed, heard), new Litter(below, seed)];
}
