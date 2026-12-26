/** A garbage truck on a landfill: in, back to its pad, out with its load, and off again. */
import type { Pose, Way } from '../../fields/way';
import { DRIVE, OffRoad } from '../off-road';
import { sample } from '../random';
import type { Mover } from '../simulate';
import { VEHICLES } from '../vehicles';
import type { Pad, Yard } from './yard';

/** How long it tips, and stands before it drives off again, s. */
export const HAUL = { tips: [14, 20], shuts: 1.6 } as const;
const HALF = VEHICLES.garbagetruck.length / 2;

type Part = 'in' | 'backs' | 'tips' | 'shuts' | 'waits' | 'out' | 'gone';

export class Truck extends OffRoad {
  part: Part = 'in';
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
    super(from?.pose ?? yard.tips(pad), HALF);
    const [least, most] = HAUL.tips;
    this.tips = least + (most - least) * sample(seed, 0, 31);
    pad.kept = this;
    this.v = from?.v ?? 0;
    if (from) {
      const { ahead, back } = yard.way(from.pose, pad);
      this.sets({ way: ahead, most: DRIVE.ahead });
      this.back = back;
    } else this.part = 'tips';
  }
  /** Whether it is on the move, or about to be: only one at a time is. */
  get moves(): boolean {
    return this.part === 'in' || this.part === 'backs' || this.part === 'out';
  }
  /** It leaves by the road, for that place on it. */
  leave(to: Pose) {
    this.part = 'out';
    // It goes on by the road as fast as it comes there.
    this.sets({ way: this.yard.out(this.pad, to), most: DRIVE.ahead, ends: DRIVE.turns });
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
      this.since > (part === 'in' ? 0 : DRIVE.shifts) &&
      this.drive(this.leg, dt)
    ) {
      // prettier-ignore
      if (part === 'in') {
        this.sets({ way: this.back!, back: true, most: DRIVE.back });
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
}
