/**
 * The way that dump trucks take over ground where somebody builds (SPEC.md §4 "Building grounds"): on
 * the right of the track between where they are loaded and where they tip. At either end they turn off
 * to the side and back up the rest of it.
 */
import type { Spot } from '../../fields/land';
import { plus, poseOn, unit, less, Way, type Pose } from '../../fields/way';
import { insideOf } from '../../grounds/sheet';
import { VEHICLES } from '../vehicles';

export const LANES = {
  /** How far to the right of the middle of the track they drive, m, and over how much of it they come there. */
  right: 1.9,
  shifts: 14,
  /** How tight they turn, and how much of the end they back up straight, m. */
  round: 7.5,
  straight: 3,
  /** How far from the end a tail stops: from the middle of the excavator, and from where the load comes to lie, m. */
  gap: { loads: 5, tips: 1 },
  /** Whoever has to wait for the end to be free stands so far before he turns off, m. */
  waits: 9,
} as const;
const HALF = VEHICLES.dumptruck.length / 2;
const STEP = 2;

/** One end of the track. */
export type End = 'loads' | 'tips';
export type Legs = {
  ahead: Way;
  /** How far along that they wait if there is somebody. */
  waits: number;
  back: Way;
};

const eased = (at: number) => {
  const t = Math.max(0, Math.min(1, at));
  return t * t * (3 - 2 * t);
};

export class Lanes {
  private readonly tracks: Record<End, Way>;
  private readonly legs: Record<End, Legs>;

  /** `haul` runs from where they are loaded to where they tip, m; they turn where there is more room in `ring`. */
  constructor(haul: readonly Spot[], ring: readonly Spot[]) {
    this.tracks = { tips: new Way(haul), loads: new Way([...haul].reverse()) };
    this.legs = { tips: this.to('tips', ring), loads: this.to('loads', ring) };
  }
  /** From the other end to this one. */
  way(end: End): Legs {
    return this.legs[end];
  }
  /** Where the track ends, and which way it leads there. */
  end(end: End): Pose {
    const track = this.tracks[end];
    return poseOn((far) => track.spot(far), track.length, 1);
  }
  /** Where a truck stands at an end, its tail to it. */
  stands(end: End): Pose {
    const { back } = this.legs[end];
    const { at, way } = poseOn((far) => back.spot(far), back.length, 0.5);
    return { at, way: [-way[0], -way[1]] };
  }

  private to(end: End, ring: readonly Spot[]): Legs {
    const track = this.tracks[end],
      { right, shifts, round, straight, gap, waits } = LANES;
    const stop = track.length - gap[end] - HALF,
      off = stop - straight - 2 * round,
      from = gap[end === 'tips' ? 'loads' : 'tips'] + HALF;
    /** So far along the track, and so far to its right. */
    const place = (along: number, aside: number): Spot => {
      const { at, way } = poseOn((far) => track.spot(far), along, 3);
      return plus(at, [-way[1], way[0]], aside);
    };
    // They stand on the left there, where the others come from.
    const lane: Spot[] = [];
    for (let at = from; at < off; at += STEP)
      lane.push(place(at, right * (2 * eased((at - from) / shifts) - 1)));
    const start = place(off, right),
      on = unit(less(place(off + 1, right), start)),
      side: Spot = [-on[1], on[0]];
    /** On a quarter of a circle to the one side or the other, and back from there. */
    const arcs = (hand: 1 | -1) => {
      const at = (along: number, aside: number) => plus(plus(start, on, along), side, aside * hand);
      const turns = Array.from({ length: 9 }, (_, i) => (i / 8) * (Math.PI / 2));
      return {
        nose: at(round, round + 2 * HALF),
        out: turns.map((by) => at(round * Math.sin(by), round * (1 - Math.cos(by)))),
        in: turns.map((by) => at(2 * round - round * Math.cos(by), round * (1 - Math.sin(by)))),
        ends: at(2 * round + straight, 0),
      };
    };
    const [one, other] = [arcs(1), arcs(-1)];
    const room = ({ nose }: typeof one) => insideOf(ring, ...(nose as [number, number]));
    const best = room(other) > room(one) + 4 ? other : one;
    const ahead = new Way([...lane, ...best.out]);
    return {
      ahead,
      waits: ahead.length - round * (Math.PI / 2) - waits,
      back: new Way([...best.in, best.ends]),
    };
  }
}
