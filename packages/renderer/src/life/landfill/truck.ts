/** A garbage truck on a landfill: in, back to its pad, out with its load, and off again. */
import { poseOn, type Pose, type Way } from '../../fields/way';
import { sample } from '../random';
import type { Mover } from '../simulate';
import { VEHICLES } from '../vehicles';
import type { Pad, Yard } from './yard';

/** m/s and m/s², and how long it stands before it goes the other way, tips, and drives off again, s. */
export const HAUL = {
  ahead: 4,
  turns: 2.2,
  back: 1.3,
  picksUp: 0.9,
  slows: 1.1,
  shifts: 1.2,
  tips: [14, 20],
  shuts: 1.6,
} as const;
const HALF = VEHICLES.garbagetruck.length / 2;

export type Leg = { way: Way; back?: boolean; most: number };
/** How a truck, `body` m from its middle to its axles, goes on along its leg: up to `until` m of it, where it is at `ends` m/s. */
export function roll(
  on: { at: number; v: number; pose: Pose },
  { way, back, most }: Leg,
  dt: number,
  { ends = 0, until = way.length, body }: { ends?: number; until?: number; body: number },
): void {
  const left = until - on.at;
  const { way: now } = poseOn((far) => way.spot(far), on.at, 1),
    { way: then } = poseOn((far) => way.spot(far), Math.min(way.length - 1, on.at + 6), 1);
  const bends = now[0] * then[0] + now[1] * then[1] < 0.95;
  const target = Math.min(bends ? Math.min(most, HAUL.turns) : most, Math.max(until < way.length ? 0 : 0.12, Math.sqrt(Math.max(0, ends * ends + 2 * HAUL.slows * left)))); // prettier-ignore
  on.v = target >= on.v ? Math.min(target, on.v + HAUL.picksUp * dt) : Math.max(target, on.v - 2 * HAUL.slows * dt); // prettier-ignore
  on.at = Math.min(way.length, on.at + on.v * dt);
  const pose = poseOn((far) => way.spot(far), on.at, body);
  on.pose = back ? { at: pose.at, way: [-pose.way[0], -pose.way[1]] } : pose;
}
type Part = 'in' | 'backs' | 'tips' | 'shuts' | 'waits' | 'out' | 'gone';

export class Truck {
  part: Part = 'in';
  pose: Pose;
  v: number;
  private leg: Leg | undefined;
  at = 0;
  private since = 0;
  private readonly tips: number;
  private back: Way | undefined;

  constructor(
    readonly mover: Mover,
    private readonly yard: Yard,
    readonly pad: Pad,
    /** Where it comes from, or nowhere: then it has just begun to tip. */
    from: { pose: Pose; v: number } | undefined,
    seed: number,
  ) {
    const [least, most] = HAUL.tips;
    this.tips = least + (most - least) * sample(seed, 0, 31);
    pad.kept = this;
    this.v = from?.v ?? 0;
    if (from) {
      const { ahead, back } = yard.way(from.pose, pad);
      this.leg = { way: ahead, most: HAUL.ahead };
      this.back = back;
      this.pose = from.pose;
    } else {
      this.part = 'tips';
      this.pose = yard.tips(pad);
    }
  }
  /** Whether it is on the move, or about to be: only one at a time is. */
  get moves(): boolean {
    return this.part === 'in' || this.part === 'backs' || this.part === 'out';
  }
  /** It leaves by the road, for that place on it. */
  leave(to: Pose) {
    this.part = 'out';
    this.leg = { way: this.yard.out(this.pad, to), most: HAUL.ahead };
    this.at = 0;
    this.since = 0;
  }

  step(dt: number) {
    this.since += dt;
    const { part, pad } = this;
    if (part === 'tips') {
      const [from, until] = [2, this.tips - 1];
      if (this.since > from) pad.heap = Math.min(1, pad.heap + dt / (until - from));
      if (this.since >= this.tips) this.turn('shuts');
    } else if (part === 'shuts') {
      if (this.since >= HAUL.shuts) this.turn('waits');
    } else if (
      this.moves &&
      this.leg &&
      this.since > (part === 'in' ? 0 : HAUL.shifts) &&
      this.drive(this.leg, dt)
    ) {
      // prettier-ignore
      if (part === 'in') {
        this.leg = { way: this.back!, back: true, most: HAUL.back };
        this.at = 0;
        this.turn('backs');
      } else this.turn(part === 'backs' ? 'tips' : 'gone');
    }
    // Nobody backs into a pad that it has left behind.
    if (part === 'out' && this.at > 2 * HALF && pad.kept === this) pad.kept = undefined;
  }
  private turn(part: Part) {
    this.part = part;
    this.since = 0;
  }
  /** Whether it is at the end of it. */
  private drive(leg: Leg, dt: number): boolean {
    // It goes on by the road as fast as it comes there.
    const ends = this.part === 'out' ? HAUL.turns : 0;
    roll(this, leg, dt, { ends, body: HALF * 0.55 });
    if (leg.way.length - this.at > 0.02) return false;
    if (!ends) this.v = 0;
    return true;
  }
}
