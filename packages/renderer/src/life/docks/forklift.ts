/** A forklift of a loading yard: out from under the roof to a truck, and backward in again with a pallet on its forks, over and over. */
import { Way } from '../../fields/way';
import { OffRoad } from '../off-road';
import { sample } from '../random';
import { VEHICLES } from '../vehicles';
import type { Lorry } from './lorry';
import type { Bay, Plan } from './plan';

export const FORKLIFT = {
  /** m/s: out, and backward with something on its forks. */
  out: 2.4,
  back: 1.8,
  /** How long it takes to pick a pallet up, and how long it is under the roof with it, s. */
  lifts: 2.2,
  inside: [3, 8],
} as const;

export class Forklift extends OffRoad {
  part: 'inside' | 'comes' | 'lifts' | 'backs' = 'inside';
  /** Whether a pallet is on its forks. */
  full = false;
  /** Whose pallets it fetches. */
  lorry: Lorry | undefined;
  /** By which bay it is: still there while it has no truck. */
  bay: Bay;
  private wait = 0;
  private turns = 0;
  constructor(
    plan: Plan,
    private readonly seed: number,
  ) {
    const bay = plan.bays[0]!;
    super({ at: bay.out.spots[0]!, way: bay.pose.way }, VEHICLES.forklift.length / 2);
    this.bay = bay;
  }
  /** Goes to a truck, unless it is still under way for another one. */
  serves(lorry: Lorry) {
    this.lorry = lorry;
    this.bay = lorry.bay;
    this.wait = this.rest();
  }
  private rest() {
    const [least, most] = FORKLIFT.inside;
    return least + (most - least) * sample(this.seed, ++this.turns, 3);
  }
  /** `works`: whether it still goes out for another one. True as it takes the last pallet in. */
  step(dt: number, works: boolean): boolean {
    const { lorry, bay, part, leg } = this;
    this.wait -= dt;
    if (part === 'inside') {
      // Nobody is at it any more; whoever starts again finds one.
      if (!works) this.lorry = undefined;
      if (!lorry || !works || this.wait > 0) return false;
      this.sets({ way: bay.out, most: FORKLIFT.out });
      this.part = 'comes';
    } else if (part === 'lifts') {
      if (this.wait > 0 || !lorry) return false;
      this.full = true;
      lorry.left--;
      this.sets({ way: new Way([...bay.out.spots].reverse()), back: true, most: FORKLIFT.back });
      this.part = 'backs';
    } else if (leg && this.drive(leg, dt)) {
      this.part = part === 'comes' ? 'lifts' : 'inside';
      this.wait = part === 'comes' ? FORKLIFT.lifts : this.rest();
      if (part === 'comes') return false;
      this.full = false;
      if (lorry && lorry.left > 0) return false;
      this.lorry = undefined;
      return true;
    }
    return false;
  }
}
