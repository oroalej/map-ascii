/** The ground of a landfill (SPEC.md §4 "Landfill"), as its trucks and bulldozers go by it. */
import { localMetricProjection, type Landfill } from '@atlas/shared';
import type { Spot } from '../../fields/land';
import { bend, less, plus, turned, unit, Way, type Pose } from '../../fields/way';
import { apart } from '../../math';
import { VEHICLES } from '../vehicles';

export const YARD = {
  /** Trucks tip so far apart, m, and at least so far from both ends of the face. */
  pads: 12,
  edge: 6,
  /** How far from the face a truck's tail stops, m, and how it turns. */
  gap: 1,
  round: 8,
  /** So far to the right of the middle of the way they drive, m. */
  right: 1,
} as const;
const TRUCK = VEHICLES.garbagetruck.length / 2;

/** A place where a truck tips, and what lies there yet, 0-1. */
export type Pad = { along: number; heap: number; kept?: object | undefined };

/** The same line, so far to its right, m. */
export function beside(spots: readonly Spot[], by: number): Spot[] {
  return spots.map((spot, i) => {
    const way = unit(less(spots[Math.min(i + 1, spots.length - 1)]!, spots[Math.max(i - 1, 0)]!));
    return plus(spot, [-way[1], way[0]], by);
  });
}

/** In m, x east and y south, from the end of the road that leads there. */
export class Yard {
  readonly pads: Pad[];
  /** Along the face, and into what lies behind it. */
  readonly face: Spot;
  readonly into: Spot;
  readonly wide: number;
  /** On which side of it that is, for who goes along it: 1 is right. */
  readonly hand: 1 | -1;
  private readonly start: Spot;
  private readonly road: readonly Spot[];
  /** Where the other bulldozer pushes earth, from and to. */
  readonly push: readonly [Spot, Spot] | undefined;
  private readonly plane: ReturnType<typeof localMetricProjection>;

  constructor(readonly landfill: Landfill) {
    this.plane = localMetricProjection(landfill.way[0]!);
    this.road = landfill.way.map((at) => this.meters(at));
    const [start, end] = landfill.face.map((at) => this.meters(at)) as [Spot, Spot];
    this.start = start;
    this.face = unit(less(end, start));
    // What they tip lies on the side of the heap.
    const heap = landfill.heap.map((at) => less(this.meters(at), start));
    const over = heap.reduce((all, [x, y]) => all + this.face[0] * y - this.face[1] * x, 0);
    this.hand = over < 0 ? -1 : 1;
    this.into = [-this.face[1] * this.hand, this.face[0] * this.hand];
    this.wide = apart(start, end);
    const room = this.wide - 2 * YARD.edge,
      many = Math.max(1, Math.floor(room / YARD.pads) + 1),
      each = many > 1 ? room / (many - 1) : 0;
    this.pads = Array.from({ length: many }, (_, i) => ({ along: YARD.edge + i * each, heap: 0 }));
    const { push } = landfill;
    this.push = push && [this.meters(push[0]), this.meters(push[1])];
  }
  meters(at: readonly [number, number]): Spot {
    const [x, y] = this.plane.to(at);
    return [x, -y];
  }
  lngLat([x, y]: Spot): [number, number] {
    return this.plane.from([x, -y]);
  }
  /** So far along the face, and so far behind it, m. */
  at(along: number, deep: number): Spot {
    return plus(plus(this.start, this.face, along), this.into, deep);
  }
  /** A truck at a pad: its tail to the face. */
  tips(pad: Pad): Pose {
    return { at: this.at(pad.along, -YARD.gap - TRUCK), way: [-this.into[0], -this.into[1]] };
  }
  /**
   * How one that is somewhere on the road gets to where it begins to back up, and from there to its
   * pad: it drives past that along the face, and backs round.
   */
  way(from: Pose, pad: Pad): { ahead: Way; back: Way } {
    const { at, way } = this.tips(pad),
      { round } = YARD,
      middle = plus(at, this.face, round);
    const road = beside(this.road, YARD.right),
      [before, last] = road.slice(-2) as [Spot, Spot];
    const past: Pose = { at: plus(middle, way, round), way: this.face };
    const turn = bend({ at: last, way: unit(less(last, before)) }, past, round);
    return {
      ahead: new Way([from.at, ...road.slice(0, -1), ...turn.spots]),
      back: new Way(
        Array.from({ length: 9 }, (_, i) =>
          plus(middle, turned(way, ((-i * this.hand) / 8) * (Math.PI / 2)), round),
        ),
      ),
    };
  }
  /** And how it gets from its pad back to a place on the road. */
  out(pad: Pad, to: Pose): Way {
    const road = beside([...this.road].reverse(), YARD.right),
      first: Pose = { at: road[0]!, way: unit(less(road[1]!, road[0]!)) };
    return new Way([...bend(this.tips(pad), first, YARD.round).spots, ...road.slice(1, -1), to.at]);
  }
}
