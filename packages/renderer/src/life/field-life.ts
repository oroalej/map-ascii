/**
 * What the harvest changes for the farmers that Life simulates. Whoever is out in the paddies
 * themselves lives on the main thread (fields/).
 */
import { sample } from './exhaust';
import { VEHICLES } from './vehicles';

/**
 * What a farmer who owns a carabao leads now: while the stage calls for them, a stable share
 * lead a hand tractor instead, then go back to the same animal. Spawning never changes, so no
 * random stream moves.
 */
export function workAnimal(
  rank: number,
  carabao: number,
  tractors: number,
): { vehicle: 'carabao' | 'hand-tractor'; paint: number } {
  const seed = Math.floor(rank * 0x100000000);
  if (sample(seed, 0, 13) >= tractors) return { vehicle: 'carabao', paint: carabao };
  const paints = VEHICLES['hand-tractor'].paints;
  return {
    vehicle: 'hand-tractor',
    paint: paints[Math.floor(sample(seed, 0, 14) * paints.length)]!,
  };
}
