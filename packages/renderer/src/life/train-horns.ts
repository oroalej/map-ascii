/**
 * Trains blow their horns before every level crossing (SPEC.md §4 "Sound"), one after another along
 * the track, in view or not, so that whoever listens can follow one before it is seen.
 */
import { tileToLngLat } from '../raster/tile-space';
import { RAIL_CROSSING } from './rail-crossings';
import type { Mover } from './simulate';
import type { RunningTrain } from './train-motion';

/** `id` counts them up; `who` is the same for all of one train's, whose horn keeps its voice. */
export type TrainHorn = { id: number; who: number; lng: number; lat: number };

/** For so long a blast is told, s: the page may skip a step. */
const TOLD = 2;

export class TrainHorns {
  private count = 0;
  private last: { horn: TrainHorn; at: number }[] = [];
  /** When each of them last blew, s. A train that goes over to another tile zoom's track stays the same. */
  private readonly blew = new WeakMap<Mover, number>();

  /** Take note of who blows now (`crossingStates`), at `clock` s. Returns those who do. */
  step(blows: readonly RunningTrain[], clock: number): RunningTrain[] {
    if (this.last.length) this.last = this.last.filter(({ at }) => clock - at < TOLD);
    return blows.filter(({ life, m }) => {
      if (clock - (this.blew.get(m) ?? -Infinity) < RAIL_CROSSING.hornGap) return false;
      this.blew.set(m, clock);
      const [lng, lat] = tileToLngLat(life.tile, m);
      const who = 3 * m.paint + m.train!.cars.length;
      this.last.push({ horn: { id: ++this.count, who, lng, lat }, at: clock });
      return true;
    });
  }

  /** Those that have just been blown, if any were. */
  get recent(): TrainHorn[] | undefined {
    return this.last.length ? this.last.map(({ horn }) => horn) : undefined;
  }
}
