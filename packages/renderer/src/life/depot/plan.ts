/** The ground of a yard of road machines (SPEC.md §4 "The roads department's yard"), as they drive on it. */
import { localMetricProjection, type Depot, type DepotCraft, type Facing } from '@atlas/shared';
import type { Spot } from '../../fields/land';
import { bend, less, plus, turned, unit, Way, type Pose } from '../../fields/way';

/** How tightly they turn, m, and how much tighter where the lane is nearer to the street than that takes. */
const ROUND = 8;
const TIGHT = 0.8;

/** Where one stands, and what does. */
export type Bay = { craft: DepotCraft; pose: Pose };

/** In m, x east and y south, from the first corner of its ground. */
export class Plan {
  readonly bays: readonly Bay[];
  readonly loads: Pose;
  readonly digger: Pose;
  readonly heap: Spot;
  readonly in: Pose;
  readonly out: Pose;
  /** Along the row, away from where they come in. */
  private readonly on: Spot;
  private readonly plane: ReturnType<typeof localMetricProjection>;

  constructor(readonly depot: Depot) {
    this.plane = localMetricProjection(depot.yard[0]!);
    const { row, things } = depot;
    const [from, to] = [this.meters(row.from), this.meters(row.to)];
    this.on = unit(less(to, from));
    const way: Spot = [Math.cos(row.way), Math.sin(row.way)],
      last = row.crafts.length - 1;
    this.bays = row.crafts.flatMap((craft, i) =>
      craft ? [{ craft, pose: { at: plus(from, less(to, from), i / last), way } }] : [],
    );
    [this.loads, this.digger, this.in, this.out] = [depot.loads, depot.digger, depot.in, depot.out].map((at) => this.pose(at)) as [Pose, Pose, Pose, Pose]; // prettier-ignore
    const [lng, lat] = things[depot.heap]!.at;
    this.heap = this.meters([lng, lat]);
  }
  meters(at: readonly [number, number]): Spot {
    const [x, y] = this.plane.to(at);
    return [x, -y];
  }
  lngLat([x, y]: Spot): [number, number] {
    return this.plane.from([x, -y]);
  }
  pose([lng, lat, way]: Facing): Pose {
    return { at: this.meters([lng, lat]), way: [Math.cos(way), Math.sin(way)] };
  }
  /** From somewhere on the street into the lane, past the bay, and backward round into it. */
  into({ pose: { at, way } }: Bay, from: Pose): { ahead: Way; back: Way } {
    const { on } = this,
      { lane } = this.depot;
    // Its tail comes round to where the row is, from the lane that lies before it.
    const middle = plus(at, on, lane);
    const past: Pose = { at: plus(middle, way, lane), way: on };
    const hand = on[0] * way[1] - on[1] * way[0] < 0 ? 1 : -1;
    return {
      ahead: this.turns(from, past),
      back: new Way(
        Array.from({ length: 9 }, (_, i) =>
          plus(middle, turned(way, ((i * hand) / 8) * (-Math.PI / 2)), lane),
        ).map((spot, i) => (i ? spot : past.at)),
      ),
    };
  }
  /** From where one stands to another place in the lane, or to the street. */
  turns(from: Pose, to: Pose): Way {
    const [easy, tight] = [ROUND, ROUND * TIGHT].map((round) => bend(from, to, round)) as [Way, Way]; // prettier-ignore
    // Where there is no room for a wide turn, that one goes all the way round.
    return easy.length > 1.3 * tight.length ? tight : easy;
  }
}
