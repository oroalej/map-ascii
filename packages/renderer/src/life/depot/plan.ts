/** The ground of a yard of road machines (SPEC.md §4 "The roads department's yard"), as they drive on it. */
import type { Depot, DepotCraft } from '@atlas/shared';
import type { Spot } from '../../fields/land';
import type { Pose } from '../../fields/way';
import { Row } from '../row';

/** Where one stands, and what does. */
export type Bay = { craft: DepotCraft; pose: Pose };

export class Plan extends Row {
  readonly bays: readonly Bay[];
  readonly loads: Pose;
  readonly digger: Pose;
  readonly heap: Spot;

  constructor(readonly depot: Depot) {
    super(depot.yard[0]!, depot);
    const { row, things } = depot;
    const last = row.crafts.length - 1;
    this.bays = row.crafts.flatMap((craft, i) =>
      craft ? [{ craft, pose: this.bay(i / last) }] : [],
    );
    [this.loads, this.digger] = [depot.loads, depot.digger].map((at) => this.pose(at)) as [Pose, Pose]; // prettier-ignore
    const [lng, lat] = things[depot.heap]!.at;
    this.heap = this.meters([lng, lat]);
  }
}
