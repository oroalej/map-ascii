/** A row of trucks beside a lane, off the streets (depot/, docks/): how they get in from the street, backward into their bay, and out again. */
import { localMetricProjection, type Facing } from '@atlas/shared';
import type { Spot } from '../fields/land';
import { bend, less, plus, turned, unit, Way, type Pose } from '../fields/way';

/** How tightly they turn, m, and how much tighter where the lane is nearer to the street than that takes. */
const ROUND = 8;
const TIGHT = 0.8;
type LngLat = readonly [number, number];

/** In m, x east and y south, from some place there. */
export class Row {
  readonly in: Pose;
  readonly out: Pose;
  /** Along the row, away from where they come in. */
  readonly on: Spot;
  private readonly first: Spot;
  private readonly last: Spot;
  private readonly way: Spot;
  private readonly lane: number;
  private readonly plane: ReturnType<typeof localMetricProjection>;

  constructor(
    origin: LngLat,
    yard: { row: { from: LngLat; to: LngLat; way: number }; lane: number; in: Facing; out: Facing },
  ) {
    this.plane = localMetricProjection([...origin]);
    const { row, lane } = yard;
    this.first = this.meters(row.from);
    this.last = this.meters(row.to);
    this.on = unit(less(this.last, this.first));
    this.way = [Math.cos(row.way), Math.sin(row.way)];
    this.lane = lane;
    this.in = this.pose(yard.in);
    this.out = this.pose(yard.out);
  }
  /** Somebody in the row, from its first place, 0, to its last, 1. */
  protected bay(share: number): Pose {
    return { at: plus(this.first, less(this.last, this.first), share), way: this.way };
  }
  meters(at: LngLat): Spot {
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
  into({ pose: { at, way } }: { pose: Pose }, from: Pose): { ahead: Way; back: Way } {
    const { on, lane } = this;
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
