/** A truck or a grader in the yard: out of its bay, under the excavator or the crane, off to the street, and back. */
import type { Pose } from '../../fields/way';
import { DRIVE, OffRoad } from '../off-road';
import type { Mover } from '../simulate';
import { VEHICLES } from '../vehicles';
import type { Haul } from './haul';
import type { Bay, Plan } from './plan';

/** How long its engine runs before it sets off, s. */
export const STARTS = 2.6;

/**
 * It `starts`, drives `under` the excavator and is `loaded`, `waits` for its turn, drives `out`, and is
 * `gone` once it is at the street; or it comes `in`, `backs` into its bay and is `home`.
 */
export type RigPart = 'starts' | 'under' | 'loaded' | 'waits' | 'out' | 'gone' | 'in' | 'backs' | 'home'; // prettier-ignore

export class Rig extends OffRoad {
  part: RigPart;
  since = 0;
  constructor(
    readonly mover: Mover,
    private readonly plan: Plan,
    readonly bay: Bay,
    readonly craft: 'dumptruck' | 'grader' | 'linetruck',
    /** What is on its bed. */
    public hauls: Haul | undefined,
    /** From the street, or out of its bay: `under` the excavator first, or there already. */
    from: { pose: Pose; v: number } | 'bay' | 'under' | 'loaded',
  ) {
    const street = typeof from === 'object';
    super(street ? from.pose : from === 'loaded' ? plan.loads : bay.pose, VEHICLES[craft].length / 2); // prettier-ignore
    this.part = street ? 'in' : from === 'loaded' ? 'loaded' : 'starts';
    this.loads = from === 'under';
    if (!street) return;
    this.v = from.v;
    this.sets({ way: plan.into(bay, from.pose).ahead, most: DRIVE.ahead });
  }
  private readonly loads: boolean;
  /** Whether it drives, or is about to: only one of them does at a time. */
  get moves(): boolean {
    return !['loaded', 'waits', 'gone', 'home'].includes(this.part);
  }
  private turn(part: RigPart) {
    this.part = part;
    this.since = 0;
  }
  /** The last of its load is on it. */
  full() {
    if (this.part === 'loaded') this.turn('waits');
  }
  /** Off to the street. */
  leave() {
    this.sets({
      way: this.plan.turns(this.pose, this.plan.out),
      most: DRIVE.ahead,
      ends: DRIVE.turns,
    });
    this.turn('out');
  }
  step(dt: number) {
    this.since += dt;
    const { part, plan, bay } = this;
    if (part === 'starts') {
      if (this.since < STARTS) return;
      if (!this.loads) return this.turn('waits');
      this.sets({ way: plan.turns(this.pose, plan.loads), most: DRIVE.ahead });
      this.turn('under');
    } else if (this.moves && this.leg && !(part === 'backs' && this.since < DRIVE.shifts)) {
      if (!this.drive(this.leg, dt)) return;
      if (part === 'in') {
        this.sets({ way: plan.into(bay, this.pose).back, back: true, most: DRIVE.back });
        this.turn('backs');
      } else this.turn(part === 'under' ? 'loaded' : part === 'out' ? 'gone' : 'home');
    }
  }
}
