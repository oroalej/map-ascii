/**
 * How drivers take the potholes of a tile (potholes.ts): some slow down for them, some steer round,
 * and some do neither.
 */
import type { CraftType } from './vehicles';
import type { Mover, TileLife } from './simulate';
import type { Hole } from './potholes';

export class HoleLanes {
  constructor(private readonly life: TileLife) {}

  /** Once a step: `at once` if nobody is there to see a driver change lanes for new holes. */
  step(_holes: readonly Hole[], _atOnce: boolean) {}

  /** How fast a driver goes with these holes ahead, tile units a second: at most `pace`. */
  target(_m: Mover, pace: number): number {
    return pace;
  }

  /** How a driver's lane goes round them, where it goes along `under` without them. */
  bend(
    _m: Mover,
    _vehicle: CraftType,
    _line: number,
    _dir: 1 | -1,
    _preference: number,
    under: Float32Array | undefined,
  ): Float32Array | undefined {
    return under;
  }
}
