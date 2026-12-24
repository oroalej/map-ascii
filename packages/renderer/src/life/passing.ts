/**
 * How a vehicle gets past a slower or standing one on a street with one lane each way (SPEC.md §4):
 * it pulls out to the left over the middle while nobody comes the other way, and goes back to the
 * right once it is past. Streets with more lanes one way use those instead (`updateLane`).
 */
import type { JunctionTable } from './junctions';
import type { Mover, TileLife } from './simulate';

/** Who passes in one tile, and when. */
export class Passing {
  constructor(private readonly life: TileLife) {}

  /** Once per step for each vehicle, before it moves. */
  update(_index: number, _dt: number, _table: JunctionTable, _otherLimited: boolean): void {}

  /**
   * Where along its line, in metres the way it goes, a vehicle that is out over the middle expects
   * to be back in its own lane; undefined for whoever isn't.
   */
  back(_m: Mover): number | undefined {
    return undefined;
  }
}
