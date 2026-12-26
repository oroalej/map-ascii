/** A loading yard as its trucks and forklifts have it (`Grounds.docks`): the bays, and the way from each of them in under the roof. */
import type { LoadingYard } from '@atlas/shared';
import type { Spot } from '../../fields/land';
import type { Way } from '../../fields/way';
import { bend, less, plus, unit, type Pose } from '../../fields/way';
import { apart } from '../../math';
import { Row } from '../row';
import { VEHICLES } from '../vehicles';

const FORKS = {
  /** How tightly a forklift turns, and how far under the roof it is out of sight, m. */
  round: 1.3,
  under: 2.4,
  /** With so much room behind a truck it is emptied from there, through its doors, m; else from its right or left side, where its bed is so far behind its middle. */
  behind: 4.5,
  bed: 1.4,
  /** How far its forks reach in. */
  reach: 0.3,
} as const;

export type Bay = {
  readonly at: number;
  readonly pose: Pose;
  /** Where a forklift comes out of the wall, and its way from under the roof to the truck; backward on that it is in again. */
  readonly door: Spot;
  readonly out: Way;
};

export class Plan extends Row {
  readonly bays: readonly Bay[];
  constructor(readonly yard: LoadingYard) {
    super(yard.row.from, yard);
    const { row, wall, craft } = yard;
    const { length, width } = VEHICLES[craft],
      fork = VEHICLES.forklift.length / 2 - FORKS.reach;
    const last = row.bays - 1,
      apartBy = apart(this.meters(row.from), this.meters(row.to)) / last;
    this.bays = Array.from({ length: row.bays }, (_, at): Bay => {
      const pose = this.bay(at / last),
        { way } = pose;
      // The door is between two bays: the last one shares that of the one before it.
      const side = at < last ? 1 : -1;
      const door = plus(plus(pose.at, way, -wall), this.on, (side * apartBy) / 2);
      const goal: Pose =
        wall - length / 2 >= FORKS.behind
          ? { at: plus(pose.at, way, -length / 2 - fork), way }
          : {
              at: plus(plus(pose.at, way, -FORKS.bed), this.on, side * (width / 2 + fork)),
              way: unit(less([0, 0], [this.on[0] * side, this.on[1] * side])),
            };
      return { at, pose, door, out: bend({ at: plus(door, way, -FORKS.under), way }, goal, FORKS.round) }; // prettier-ignore
    });
  }
  /** Halfway from the wall to the trucks of a bay. */
  between({ door, pose: { at } }: Bay): Spot {
    return [(door[0] + at[0]) / 2, (door[1] + at[1]) / 2];
  }
  /** Whether a forklift is out from under the roof. */
  isOut({ door, pose: { way } }: Bay, [x, y]: Spot) {
    return (x - door[0]) * way[0] + (y - door[1]) * way[1] > 0;
  }
}
