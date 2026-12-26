/** The bulldozer that spreads what the dump trucks tip, on ground where somebody builds. */
import type { Spot } from '../../fields/land';
import { less, plus, unit } from '../../fields/way';
import { apart, clamp } from '../../math';
import { BLADE, Dozer, DOZES, type Task } from '../landfill/dozer';

/** What lies where the trucks tip, 0-1. */
export type Heap = { readonly at: Spot; much: number };
export const PUSHES = {
  /** So much of a heap is worth it; so far before it it begins, and beside it it goes round it, m. */
  least: 0.5,
  before: 8,
  aside: 5.5,
  /** Where nobody has to wait for it any more, m from where it began. */
  gone: 15,
  /** How far to either side it rolls the ground flat, m. */
  wide: 5,
} as const;

export class Pusher extends Dozer {
  /** It is where the trucks go. */
  inWay = false;
  private readonly on: Spot;

  constructor(
    seed: number,
    private readonly heap: Heap,
    private readonly to: Spot,
    /** Whether a truck is there, or about to be. */
    private readonly taken: () => boolean,
  ) {
    const on = unit(less(to, heap.at));
    super(seed, plus(heap.at, on, Math.max(9, apart(heap.at, to) - 3)), Math.atan2(on[1], on[0]) + Math.PI); // prettier-ignore
    this.on = on;
  }
  /** So far beyond the heap, and so far to the right of that. */
  private place(on: number, aside = 0): Spot {
    const [x, y] = this.on;
    return plus(plus(this.heap.at, this.on, on), [-y, x], aside);
  }
  protected *does(): Task {
    if (this.heap.much >= PUSHES.least && !this.taken()) yield* this.clears();
    else yield* this.flattens();
    yield* this.rests();
  }
  private *clears(): Task {
    const { heap } = this,
      { before, aside, gone } = PUSHES,
      far = apart(heap.at, this.to);
    this.inWay = true;
    const side = this.roll(0, 1) < 0.5 ? aside : -aside;
    yield* this.drivesTo(this.place(9, side), DOZES.drives);
    yield* this.drivesTo(this.place(-before, side), DOZES.drives);
    yield* this.drivesTo(this.place(-before), DOZES.drives);
    const much = heap.much;
    yield* this.drivesTo(this.place(far), DOZES.pushes, false, (went) => {
      const on = went - before + BLADE;
      if (went > gone) this.inWay = false;
      if (on < 0) return;
      heap.much = 0;
      const amount = much * clamp((far + BLADE - on) / far, 0, 1);
      this.load = amount > 0.08 ? { at: this.place(on), amount } : undefined;
    });
    this.load = undefined;
    this.inWay = false;
    yield* this.drivesTo(this.place(Math.min(far, 10)), DOZES.backs, true);
  }
  /** Back and forth over what it has spread, to press it down. */
  private *flattens(): Task {
    const far = Math.max(12, apart(this.heap.at, this.to)),
      { wide } = PUSHES;
    const aside = this.roll(-wide, wide);
    yield* this.drivesTo(this.place(9, aside), DOZES.drives);
    yield* this.drivesTo(this.place(far, aside), DOZES.drives * 0.8);
    yield* this.rests(0.7);
    yield* this.drivesTo(this.place(9, aside), DOZES.backs, true);
  }
}
