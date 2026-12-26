/** A truck in a loading yard: in from the street and backward into its bay, there until it is empty, or loaded, and off again. */
import type { Pose } from '../../fields/way';
import { DRIVE, OffRoad } from '../off-road';
import type { Mover } from '../simulate';
import { VEHICLES } from '../vehicles';
import type { Bay, Plan } from './plan';

export const LORRY = {
  /** How long its engine runs before it sets off, and how long it stands there once that is done, s. */
  starts: 2.6,
  rests: 6,
} as const;
/** It comes `in`, `backs` into its bay, `stands` there, `starts`, `waits` until the street is free, drives `out`, and is `gone` once it is there. */
export type LorryPart = 'in' | 'backs' | 'stands' | 'starts' | 'waits' | 'out' | 'gone';

export class Lorry extends OffRoad {
  part: LorryPart;
  since = 0;
  /** Whether anything is on it. */
  laden: boolean;
  constructor(
    readonly id: string,
    readonly paint: number,
    private readonly plan: Plan,
    readonly bay: Bay,
    /** How many pallets are still to be taken off it, or put onto it. */
    public left: number,
    /** Itself, once it drives. */
    public mover?: Mover,
    from?: { pose: Pose; v: number },
  ) {
    super(from?.pose ?? bay.pose, VEHICLES[plan.yard.craft].length / 2);
    this.part = from ? 'in' : 'stands';
    this.laden = !plan.yard.loads || !from;
    if (!from) return;
    this.v = from.v;
    this.sets({ way: plan.into(bay, from.pose).ahead, most: DRIVE.ahead });
  }
  /** Whether it drives, or is about to: only one of them does at a time. */
  get moves(): boolean {
    return !['stands', 'waits', 'gone'].includes(this.part);
  }
  private turn(part: LorryPart) {
    this.part = part;
    this.since = 0;
  }
  /** Its driver gets in. */
  starts(mover: Mover) {
    this.mover = mover;
    this.turn('starts');
  }
  /** One more pallet is off it, or on it. */
  given() {
    this.left--;
    this.laden = !!this.plan.yard.loads || this.left > 0;
  }
  /** Off to the street. */
  leave() {
    const { plan, pose } = this;
    this.sets({ way: plan.turns(pose, plan.out), most: DRIVE.ahead, ends: DRIVE.turns });
    this.turn('out');
  }
  step(dt: number) {
    this.since += dt;
    const { part, plan, bay, leg } = this;
    if (part === 'starts' && this.since >= LORRY.starts) return this.turn('waits');
    if (!['in', 'backs', 'out'].includes(part) || !leg) return;
    if (part === 'backs' && this.since < DRIVE.shifts) return;
    if (!this.drive(leg, dt)) return;
    if (part !== 'in') return this.turn(part === 'out' ? 'gone' : 'stands');
    this.sets({ way: plan.into(bay, this.pose).back, back: true, most: DRIVE.back });
    this.turn('backs');
  }
}
